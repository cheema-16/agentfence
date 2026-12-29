// Integration tests ke liye: nakli Google server aur chhota HTTP client
const http = require('http');
const crypto = require('crypto');

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
function gmailMessage(id, { from = 'Ali <ali@site.test>', subject = 'Hello', text = 'Hello there', html, auth = 'mx.google.com; spf=pass; dkim=pass; dmarc=pass', date } = {}) {
  const headers = [{ name: 'Authentication-Results', value: auth }, { name: 'From', value: from }, { name: 'Subject', value: subject }, { name: 'Date', value: (date || new Date()).toUTCString() }];
  const parts = [{ mimeType: 'text/plain', filename: '', headers: [], body: { size: text.length, data: b64(text) } }];
  if (html) parts.push({ mimeType: 'text/html', filename: '', headers: [], body: { size: html.length, data: b64(html) } });
  return { id, threadId: id, payload: { mimeType: 'multipart/alternative', filename: '', headers, body: { size: 0 }, parts } };
}

async function fakeGoogle() {
  const g = { messages: [], history: [], historyId: 100, calls: [], revoked: false, mode: 'ok', scope: 'https://www.googleapis.com/auth/gmail.readonly', challenge: null, tokenN: 0 };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    let body = ''; for await (const c of req) body += c;
    g.calls.push(`${req.method} ${u.pathname}`);
    const send = (s, o) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/token') {
      const p = new URLSearchParams(body);
      if (g.revoked) return send(400, { error: 'invalid_grant' });
      if (p.get('grant_type') === 'authorization_code' && crypto.createHash('sha256').update(p.get('code_verifier')).digest('base64url') !== g.challenge) return send(400, { error: 'invalid_grant' });
      return send(200, { access_token: `at-secret-${++g.tokenN}`, refresh_token: 'rt-secret', expires_in: 3600, scope: g.scope });
    }
    if (u.pathname === '/revoke') { g.revoked = true; return send(200, {}); }
    if (req.method !== 'GET') return send(405, {});
    if (g.revoked || !/^Bearer at-secret-/.test(req.headers.authorization || '')) return send(401, {});
    if (g.mode === 'quota') return send(429, {});
    if (g.mode === 'flaky') { g.mode = 'ok'; return send(500, {}); }
    if (u.pathname === '/api/profile') return send(200, { emailAddress: g.address || 'test.mailbox@gmail.test', historyId: String(g.historyId) });
    if (u.pathname === '/api/messages') {
      const start = Number(u.searchParams.get('pageToken') || 0), n = Number(u.searchParams.get('maxResults'));
      return send(200, { messages: g.messages.slice(start, start + n).map((m) => ({ id: m.id })), nextPageToken: start + n < g.messages.length ? String(start + n) : undefined });
    }
    if (u.pathname === '/api/history') {
      const since = Number(u.searchParams.get('startHistoryId'));
      if (g.mode === 'history-gone') { g.mode = 'ok'; return send(404, {}); }
      return send(200, { historyId: String(g.historyId), history: g.history.filter((h) => h.at > since).map((h) => ({ messagesAdded: [{ message: { id: h.id } }] })) });
    }
    const m = g.messages.find((x) => u.pathname === `/api/messages/${x.id}`);
    return m ? send(200, m) : send(404, {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csecret-value', TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
    GOOGLE_AUTH_URL: `${base}/auth`, GOOGLE_TOKEN_URL: `${base}/token`, GOOGLE_REVOKE_URL: `${base}/revoke`, GMAIL_API_URL: `${base}/api` });
  g.deliver = (m) => { g.messages.unshift(m); g.history.push({ at: ++g.historyId, id: m.id }); };
  g.close = () => server.close();
  return g;
}

class Client {
  constructor(base) { this.base = base; this.cookies = new Map(); this.csrf = ''; }
  async raw(method, path, body, headers = {}) {
    const res = await fetch(this.base + path, { method, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.csrf, Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...headers } });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); if (/Max-Age=0/.test(c)) this.cookies.delete(kv.slice(0, i)); else this.cookies.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch (e) { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  get(p) { return this.raw('GET', p); }
  post(p, b = {}) { return this.raw('POST', p, b); }
  async register(name, email, password = 'correct horse') { const r = await this.post('/api/auth/register', { name, email, password }); if (r.data.csrf) this.csrf = r.data.csrf; return r; }
  async login(email, password = 'correct horse') { const r = await this.post('/api/auth/login', { email, password }); if (r.data.csrf) this.csrf = r.data.csrf; return r; }
}
module.exports = { fakeGoogle, gmailMessage, Client };
