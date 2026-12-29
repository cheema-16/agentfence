// Express ke liye chhote helpers: errors, cookies, security headers, rate limit, input checks
const crypto = require('crypto');

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const bad = (msg) => new HttpError(400, msg, 'bad_request');
const notFound = (what = 'Record') => new HttpError(404, `${what} not found`, 'not_found');

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { /* ghalat cookie */ } }
  }
  return out;
}

function securityHeaders(req, res, next) {
  req.correlationId = crypto.randomBytes(6).toString('hex');
  res.setHeader('X-Correlation-Id', req.correlationId);
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
}

// Memory mein ginti (ek server ke liye kaafi hai)
function rateLimit({ windowMs, max, key = (req) => (req.user ? 'u' + req.user.id : req.ip) }) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req), now = Date.now();
    let h = hits.get(k);
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(k, h); }
    if (++h.n > max) {
      res.setHeader('Retry-After', Math.ceil((h.reset - now) / 1000));
      return next(new HttpError(429, `Too many requests. Try again in ${Math.ceil((h.reset - now) / 1000)} seconds.`, 'rate_limited'));
    }
    next();
  };
}

// ---- input checks ----
function str(v, name, { min = 0, max = 200, required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${name} is required`);
    return '';
  }
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  const t = v.trim();
  if (t.length < min) throw bad(`${name} must have at least ${min} characters`);
  if (t.length > max) throw bad(`${name} can have at most ${max} characters`);
  return t;
}
function oneOf(v, name, list, fallback) {
  if ((v === undefined || v === '') && fallback !== undefined) return fallback;
  if (!list.includes(v)) throw bad(`${name} must be one of: ${list.join(', ')}`);
  return v;
}
function int(v, name, { min = 1, max = 1e9, fallback } = {}) {
  if ((v === undefined || v === '') && fallback !== undefined) return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${name} must be a whole number from ${min} to ${max}`);
  return n;
}
const paging = (q, def = 25) => {
  const page = int(q.page, 'page', { max: 10000, fallback: 1 });
  const size = int(q.size, 'size', { max: 100, fallback: def });
  return { page, size, skip: (page - 1) * size };
};
// Search text ko regex ke liye mehfooz banana
const like = (s) => new RegExp(String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

// "from"/"to" (YYYY-MM-DD) ya "days"
function dateRange(q, defDays = 7) {
  const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s));
  if (q.from || q.to) {
    if ((q.from && !ok(q.from)) || (q.to && !ok(q.to))) throw bad('Dates must look like 2026-12-31');
    const to = q.to ? new Date(new Date(q.to).getTime() + 86400000) : new Date();
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - defDays * 86400000);
    if (from >= to) throw bad('The start date must be before the end date');
    return { from, to };
  }
  const days = int(q.days, 'days', { max: 365, fallback: defDays });
  return { from: new Date(Date.now() - days * 86400000), to: new Date(Date.now() + 60000) };
}

// CSV: Excel "=", "+", "-", "@" se shuru hone wale cell ko formula samajhta hai, isliye aage ' lagate hain
const csvCell = (v) => {
  let s = v instanceof Date ? v.toISOString() : String(v ?? '');
  if (/^[\s]*[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};
const toCsv = (rows) => '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

module.exports = { HttpError, bad, notFound, parseCookies, securityHeaders, rateLimit, str, oneOf, int, paging, like, dateRange, toCsv, csvCell };
