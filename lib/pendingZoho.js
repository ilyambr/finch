// Holds a bring-your-own Zoho app's clientId/clientSecret/region across the
// redirect to Zoho and back, for people who haven't signed in yet (there's no
// account to attach it to until the OAuth callback resolves an email address).
//
// The values are encrypted (AES-256-GCM, same key as everything else in
// crypto-secrets.js) before being put in a cookie, so the browser only ever
// holds ciphertext - it can't read the client secret, and any tampering with
// the cookie fails the GCM auth tag check on decrypt. The cookie is httpOnly,
// short-lived (10 minutes - long enough to complete the Zoho consent screen),
// and cleared as soon as it's consumed.

const secrets = require('./crypto-secrets');
const auth = require('./auth');

const COOKIE_NAME = 'zoho_pending';
const MAX_AGE_MS = 10 * 60 * 1000;

function stash(req, res, { clientId, clientSecret, region }) {
  const payload = JSON.stringify({ clientId, clientSecret, region });
  res.cookie(COOKIE_NAME, secrets.encrypt(payload), {
    httpOnly: true,
    sameSite: 'lax',
    secure: auth.isRequestSecure(req),
    maxAge: MAX_AGE_MS,
    path: '/'
  });
}

function read(req) {
  const raw = req.cookies && req.cookies[COOKIE_NAME];
  if (!raw) return null;
  try {
    return JSON.parse(secrets.decrypt(raw));
  } catch (err) {
    return null;
  }
}

function clear(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

module.exports = { stash, read, clear };
