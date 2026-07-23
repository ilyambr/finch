// Session cookie plumbing. There's no password here - the only way to get a
// session is completing the Zoho OAuth flow, so this file just manages the
// cookie/session lifecycle, not credential verification.

const store = require('./store');

const SESSION_COOKIE_NAME = 'session';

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
  SESSION_COOKIE_NAME
};
