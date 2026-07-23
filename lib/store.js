// Flat-JSON persistence for accounts and sessions. A tiny per-file write queue
// keeps concurrent requests from corrupting users.json/sessions.json.
//
// There's no username/password here - identity is just "the email address of
// whichever Zoho mailbox you signed in with", so a user record only exists
// once someone has completed the Zoho OAuth flow at least once.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const secrets = require('./crypto-secrets');

const DATA_DIR = path.join(__dirname, '..', 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

fs.mkdirSync(DATA_DIR, { recursive: true });

function readJSON(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`Error reading ${file}:`, e);
    return fallback;
  }
}

function writeJSONSync(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

// Serializes writes per file so two near-simultaneous requests can't interleave
// and corrupt the JSON. Each file gets its own promise chain "tail".
const writeQueues = new Map();
function queueWrite(file, data) {
  const tail = (writeQueues.get(file) || Promise.resolve()).then(() => writeJSONSync(file, data));
  writeQueues.set(file, tail.catch(() => {})); // don't let one failure jam the queue
  return tail;
}

// ---- Users ----

function loadUsers() {
  return readJSON(USERS_FILE, []);
}

function saveUsers(users) {
  return queueWrite(USERS_FILE, users);
}

function findUserByEmail(email) {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  return loadUsers().find(u => u.email === normalized) || null;
}

function findUserById(id) {
  if (!id) return null;
  return loadUsers().find(u => u.id === id) || null;
}

async function createUser({ email }) {
  const users = loadUsers();

  const user = {
    id: crypto.randomUUID(),
    email: email.trim().toLowerCase(),
    createdAt: new Date().toISOString(),
    signature: '',
    zoho: null
  };

  users.push(user);
  await saveUsers(users);
  return user;
}

async function updateUser(id, patch) {
  const users = loadUsers();
  const index = users.findIndex(u => u.id === id);
  if (index === -1) throw new Error(`No user with id ${id}`);

  users[index] = { ...users[index], ...patch };
  await saveUsers(users);
  return users[index];
}

// Merge a plaintext Zoho connection into a user's record, encrypting the
// sensitive fields before they touch disk.
async function setUserZoho(id, zoho) {
  const encrypted = {
    ...zoho,
    clientSecret: zoho.clientSecret !== undefined ? secrets.encrypt(zoho.clientSecret) : undefined,
    accessToken: zoho.accessToken !== undefined ? secrets.encrypt(zoho.accessToken) : undefined,
    refreshToken: zoho.refreshToken !== undefined ? secrets.encrypt(zoho.refreshToken) : undefined
  };
  return updateUser(id, { zoho: encrypted });
}

// Returns the user's zoho block with clientSecret/accessToken/refreshToken decrypted,
// for the few call sites that actually need to use them (talking to Zoho's API).
function getDecryptedZoho(user) {
  if (!user || !user.zoho) return null;
  return {
    ...user.zoho,
    clientSecret: secrets.decrypt(user.zoho.clientSecret),
    accessToken: secrets.decrypt(user.zoho.accessToken),
    refreshToken: secrets.decrypt(user.zoho.refreshToken)
  };
}

async function clearUserZoho(id) {
  return updateUser(id, { zoho: null });
}

// ---- Sessions ----

function loadSessions() {
  return readJSON(SESSIONS_FILE, {});
}

function saveSessions(sessions) {
  return queueWrite(SESSIONS_FILE, sessions);
}

async function createSession(userId) {
  const sessions = loadSessions();
  const token = crypto.randomBytes(32).toString('hex');
  sessions[token] = { userId, expiresAt: Date.now() + SESSION_TTL_MS };
  await saveSessions(sessions);
  return token;
}

function getSession(token) {
  if (!token) return null;
  const sessions = loadSessions();
  const session = sessions[token];
  if (!session) return null;
  if (session.expiresAt < Date.now()) return null;
  return session;
}

async function deleteSession(token) {
  const sessions = loadSessions();
  if (sessions[token]) {
    delete sessions[token];
    await saveSessions(sessions);
  }
}

module.exports = {
  findUserByEmail,
  findUserById,
  createUser,
  updateUser,
  setUserZoho,
  getDecryptedZoho,
  clearUserZoho,
  createSession,
  getSession,
  deleteSession
};
