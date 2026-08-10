// Session cookie plumbing. There's no password here - the only way to get a
// session is completing the Zoho OAuth flow, so this file just manages the
// cookie/session lifecycle, not credential verification.

const crypto = require('crypto');
const store = require('./store');

const SESSION_COOKIE_NAME = 'session';
const OAUTH_NONCE_COOKIE = 'oauth_nonce';
const OAUTH_NONCE_MAX_AGE_MS = 10 * 60 * 1000; // long enough to finish Zoho's consent screen

function isRequestSecure(req) {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function setSessionCookie(req, res, token) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isRequestSecure(req),
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/'
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
}

// Anti-CSRF nonce for the "Sign in with Zoho" instance-app flow. Without this,
// `state` was just the flow-type label 'instance' - not a secret tied to the
// browser that started the flow. An attacker could run their own Zoho consent,
// grab the resulting `code` before it's used, and send a victim a link
// straight to /oauth2callback?code=...&state=instance - logging the victim's
// browser into a session for the ATTACKER's Zoho account (login CSRF). Binding
// a random, single-use nonce (set in an httpOnly cookie when the flow starts,
// required to match on the way back) means the callback only succeeds in the
// same browser that initiated it.
function generateOauthNonce() {
  return crypto.randomBytes(16).toString('hex');
}

function setOauthNonceCookie(req, res, nonce) {
  res.cookie(OAUTH_NONCE_COOKIE, nonce, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isRequestSecure(req),
    maxAge: OAUTH_NONCE_MAX_AGE_MS,
    path: '/'
  });
}

// Reads and immediately clears the nonce cookie (single-use), then reports
// whether it matches the nonce embedded in the callback's `state` param.
function consumeOauthNonce(req, res, stateNonce) {
  const cookieNonce = req.cookies && req.cookies[OAUTH_NONCE_COOKIE];
  res.clearCookie(OAUTH_NONCE_COOKIE, { path: '/' });
  return !!cookieNonce && !!stateNonce && cookieNonce === stateNonce;
}

// Attaches req.user if a valid session cookie is present, but never rejects -
// for routes that behave differently when logged in vs. logged out (e.g. /api/status).
async function attachUserIfPresent(req, res, next) {
  const token = req.cookies && req.cookies[SESSION_COOKIE_NAME];
  const session = token ? store.getSession(token) : null;
  req.user = session ? store.findUserById(session.userId) : null;
  req.sessionToken = token || null;
  next();
}

// Rejects with 401 if there's no valid session. Assumes attachUserIfPresent
// already ran (or runs it inline if req.user is undefined).
async function requireAuth(req, res, next) {
  if (req.user === undefined) {
    await attachUserIfPresent(req, res, () => {});
  }
  if (!req.user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  next();
}

module.exports = {
  isRequestSecure,
  setSessionCookie,
  clearSessionCookie,
  attachUserIfPresent,
  requireAuth,
  generateOauthNonce,
  setOauthNonceCookie,
  consumeOauthNonce,
  SESSION_COOKIE_NAME
};
