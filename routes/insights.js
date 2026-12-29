// Dashboard, analytics, timeline, graph, reports, notifications, audit
const express = require('express');
const { Email, ToolAction, Approval, AuditEvent, Notification, ConnectedAccount, SEVERITIES } = require('../models');
const { str, oneOf, int, paging, like, dateRange, toCsv, bad } = require('../lib/http');
const { isReviewer } = require('../services/auth');
const { audit } = require('../services/events');
const { emailFilter } = require('./inbox');

const router = express.Router();
const MAX = 5000;
const mine = (user) => (isReviewer(user) ? {} : { owner_id: user.id });
const tz = (q) => int(q.tz, 'tz', { min: -840, max: 840, fallback: 0 });
const dayKey = (d, off) => new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
const tally = (list, get) => { const m = {}; for (const x of list) for (const k of [].concat(get(x))) m[k] = (m[k] || 0) + 1; return m; };

function series(range, off, emails) {
  const days = new Map();
  for (let t = range.from.getTime(); t < range.to.getTime(); t += 86400000) days.set(dayKey(new Date(t), off), { scanned: 0, flagged: 0 });
  days.set(dayKey(new Date(range.to.getTime() - 60001), off), { scanned: 0, flagged: 0 });
  for (const e of emails) { const d = days.get(dayKey(e.date, off)); if (d) { d.scanned++; if (e.flagged) d.flagged++; } }
  return [...days].map(([day, v]) => ({ day, ...v }));
}

router.get('/dashboard', async (req, res) => {
  const source = oneOf(req.query.source, 'source', ['live', 'lab'], 'live'), range = dateRange(req.query, 7), off = tz(req.query);
  const f = { owner_id: req.user.id, source, date: { $gte: range.from, $lt: range.to } };
  const [emails, blocked, pendingItems, pending, incidents, accounts] = await Promise.all([
    Email.find(f, { date: 1, flagged: 1, severity: 1 }).limit(MAX).lean(),
    ToolAction.countDocuments({ ...mine(req.user), kind: 'task', source, execution_status: 'blocked', created_at: { $gte: range.from, $lt: range.to } }),
    Approval.find({ ...mine(req.user), status: 'pending' }, { _id: 0 }).sort({ id: -1 }).limit(4).lean(),
    Approval.countDocuments({ ...mine(req.user), status: 'pending' }),
    Email.find({ ...f, flagged: true }).sort({ date: -1 }).limit(6).lean(),
    ConnectedAccount.find({ owner_id: req.user.id }).lean(),
  ]);
  const sev = tally(emails, (e) => e.severity);
  res.json({
    source, from: range.from, to: range.to, scanned: emails.length, flagged: emails.filter((e) => e.flagged).length, blocked, pending,
    severity: Object.fromEntries(SEVERITIES.map((s) => [s, sev[s] || 0])), series: series(range, off, emails),
    incidents: incidents.map((e) => ({ id: e.id, subject: e.subject, from_address: e.from_address, date: e.date, severity: e.severity, score: e.score })),
    pending_items: pendingItems, truncated: emails.length === MAX,
    accounts: accounts.map((a) => ({ id: a.id, provider: a.provider, address: a.address, status: a.status, last_sync_at: a.last_sync_at || null })),
  });
});

router.get('/analytics', async (req, res) => {
  const source = oneOf(req.query.source, 'source', ['live', 'lab'], 'live'), range = dateRange(req.query, 30), off = tz(req.query);
  const f = { ...emailFilter({ user: req.user, query: { ...req.query, source, from: undefined, to: undefined, days: undefined, q: undefined } }), date: { $gte: range.from, $lt: range.to } };
  const emails = await Email.find(f).limit(MAX).lean();
  const langs = {};
  for (const e of emails) { const l = langs[e.language] = langs[e.language] || { scanned: 0, flagged: 0 }; l.scanned++; if (e.flagged) l.flagged++; }
  const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
  res.json({ source, from: range.from, to: range.to, total: emails.length, truncated: emails.length === MAX, flagged: emails.filter((e) => e.flagged).length,
    severity: tally(emails, (e) => e.severity), series: series(range, off, emails), languages: langs, rules: top(tally(emails, (e) => e.rule_codes), 10),
    auth: Object.fromEntries(['spf', 'dkim', 'dmarc'].map((k) => [k, tally(emails, (e) => (e.auth && e.auth[k]) || 'unavailable')])),
    senders: top(tally(emails.filter((e) => e.flagged), (e) => e.from_domain || 'unknown'), 8), reviewed: tally(emails.filter((e) => e.review && e.review.label), (e) => e.review.label) });
});

// ---------- timeline aur audit log (ek hi collection se) ----------
const TIMELINE = ['threat', 'approval', 'policy', 'account'];
async function events(req, base) {
  const q = req.query, { page, size, skip } = paging(q, 30), f = { ...base };
  if (req.user.role !== 'admin') f.owner_id = { $in: [null, req.user.id] };
  if (q.category) f.category = str(q.category, 'category', { max: 20 });
  if (q.severity) f.severity = oneOf(q.severity, 'severity', ['info', 'low', 'medium', 'high', 'critical']);
  if (q.result) f.result = oneOf(q.result, 'result', ['success', 'denied', 'failed']);
  if (q.source) f.source = oneOf(q.source, 'source', ['live', 'lab', 'system']);
  if (q.from || q.to || q.days) { const r = dateRange(q); f.at = { $gte: r.from, $lt: r.to }; }
  const term = str(q.q, 'q', { max: 100 });
  if (term) f.$or = ['action', 'actor', 'detail', 'ref', 'correlation_id'].map((k) => ({ [k]: like(term) }));
  const [total, items] = await Promise.all([AuditEvent.countDocuments(f), AuditEvent.find(f, { _id: 0 }).sort({ id: -1 }).skip(skip).limit(size).lean()]);
  return { items, total, page, size };
}
router.get('/timeline', async (req, res) => {
  if (req.query.category && !TIMELINE.includes(req.query.category)) throw bad('Unknown category');
  res.json(await events(req, { category: { $in: TIMELINE } }));
});
router.get('/audit', async (req, res) => res.json(await events(req, {})));

// ---------- connection map: bhejne wale domain → email → link domain ----------
router.get('/graph', async (req, res) => {
  const f = emailFilter(req);
  const emails = await Email.find(f).sort({ score: -1, date: -1 }).limit(int(req.query.limit, 'limit', { max: 60, fallback: 25 })).lean();
  const nodes = new Map(), edges = [];
  const node = (id, type, label, extra = {}) => { if (!nodes.has(id)) nodes.set(id, { id, type, label, ...extra }); return id; };
  for (const e of emails) {
    const m = node(`m${e.id}`, 'email', e.subject || '(no subject)', { email_id: e.id, severity: e.severity });
    edges.push({ from: node(`s:${e.from_domain || 'unknown'}`, 'sender', e.from_domain || 'unknown sender'), to: m, label: 'sent' });
    for (const d of (e.url_domains || []).slice(0, 8)) edges.push({ from: m, to: node(`u:${d}`, 'link', d), label: 'links to' });
  }
  res.json({ nodes: [...nodes.values()], edges, emails: emails.length });
});

// ---------- notifications ----------
router.get('/notifications', async (req, res) => {
  const f = { owner_id: req.user.id };
  const [items, unread] = await Promise.all([Notification.find(f, { _id: 0 }).sort({ id: -1 }).limit(30).lean(), Notification.countDocuments({ ...f, read: false })]);
  res.json({ items, unread });
});
router.post('/notifications/read', async (req, res) => {
  const b = req.body || {}, f = { owner_id: req.user.id };
  if (b.id !== undefined) f.id = int(b.id, 'id');
  await Notification.updateMany(f, { $set: { read: b.read !== false } });
  res.json({ ok: true });
});

// ---------- CSV reports. Email ka matan, subject aur poora pata shamil nahi hota (jab tak khud na maanga jaye) ----------
router.get('/reports/security.csv', async (req, res) => {
  const source = oneOf(req.query.source, 'source', ['live', 'lab'], 'live'), withPrivate = req.query.private === '1';
  const range = dateRange(req.query, 30);
  const f = { ...emailFilter({ user: req.user, query: { ...req.query, source } }), date: { $gte: range.from, $lt: range.to } };
  const emails = await Email.find(f).sort({ date: -1 }).limit(MAX).lean();
  const filters = ['severity', 'language', 'flagged', 'rule', 'q'].filter((k) => req.query[k]).map((k) => `${k}=${String(req.query[k]).slice(0, 60)}`).join('; ') || 'none';
  const rows = [
    ['AgentFence security report'], ['Created', new Date()], ['Source', source === 'live' ? 'Live Gmail (read-only)' : 'Demo mailbox (synthetic)'],
    ['From', range.from], ['To', range.to], ['Filters', filters], ['Rows', emails.length],
    ['Note', 'Risk score is a rule-based estimate from 0 to 100, not a probability. A low score does not prove an email is safe.'], [],
    ['Record', 'Date', 'Sender domain', ...(withPrivate ? ['Sender', 'Subject'] : []), 'Language', 'Score', 'Severity', 'Flagged', 'SPF', 'DKIM', 'DMARC', 'Warning signs', 'Links', 'Attachments', 'Reviewed as'],
    ...emails.map((e) => [e.id, e.date, e.from_domain, ...(withPrivate ? [e.from_address, e.subject] : []), e.language, e.score ?? 'unknown', e.severity, e.flagged ? 'yes' : 'no', e.auth.spf, e.auth.dkim, e.auth.dmarc, e.rule_codes.join(' '), e.link_count, e.attachment_count, (e.review && e.review.label) || '']),
  ];
  await audit(req, { owner_id: req.user.id, action: 'report.export', category: 'report', source, detail: `${emails.length} rows${withPrivate ? ', with sender and subject' : ''}` });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="agentfence-security-${source}.csv"`);
  res.send(toCsv(rows));
});

module.exports = router;
