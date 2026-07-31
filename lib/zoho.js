// Zoho OAuth + Mail API helpers, parameterized by clientId/clientSecret/region so
// the same code path works for both the instance-level app (env vars, powers the
// one-click "Sign in with Zoho" button) and a user's own bring-your-own app.

const axios = require('axios');
const store = require('./store');

function getRegionDomains(region) {
  const domains = {
    us: { accounts: 'accounts.zoho.com', api: 'mail.zoho.com' },
    eu: { accounts: 'accounts.zoho.eu', api: 'mail.zoho.eu' },
    in: { accounts: 'accounts.zoho.in', api: 'mail.zoho.in' },
    au: { accounts: 'accounts.zoho.com.au', api: 'mail.zoho.com.au' },
    cn: { accounts: 'accounts.zoho.com.cn', api: 'mail.zoho.com.cn' },
    jp: { accounts: 'accounts.zoho.jp', api: 'mail.zoho.jp' }
  };
  return domains[(region || 'us').toLowerCase()] || domains.us;
}

function getInstanceApp() {
  const { ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REGION } = process.env;
  if (!ZOHO_CLIENT_ID || !ZOHO_CLIENT_SECRET) return null;
  return { clientId: ZOHO_CLIENT_ID, clientSecret: ZOHO_CLIENT_SECRET, region: ZOHO_REGION || 'us' };
}

function buildAuthUrl({ clientId, region, redirectUri, state }) {
  const { accounts: accountsDomain } = getRegionDomains(region);
  const scopes = 'ZohoMail.accounts.READ,ZohoMail.messages.ALL,ZohoMail.folders.READ';
  let url = `https://${accountsDomain}/oauth/v2/auth?scope=${scopes}&client_id=${clientId}&response_type=code&access_type=offline&redirect_uri=${encodeURIComponent(redirectUri)}&prompt=consent`;
  if (state) {
    url += `&state=${encodeURIComponent(state)}`;
  }
  return url;
}

async function exchangeCodeForTokens({ code, clientId, clientSecret, region, redirectUri }) {
  const { accounts: accountsDomain, api: apiDomain } = getRegionDomains(region);
  const tokenUrl = `https://${accountsDomain}/oauth/v2/token`;

  const tokenResponse = await axios.post(tokenUrl, null, {
    params: { code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }
  });

  const data = tokenResponse.data;
  if (!data.access_token || !data.refresh_token) {
    throw new Error(`Failed to exchange code: ${JSON.stringify(data)}`);
  }

  const accountInfo = await fetchAccountInfo({ accessToken: data.access_token, apiDomain });

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    regionDomain: apiDomain,
    accountId: accountInfo.accountId,
    emailAddress: accountInfo.emailAddress
  };
}

async function refreshAccessToken({ refreshToken, clientId, clientSecret, region }) {
  const { accounts: accountsDomain } = getRegionDomains(region);
  const tokenUrl = `https://${accountsDomain}/oauth/v2/token`;

  const response = await axios.post(tokenUrl, null, {
    params: { refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token' }
  });

  const data = response.data;
  if (!data.access_token) {
    throw new Error(`Failed to refresh token: ${JSON.stringify(data)}`);
  }

  return {
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000
  };
}

async function fetchAccountInfo({ accessToken, apiDomain }) {
  const response = await axios.get(`https://${apiDomain}/api/accounts`, {
    headers: { Authorization: `Zoho-oauthtoken ${accessToken}` }
  });

  const data = response.data;
  if (!(data.status && data.status.code === 200 && data.data && data.data.length > 0)) {
    throw new Error(`Failed to retrieve account details: ${JSON.stringify(data)}`);
  }

  const primary = data.data[0];
  return { accountId: primary.accountId, emailAddress: primary.mailboxAddress, raw: primary };
}

// Resolves which app (instance vs. the user's own) owns a given user's Zoho connection.
function resolveApp(zoho) {
  if (zoho.usesInstanceApp) {
    const app = getInstanceApp();
    if (!app) throw new Error('Instance Zoho app is not configured (ZOHO_CLIENT_ID/ZOHO_CLIENT_SECRET missing).');
    return app;
  }
  return { clientId: zoho.clientId, clientSecret: zoho.clientSecret, region: zoho.region };
}

// Returns a valid (non-expired) access token for this user, refreshing and
// persisting a new one if needed. Throws if the user has no Zoho connection.
async function getValidAccessToken(user) {
  const zoho = store.getDecryptedZoho(user);
  if (!zoho || !zoho.refreshToken) {
    throw new Error('This account is not connected to Zoho Mail yet.');
  }

  if (zoho.accessToken && zoho.expiresAt && zoho.expiresAt - Date.now() > 120000) {
    return zoho;
  }

  const app = resolveApp(zoho);
  const refreshed = await refreshAccessToken({ refreshToken: zoho.refreshToken, ...app });

  const updatedZoho = { ...zoho, accessToken: refreshed.accessToken, expiresAt: refreshed.expiresAt };
  await store.setUserZoho(user.id, updatedZoho);

  return updatedZoho;
}

module.exports = {
  getRegionDomains,
  getInstanceApp,
  buildAuthUrl,
  exchangeCodeForTokens,
  refreshAccessToken,
  fetchAccountInfo,
  resolveApp,
  getValidAccessToken
};
