// AES-256-GCM encryption for secrets at rest (Zoho client secrets, OAuth tokens,
// and the short-lived pending-credentials cookie used during the bring-your-own
// sign-in flow). Key comes from ENCRYPTION_KEY (64 hex chars = 32 bytes) if set,
// otherwise a key is generated once and persisted to data/.encryption-key.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KEY_FILE = path.join(__dirname, '..', 'data', '.encryption-key');
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // recommended IV length for GCM

let cachedKey = null;

function loadOrCreateKey() {
  if (cachedKey) return cachedKey;

  const envKey = process.env.ENCRYPTION_KEY;
  if (envKey) {
    if (!/^[0-9a-f]{64}$/i.test(envKey)) {
      throw new Error('ENCRYPTION_KEY must be a 64-character hex string (32 bytes).');
    }
    cachedKey = Buffer.from(envKey, 'hex');
    return cachedKey;
  }

  if (fs.existsSync(KEY_FILE)) {
    const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
    cachedKey = Buffer.from(hex, 'hex');
    return cachedKey;
  }

  const generated = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  fs.writeFileSync(KEY_FILE, generated.toString('hex'), { mode: 0o600 });
  console.log(`Generated a new encryption key at ${KEY_FILE}. Back this up, or set ENCRYPTION_KEY yourself for real deployments.`);
  cachedKey = generated;
  return cachedKey;
}

// Returns null for null/undefined input so optional fields stay optional.
function encrypt(plaintext) {
  if (plaintext === null || plaintext === undefined) return null;

  const key = loadOrCreateKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const ciphertext = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext.toString('hex')}`;
}

function decrypt(payload) {
  if (payload === null || payload === undefined) return null;

  const parts = String(payload).split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted payload.');
  }

  const [, ivHex, authTagHex, ciphertextHex] = parts;
  const key = loadOrCreateKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));

  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, 'hex')),
    decipher.final()
  ]);

  return plaintext.toString('utf8');
}

module.exports = { encrypt, decrypt };
