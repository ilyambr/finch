const express = require('express');
const axios = require('axios');
const path = require('path');
const cookieParser = require('cookie-parser');
const dns = require('dns').promises;

const store = require('./lib/store');
const auth = require('./lib/auth');
const zoho = require('./lib/zoho');
const pendingZoho = require('./lib/pendingZoho');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1); // needed for correct req.secure behind a reverse proxy on a remote deployment

// Security headers on every response, including static assets. style-src needs
// 'unsafe-inline' (the UI uses plenty of inline style="" attributes) and the
// Google Fonts host (index.css @imports it); everything else stays locked to
// 'self'. frame-ancestors 'none' blocks this app from being framed elsewhere
// (clickjacking); object-src/base-uri/form-action are locked down as routine
// hardening.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

app.use((req, res, next) => {
  res.set('Content-Security-Policy', CSP);
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY'); // belt-and-suspenders for browsers that predate frame-ancestors
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use(auth.attachUserIfPresent);

function getBaseUrl(req) {
  return process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
}

function providerFlags() {
  return {
    zoho: !!zoho.getInstanceApp()
  };
}

// Branding is a config knob (env vars), not hardcoded, so a specifically-branded
// deployment and a generic self-hosted one can run from the exact same code,
// and pulling upstream updates never conflicts with your branding.
function brandingConfig() {
  return {
    appName: process.env.BRAND_NAME || 'Finch',
    logoUrl: process.env.BRAND_LOGO_URL || '/logo.png',
    accentColor: process.env.BRAND_ACCENT_COLOR || null
  };
}

app.get('/api/branding', (req, res) => {
  res.json(brandingConfig());
});

// Finds an existing user by email, or creates a new one - identity is entirely
// derived from the Zoho account's own email address, there's no separate signup.
async function findOrCreateUserByEmail(email) {
  const existing = store.findUserByEmail(email);
  if (existing) return existing;
  return store.createUser({ email });
}

// ---------------------------------------------------------------------------
// Account status
// ---------------------------------------------------------------------------

app.get('/api/status', (req, res) => {
  const user = req.user;
  res.json({
    authenticated: !!user,
    email: user ? user.email : null,
    createdAt: user ? user.createdAt : null,
    zohoConnected: !!(user && user.zoho && user.zoho.refreshToken),
    zohoEmail: user && user.zoho ? user.zoho.emailAddress : null,
    signature: user ? (user.signature || '') : '',
    providers: providerFlags()
  });
});

app.post('/api/account/signature', auth.requireAuth, async (req, res) => {
  const { signature } = req.body;
  await store.updateUser(req.user.id, { signature: typeof signature === 'string' ? signature : '' });
  res.json({ success: true });
});

app.post('/api/logout', async (req, res) => {
  if (req.sessionToken) {
    await store.deleteSession(req.sessionToken);
  }
  auth.clearSessionCookie(res);
  res.json({ success: true, message: 'Signed out.' });
});

// ---------------------------------------------------------------------------
// Sign in with Zoho - the only login method. Two paths, one callback:
//
//   1. Instance app (operator set ZOHO_CLIENT_ID/SECRET): one-click, state=instance.
//   2. Bring-your-own app (self-hoster's own Zoho Developer Console app): the
//      clientId/clientSecret/region are POSTed first, stashed in a short-lived
//      encrypted cookie (see lib/pendingZoho.js) because there's no account to
//      attach them to yet, then picked back up in the callback, state=byo.
//
// Either way, signing in and connecting Zoho Mail happen in the same step -
// there's no separate account system to log into first.
// ---------------------------------------------------------------------------

function zohoRedirectUri(req) {
  return `${getBaseUrl(req)}/oauth2callback`;
}

app.get('/api/auth/zoho', (req, res) => {
  const instanceApp = zoho.getInstanceApp();
  if (!instanceApp) {
    return res.status(400).send('Sign in with Zoho is not configured on this instance.');
  }
  const nonce = auth.generateOauthNonce();
  auth.setOauthNonceCookie(req, res, nonce);
  res.redirect(zoho.buildAuthUrl({
    clientId: instanceApp.clientId,
    region: instanceApp.region,
    redirectUri: zohoRedirectUri(req),
    state: `instance:${nonce}`
  }));
});

app.post('/api/auth/zoho/byo', (req, res) => {
  const { clientId, clientSecret, region } = req.body;
  if (!clientId || !clientSecret || !region) {
    return res.status(400).json({ error: 'Missing required configuration fields' });
  }
  pendingZoho.stash(req, res, { clientId, clientSecret, region });
  res.json({ success: true });
});

app.get('/api/auth/zoho/byo/start', (req, res) => {
  const pending = pendingZoho.read(req);
  if (!pending || !pending.clientId) {
    return res.status(400).send('Submit your Client ID and Secret first.');
  }
  res.redirect(zoho.buildAuthUrl({
    clientId: pending.clientId,
    region: pending.region,
    redirectUri: zohoRedirectUri(req),
    state: 'byo'
  }));
});

app.get('/oauth2callback', async (req, res) => {
  const { code, error, state: rawState } = req.query;
  if (error) return res.status(400).send(`Zoho OAuth error: ${error}`);
  if (!code) return res.status(400).send('Missing authorization code.');

  // 'instance' state carries a nonce ("instance:<nonce>") checked against the
  // cookie set when the flow started; 'byo' doesn't need one since reading the
  // pending-credentials cookie already requires being the same browser.
  const separatorIndex = (rawState || '').indexOf(':');
  const state = separatorIndex === -1 ? rawState : rawState.slice(0, separatorIndex);
  const nonce = separatorIndex === -1 ? null : rawState.slice(separatorIndex + 1);
  if (state === 'instance' && !auth.consumeOauthNonce(req, res, nonce)) {
    return res.status(400).send('Invalid or expired sign-in request - please try again.');
  }

  const redirectUri = zohoRedirectUri(req);

  try {
    if (state === 'instance') {
      const instanceApp = zoho.getInstanceApp();
      if (!instanceApp) return res.status(500).send('Instance Zoho app is not configured.');

      const tokens = await zoho.exchangeCodeForTokens({ code, redirectUri, ...instanceApp });
      const user = await findOrCreateUserByEmail(tokens.emailAddress);
      await store.setUserZoho(user.id, { usesInstanceApp: true, region: instanceApp.region, ...tokens });

      const sessionToken = await store.createSession(user.id);
      auth.setSessionCookie(req, res, sessionToken);
      return res.redirect('/');
    }

    if (state === 'byo') {
      const pending = pendingZoho.read(req);
      pendingZoho.clear(res);
      if (!pending || !pending.clientId) {
        return res.status(400).send('Your credentials expired before the Zoho login finished - please try again.');
      }

      const tokens = await zoho.exchangeCodeForTokens({
        code,
        redirectUri,
        clientId: pending.clientId,
        clientSecret: pending.clientSecret,
        region: pending.region
      });

      const user = await findOrCreateUserByEmail(tokens.emailAddress);
      await store.setUserZoho(user.id, {
        usesInstanceApp: false,
        clientId: pending.clientId,
        clientSecret: pending.clientSecret,
        region: pending.region,
        ...tokens
      });

      const sessionToken = await store.createSession(user.id);
      auth.setSessionCookie(req, res, sessionToken);
      return res.redirect('/');
    }

    return res.status(400).send('Unknown or missing OAuth state.');
  } catch (err) {
    const details = err.response ? JSON.stringify(err.response.data) : err.message;
    console.error('Zoho OAuth callback error:', details);
    res.status(500).send(`Zoho connection failed: ${details}`);
  }
});

app.post('/api/account/disconnect-zoho', auth.requireAuth, async (req, res) => {
  await store.clearUserZoho(req.user.id);
  res.json({ success: true, message: 'Zoho Mail disconnected from this account.' });
});

// ---------------------------------------------------------------------------
// Mail data (all require both a logged-in account and a connected Zoho Mail)
// ---------------------------------------------------------------------------

async function requireZohoConnection(req, res, next) {
  if (!req.user.zoho || !req.user.zoho.refreshToken) {
    return res.status(400).json({ error: 'Zoho Mail is not connected to this account.' });
  }
  next();
}

app.get('/api/folders', auth.requireAuth, requireZohoConnection, async (req, res) => {
  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const response = await axios.get(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/folders`, {
      headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` }
    });
    res.json(response.data);
  } catch (error) {
    console.error('Error fetching folders:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/messages', auth.requireAuth, requireZohoConnection, async (req, res) => {
  const { folderId, start = 1, limit = 20, status = 'all' } = req.query;
  if (!folderId) return res.status(400).json({ error: 'Missing folderId parameter' });

  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const response = await axios.get(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/messages/view`, {
      headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` },
      params: { folderId, start, limit, status }
    });
    res.json(response.data);
  } catch (error) {
    console.error('Error fetching messages:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// "All Mail" - Zoho's list API is always scoped to one folder (no native
// cross-folder mode), so this fans out to every folder except Trash/Spam,
// merges the results, and sorts by received time - same convention Gmail's
// All Mail uses for what it excludes.
app.get('/api/messages/all', auth.requireAuth, requireZohoConnection, async (req, res) => {
  const { limit = 50 } = req.query;
  const mergedLimit = Math.min(Number(limit) || 50, 200);

  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);

    const foldersResponse = await axios.get(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/folders`, {
      headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` }
    });
    const folders = (foldersResponse.data && foldersResponse.data.data) || [];
    const includedFolders = folders.filter(f => {
      const name = (f.folderName || '').toLowerCase();
      return !name.includes('trash') && !name.includes('deleted') && !name.includes('spam') && !name.includes('junk');
    });

    const perFolderResults = await Promise.all(includedFolders.map(async folder => {
      try {
        const response = await axios.get(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/messages/view`, {
          headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` },
          params: { folderId: folder.folderId, start: 1, limit: mergedLimit, status: 'all' }
        });
        const messages = (response.data && response.data.data) || [];
        return messages.map(m => ({ ...m, folderId: folder.folderId, folderName: folder.folderName }));
      } catch (err) {
        console.error(`Error fetching messages for folder ${folder.folderId}:`, err.message);
        return [];
      }
    }));

    const merged = perFolderResults
      .flat()
      .sort((a, b) => Number(b.receivedTime) - Number(a.receivedTime))
      .slice(0, mergedLimit);

    res.json({ status: { code: 200 }, data: merged });
  } catch (error) {
    console.error('Error fetching all mail:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/messages/:id/content', auth.requireAuth, requireZohoConnection, async (req, res) => {
  const { id } = req.params;
  const { folderId } = req.query;
  if (!folderId) return res.status(400).json({ error: 'Missing folderId parameter' });

  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const contentUrl = `https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/folders/${folderId}/messages/${id}/content`;
    const response = await axios.get(contentUrl, {
      headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` }
    });
    res.json(response.data);
  } catch (error) {
    console.error('Error fetching email body:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Star, mark read/unread, and move-to-folder all go through the same Zoho
// "updatemessage" endpoint, distinguished only by `mode`.
async function callUpdateMessage(zohoInfo, payload) {
  return axios.put(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/updatemessage`, payload, {
    headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}`, 'Content-Type': 'application/json' }
  });
}

// Zoho's closest concept to Gmail's star is a message flag - "important" is used
// as the on-state, "flag_not_set" clears it.
app.post('/api/messages/:id/star', auth.requireAuth, requireZohoConnection, async (req, res) => {
  const { starred } = req.body;
  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const response = await callUpdateMessage(zohoInfo, {
      mode: 'setFlag',
      messageId: [req.params.id],
      flagid: starred ? 'important' : 'flag_not_set'
    });
    res.json(response.data);
  } catch (error) {
    const errData = error.response ? error.response.data : {};
    console.error('Error setting star/flag:', error.message, errData);
    res.status(500).json({ error: error.message, details: errData });
  }
});

app.post('/api/messages/:id/read-status', auth.requireAuth, requireZohoConnection, async (req, res) => {
  const { read } = req.body;
  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const response = await callUpdateMessage(zohoInfo, {
      mode: read ? 'markAsRead' : 'markAsUnread',
      messageId: [req.params.id]
    });
    res.json(response.data);
  } catch (error) {
    const errData = error.response ? error.response.data : {};
    console.error('Error updating read status:', error.message, errData);
    res.status(500).json({ error: error.message, details: errData });
  }
});

// Used for "Report spam" (moves to the account's Spam/Junk folder) - the
// destination folder is just any folder the caller already has an ID for.
app.post('/api/messages/:id/move', auth.requireAuth, requireZohoConnection, async (req, res) => {
  const { destFolderId } = req.body;
  if (!destFolderId) return res.status(400).json({ error: 'Missing destFolderId' });

  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const response = await callUpdateMessage(zohoInfo, {
      mode: 'moveMessage',
      messageId: [req.params.id],
      destfolderId: destFolderId
    });
    res.json(response.data);
  } catch (error) {
    const errData = error.response ? error.response.data : {};
    console.error('Error moving message:', error.message, errData);
    res.status(500).json({ error: error.message, details: errData });
  }
});

// Delete moves to Trash by default; ?expunge=true deletes permanently (used for
// deleting something already in Trash).
app.delete('/api/messages/:id', auth.requireAuth, requireZohoConnection, async (req, res) => {
  const { folderId, expunge } = req.query;
  if (!folderId) return res.status(400).json({ error: 'Missing folderId parameter' });

  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const deleteUrl = `https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/folders/${folderId}/messages/${req.params.id}`;
    const response = await axios.delete(deleteUrl, {
      headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` },
      params: { expunge: expunge === 'true' }
    });
    res.json(response.data);
  } catch (error) {
    const errData = error.response ? error.response.data : {};
    console.error('Error deleting message:', error.message, errData);
    res.status(500).json({ error: error.message, details: errData });
  }
});

// Empty Trash - Zoho has no bulk-delete API, so this pages through every message
// in the Trash folder and permanently deletes each one (expunge=true) individually,
// a handful at a time so we don't hammer their API.
app.post('/api/trash/empty', auth.requireAuth, requireZohoConnection, async (req, res) => {
  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);

    const foldersResponse = await axios.get(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/folders`, {
      headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` }
    });
    const folders = (foldersResponse.data && foldersResponse.data.data) || [];
    const trashFolder = folders.find(f => {
      const name = (f.folderName || '').toLowerCase();
      return name.includes('trash') || name.includes('deleted');
    });

    if (!trashFolder) {
      return res.status(404).json({ error: 'Could not find a Trash folder on this account.' });
    }

    // Page through Trash collecting every message ID, up to a sane safety cap.
    const messageIds = [];
    const PAGE_SIZE = 200;
    const MAX_MESSAGES = 5000;
    let start = 1;

    while (messageIds.length < MAX_MESSAGES) {
      const response = await axios.get(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/messages/view`, {
        headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` },
        params: { folderId: trashFolder.folderId, start, limit: PAGE_SIZE, status: 'all' }
      });
      const page = (response.data && response.data.data) || [];
      if (page.length === 0) break;

      messageIds.push(...page.map(m => m.messageId));
      if (page.length < PAGE_SIZE) break;
      start += PAGE_SIZE;
    }

    // Delete a handful concurrently at a time rather than all-at-once or fully serial.
    const CONCURRENCY = 5;
    let deletedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < messageIds.length; i += CONCURRENCY) {
      const batch = messageIds.slice(i, i + CONCURRENCY);
      const results = await Promise.allSettled(batch.map(messageId =>
        axios.delete(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/folders/${trashFolder.folderId}/messages/${messageId}`, {
          headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` },
          params: { expunge: true }
        })
      ));
      results.forEach(r => { r.status === 'fulfilled' ? deletedCount++ : failedCount++; });
    }

    res.json({ deletedCount, failedCount, totalFound: messageIds.length });
  } catch (error) {
    const errData = error.response ? error.response.data : {};
    console.error('Error emptying trash:', error.message, errData);
    res.status(500).json({ error: error.message, details: errData });
  }
});

// Raw MIME source - backs both "Show original" and "Download message" (.eml).
app.get('/api/messages/:id/original', auth.requireAuth, requireZohoConnection, async (req, res) => {
  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const originalUrl = `https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/messages/${req.params.id}/originalmessage`;
    const response = await axios.get(originalUrl, {
      headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}` },
      responseType: 'text',
      transformResponse: [(data) => data] // keep the raw body as-is, whatever shape Zoho returns
    });
    res.type('text/plain').send(response.data);
  } catch (error) {
    console.error('Error fetching original message:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/messages/send', auth.requireAuth, requireZohoConnection, async (req, res) => {
  const { toAddress, subject, content, fromAddress, attachments, mode } = req.body;
  if (!toAddress || !subject || !content) {
    return res.status(400).json({ error: 'Missing toAddress, subject, or content' });
  }

  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const payload = {
      fromAddress: fromAddress || zohoInfo.emailAddress,
      toAddress,
      subject,
      content,
      mailFormat: 'html'
    };

    // mode:'draft' saves without sending (used by the compose modal's "Save as Draft" action)
    if (mode === 'draft') {
      payload.mode = 'draft';
    }

    // Attachment refs come from /api/messages/attachments - each just needs the three
    // identifiers Zoho returned from the upload, not the file bytes themselves.
    if (Array.isArray(attachments) && attachments.length > 0) {
      payload.attachments = attachments
        .filter(a => a && a.storeName && a.attachmentPath && a.attachmentName)
        .map(a => ({ storeName: a.storeName, attachmentPath: a.attachmentPath, attachmentName: a.attachmentName }));
    }

    const response = await axios.post(`https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/messages`, payload, {
      headers: { Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}`, 'Content-Type': 'application/json' }
    });
    res.json(response.data);
  } catch (error) {
    const errData = error.response ? error.response.data : {};
    console.error('Error sending message:', error.message, errData);
    res.status(500).json({ error: error.message, details: errData });
  }
});

// Uploads a single file's raw bytes and hands back the storeName/attachmentPath/
// attachmentName the send API needs to reference it - the file itself never
// touches our own storage, just passes through to Zoho.
app.post('/api/messages/attachments', auth.requireAuth, requireZohoConnection, express.raw({ type: '*/*', limit: '25mb' }), async (req, res) => {
  const { fileName } = req.query;
  if (!fileName) {
    return res.status(400).json({ error: 'Missing fileName query parameter' });
  }
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'Missing file body' });
  }

  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const uploadUrl = `https://${zohoInfo.regionDomain}/api/accounts/${zohoInfo.accountId}/messages/attachments`;

    const response = await axios.post(uploadUrl, req.body, {
      headers: {
        Authorization: `Zoho-oauthtoken ${zohoInfo.accessToken}`,
        'Content-Type': 'application/octet-stream'
      },
      params: { fileName },
      maxBodyLength: Infinity,
      maxContentLength: Infinity
    });

    res.json(response.data);
  } catch (error) {
    const errData = error.response ? error.response.data : {};
    console.error('Error uploading attachment:', error.message, errData);
    res.status(500).json({ error: error.message, details: errData });
  }
});

app.get('/api/account/storage', auth.requireAuth, requireZohoConnection, async (req, res) => {
  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const accountInfo = await zoho.fetchAccountInfo({ accessToken: zohoInfo.accessToken, apiDomain: zohoInfo.regionDomain });

    // Zoho's accounts API is inconsistent here: usedStorage comes back in MB,
    // but planStorage comes back in GB (not MB despite the naming symmetry) -
    // normalize both to MB before sending them to the client.
    const usedMB = Number(accountInfo.raw.usedStorage) || 0;
    const planMB = (Number(accountInfo.raw.planStorage) || 0) * 1024;

    res.json({ usedMB, planMB });
  } catch (error) {
    console.error('Error fetching storage info:', error.message);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/aliases', auth.requireAuth, requireZohoConnection, async (req, res) => {
  try {
    const zohoInfo = await zoho.getValidAccessToken(req.user);
    const accountInfo = await zoho.fetchAccountInfo({ accessToken: zohoInfo.accessToken, apiDomain: zohoInfo.regionDomain });

    const sendMailDetails = Array.isArray(accountInfo.raw.sendMailDetails) ? accountInfo.raw.sendMailDetails : [];
    const data = sendMailDetails.length > 0
      ? sendMailDetails
      : [{ fromAddress: zohoInfo.emailAddress, displayName: zohoInfo.emailAddress, isDefault: true }];

    res.json({ status: { code: 200 }, data });
  } catch (error) {
    console.error('Error fetching aliases:', error.message);
    res.json({
      status: { code: 200 },
      data: [{ fromAddress: req.user.zoho.emailAddress, displayName: req.user.zoho.emailAddress, isDefault: true }]
    });
  }
});

// ---------------------------------------------------------------------------
// BIMI (Brand Indicators for Message Identification) logo lookup - public,
// no account data involved, just a DNS TXT lookup.
// ---------------------------------------------------------------------------

const bimiCache = new Map();
const BIMI_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

app.get('/api/bimi', async (req, res) => {
  const { domain } = req.query;
  if (!domain || !/^[a-z0-9.-]+$/i.test(domain)) {
    return res.status(400).json({ error: 'Missing or invalid domain parameter' });
  }

  const cached = bimiCache.get(domain);
  if (cached && Date.now() - cached.time < BIMI_CACHE_TTL_MS) {
    return res.json(cached.data);
  }

  try {
    const records = await dns.resolveTxt(`default._bimi.${domain}`);
    const txt = records.map(parts => parts.join('')).find(entry => entry.toLowerCase().startsWith('v=bimi1'));

    let logoUrl = null;
    if (txt) {
      const match = txt.match(/l=([^;]+)/i);
      if (match) logoUrl = match[1].trim();
    }

    const data = { domain, logoUrl };
    bimiCache.set(domain, { time: Date.now(), data });
    res.json(data);
  } catch (error) {
    const data = { domain, logoUrl: null };
    bimiCache.set(domain, { time: Date.now(), data });
    res.json(data);
  }
});

// ---------------------------------------------------------------------------

app.listen(PORT, () => {
  console.log(`Finch server running at http://localhost:${PORT}`);
  const flags = providerFlags();
  console.log(`Sign in with Zoho: ${flags.zoho ? 'instance app configured' : 'bring-your-own only (no ZOHO_CLIENT_ID/SECRET set)'}`);
});
