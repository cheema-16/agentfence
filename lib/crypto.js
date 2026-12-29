// Passwords (scrypt), session tokens aur Gmail tokens (AES-256-GCM)
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

const randomToken = (n = 32) => crypto.randomBytes(n).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw.normalize('NFKC'), salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
async function checkPassword(pw, stored) {
  const [, salt, key] = String(stored).split('$');
  const want = Buffer.from(key || '', 'base64');
  const got = await scrypt(pw.normalize('NFKC'), Buffer.from(salt || '', 'base64'), 64);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
const safeEqual = (a, b) => {
  const x = Buffer.from(sha256(String(a))), y = Buffer.from(sha256(String(b)));
  return crypto.timingSafeEqual(x, y);
};

// .env ki TOKEN_ENCRYPTION_KEY: 64 hex characters (npm run setup khud banata hai)
function encryptionKey() {
  const k = process.env.TOKEN_ENCRYPTION_KEY || '';
  return /^[0-9a-f]{64}$/i.test(k) ? Buffer.from(k, 'hex') : null;
}
function encrypt(text) {
  const key = encryptionKey();
  if (!key) throw new Error('TOKEN_ENCRYPTION_KEY is missing or not 64 hex characters');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), data].map((x) => (typeof x === 'string' ? x : x.toString('base64url'))).join('.');
}
function decrypt(blob) {
  const [v, iv, tag, data] = String(blob).split('.');
  if (v !== 'v1') throw new Error('Unknown token format');
  const d = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}

module.exports = { randomToken, sha256, hashPassword, checkPassword, safeEqual, encryptionKey, encrypt, decrypt };
