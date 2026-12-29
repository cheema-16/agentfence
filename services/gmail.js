// Google OAuth 2.0 aur Gmail API (sirf parhne ki ijazat: gmail.readonly).
// Is file mein Gmail ko likhne, bhejne ya mitane wali koi request nahi hai, aur scope bhi iski ijazat nahi deta.
const crypto = require('crypto');
const { encrypt, decrypt, encryptionKey, randomToken } = require('../lib/crypto');
const { HttpError } = require('../lib/http');

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
// Tests mein yeh pate ek nakli Google server ki taraf mor diye jate hain
const URLS = () => ({
  auth: process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
  token: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
  revoke: process.env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke',
  api: process.env.GMAIL_API_URL || 'https://gmail.googleapis.com/gmail/v1/users/me',
});

class GmailError extends Error { constructor(kind, message) { super(message); this.kind = kind; } }

function config() {
  const missing = [];
  if (!process.env.GOOGLE_CLIENT_ID) missing.push('GOOGLE_CLIENT_ID');
  if (!process.env.GOOGLE_CLIENT_SECRET) missing.push('GOOGLE_CLIENT_SECRET');
  if (!encryptionKey()) missing.push('TOKEN_ENCRYPTION_KEY');
  return { ready: !missing.length, missing, redirect: process.env.GOOGLE_REDIRECT_URI || `http://localhost:${process.env.PORT || 3000}/api/accounts/google/callback` };
}

function startAuth() {
  const c = config();
  if (!c.ready) throw new HttpError(503, `Gmail is not set up yet. Missing in .env: ${c.missing.join(', ')}. See docs/GMAIL_SETUP.md.`, 'gmail_not_configured');
  const state = randomToken(24), verifier = randomToken(48);
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: c.redirect, response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent select_account', state,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  });
  return { url: `${URLS().auth}?${q}`, state, verifier };
}

async function request(url, options = {}) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw new GmailError('network', 'Could not reach Google. Check the internet connection and try again.');
  }
}
async function tokenCall(params) {
  const res = await request(URLS().token, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (data.error === 'invalid_grant') throw new GmailError('reconnect', 'Google access has expired or was removed. Connect the account again.');
  if (res.status >= 500 || res.status === 429) throw new GmailError('network', 'Google is busy right now. Try again in a minute.');
  throw new GmailError('config', `Google refused the request (${String(data.error || res.status).slice(0, 60)}). Check the client ID, secret and redirect address.`);
}

async function exchangeCode(code, verifier) {
  const t = await tokenCall({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: config().redirect });
  const granted = String(t.scope || '').split(' ');
  if (!granted.includes(SCOPE)) throw new GmailError('consent', 'Permission to read Gmail was not given. Connect again and tick the Gmail box.');
  if (!t.refresh_token) throw new GmailError('consent', 'Google did not return a long-term token. Connect again.');
  return { refresh_token_enc: encrypt(t.refresh_token), access_token_enc: encrypt(t.access_token), access_expires_at: new Date(Date.now() + (t.expires_in || 3600) * 1000), scope: SCOPE };
}

async function accessToken(account) {
  if (!account.refresh_token_enc) throw new GmailError('reconnect', 'This account is disconnected. Connect it again.');
  if (!encryptionKey()) throw new GmailError('config', 'TOKEN_ENCRYPTION_KEY is missing in .env.');
  let refresh;
  try {
    if (account.access_token_enc && account.access_expires_at > new Date(Date.now() + 60000)) return decrypt(account.access_token_enc);
    refresh = decrypt(account.refresh_token_enc);
  } catch (e) { throw new GmailError('reconnect', 'The saved Google token cannot be opened (the encryption key changed). Connect the account again.'); }
  const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: refresh });
  account.access_token_enc = encrypt(t.access_token);
  account.access_expires_at = new Date(Date.now() + (t.expires_in || 3600) * 1000);
  if (account.save) await account.save();
  return t.access_token;
}

async function get(account, path, params = {}) {
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken(account);
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) q.set(k, v);
    const res = await request(`${URLS().api}${path}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) return res.json();
    const body = await res.json().catch(() => ({}));
    const reason = JSON.stringify(body.error && body.error.errors || '');
    if (res.status === 404) throw new GmailError('not_found', 'This message is no longer in Gmail.');
    const quota = res.status === 429 || (res.status === 403 && /rateLimit|quota/i.test(reason));
    if ((quota || res.status >= 500) && attempt < 3) { await new Promise((r) => setTimeout(r, 400 * 2 ** attempt + Math.random() * 200)); continue; }
    if (quota) throw new GmailError('quota', 'Gmail limit reached. Wait a minute, then sync again.');
    if (res.status === 401 && attempt < 1) { account.access_expires_at = new Date(0); continue; }
    if (res.status === 401) throw new GmailError('reconnect', 'Google access has expired or was removed. Connect the account again.');
    if (res.status === 403) throw new GmailError('config', 'Google refused access. Check that the Gmail API is enabled and this address is a test user.');
    throw new GmailError('network', `Gmail answered with an error (${res.status}). Try again.`);
  }
}

const profile = (a) => get(a, '/profile');
const listMessages = (a, max, pageToken) => get(a, '/messages', { maxResults: max, pageToken, labelIds: 'INBOX' });
const getMessage = (a, id) => get(a, `/messages/${encodeURIComponent(id)}`, { format: 'full' });

// Pichle sync ke baad aane wale naye messages. null = history purani ho gayi, poora sync chahiye
async function newMessageIds(a, startHistoryId) {
  const ids = new Set();
  let pageToken, last = startHistoryId;
  for (let page = 0; page < 10; page++) {
    let r;
    try { r = await get(a, '/history', { startHistoryId, historyTypes: 'messageAdded', labelId: 'INBOX', maxResults: 100, pageToken }); } catch (e) {
      if (e.kind === 'not_found') return null;
      throw e;
    }
    for (const h of r.history || []) for (const m of h.messagesAdded || []) ids.add(m.message.id);
    last = r.historyId || last;
    pageToken = r.nextPageToken;
    if (!pageToken) return { ids: [...ids], historyId: last };
  }
  return null;
}

async function revoke(account) {
  if (!account.refresh_token_enc) return true;
  try {
    const res = await request(URLS().revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: decrypt(account.refresh_token_enc) }) });
    return res.ok;
  } catch (e) { return false; }
}

// Gmail ka message → analyzer ki shakal
function decodePart(p) {
  const buf = Buffer.from(p.body.data, 'base64url');
  const ct = ((p.headers || []).find((h) => h.name.toLowerCase() === 'content-type') || {}).value || '';
  const cs = (/charset="?([\w-]+)/i.exec(ct) || [])[1] || 'utf-8';
  try { return new TextDecoder(cs).decode(buf); } catch (e) { return buf.toString('utf8'); }
}
function toMessage(g) {
  const out = { headers: (g.payload && g.payload.headers) || [], text: '', html: '', attachments: [] };
  const walk = (p, depth) => {
    if (!p || depth > 20) return;
    if (p.filename) out.attachments.push({ filename: p.filename, mime: p.mimeType, size: p.body && p.body.size });
    else if (p.body && p.body.data) {
      if (p.mimeType === 'text/plain') out.text += (out.text ? '\n' : '') + decodePart(p);
      else if (p.mimeType === 'text/html') out.html += decodePart(p);
    }
    (p.parts || []).forEach((x) => walk(x, depth + 1));
  };
  walk(g.payload, 0);
  return out;
}

module.exports = { SCOPE, GmailError, config, startAuth, exchangeCode, profile, listMessages, getMessage, newMessageIds, revoke, toMessage };
