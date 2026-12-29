// Accounts, inbox, scans, threats, links, attachments
const express = require('express');
const { ConnectedAccount, Email, ScanResult, AuditEvent, nextId, SEVERITIES } = require('../models');
const { HttpError, bad, parseCookies, rateLimit, str, oneOf, int, paging, like, dateRange } = require('../lib/http');
const { encrypt, decrypt, safeEqual } = require('../lib/crypto');
const { setCookie } = require('../services/auth');
const gmail = require('../services/gmail');
const inbox = require('../services/inbox');
const { RULE_LIST, LEVELS, ENGINE, ADVICE, readHtml } = require('../services/analyzer');
const { audit } = require('../services/events');

const accounts = express.Router(), router = express.Router(), scans = express.Router();
const syncLimit = rateLimit({ windowMs: 60000, max: 20 });
const OAUTH = 'af_oauth';

const publicAccount = (a) => ({
  id: a.id, provider: a.provider, address: a.address, status: a.status, scope: a.scope || null, last_sync_at: a.last_sync_at || null,
  last_sync_count: a.last_sync_count ?? null, last_error: a.last_error || null, created_at: a.created_at, has_older: !!a.older_page_token,
});

accounts.get('/', async (req, res) => {
  const [list, counts] = await Promise.all([ConnectedAccount.find({ owner_id: req.user.id }).sort({ id: 1 }).lean(),
    Email.aggregate([{ $match: { owner_id: req.user.id } }, { $group: { _id: '$account_id', n: { $sum: 1 } } }])]);
  const count = new Map(counts.map((x) => [x._id, x.n]));
  const items = list.map((a) => ({ ...publicAccount(a), emails: count.get(a.id) || 0 }));
  const c = gmail.config();
  res.json({ items, gmail: { ready: c.ready, missing: c.missing, redirect: c.redirect } });
});

accounts.post('/google/start', (req, res) => {
  const a = gmail.startAuth();
  // state aur verifier sirf isi browser ki httpOnly cookie mein, isi user ke liye, 10 minute tak
  setCookie(res, req, OAUTH, encrypt(JSON.stringify({ s: a.state, v: a.verifier, u: req.user.id, t: Date.now() })), 600);
  res.json({ url: a.url });
});

accounts.get('/google/callback', async (req, res) => {
  const back = (q) => { setCookie(res, req, OAUTH, '', 0); res.redirect(`/#/accounts?${new URLSearchParams(q)}`); };
  let saved = null;
  try { saved = JSON.parse(decrypt(parseCookies(req)[OAUTH])); } catch (e) { /* neeche dekha jayega */ }
  if (!saved || saved.u !== req.user.id || Date.now() - saved.t > 600000 || typeof req.query.state !== 'string' || !safeEqual(saved.s, req.query.state)) {
    await audit(req, { owner_id: req.user.id, action: 'account.connect', category: 'account', result: 'denied', severity: 'medium', source: 'live', detail: 'OAuth state check failed' });
    return back({ error: 'The Google sign-in could not be verified. Start again from this page.' });
  }
  if (req.query.error || typeof req.query.code !== 'string') {
    await audit(req, { owner_id: req.user.id, action: 'account.connect', category: 'account', result: 'denied', source: 'live', detail: 'Permission not given' });
    return back({ error: 'Permission was not given, so nothing was connected.' });
  }
  try {
    const tokens = await gmail.exchangeCode(req.query.code, saved.v);
    const p = await gmail.profile(tokens);
    const address = String(p.emailAddress).toLowerCase();
    let a = await ConnectedAccount.findOne({ owner_id: req.user.id, provider: 'gmail', address });
    if (!a) a = new ConnectedAccount({ id: await nextId('accounts'), owner_id: req.user.id, provider: 'gmail', address });
    Object.assign(a, tokens, { status: 'connected', last_error: null });
    await a.save();
    await audit(req, { owner_id: req.user.id, action: 'account.connect', category: 'account', source: 'live', ref: `account/${a.id}`, detail: 'Gmail, read-only' });
    back({ connected: a.id });
  } catch (e) {
    if (!e.kind) throw e;
    await audit(req, { owner_id: req.user.id, action: 'account.connect', category: 'account', result: 'failed', source: 'live', detail: e.message });
    back({ error: e.message });
  }
});

accounts.post('/demo', async (req, res) => {
  let a = await ConnectedAccount.findOne({ owner_id: req.user.id, provider: 'demo' });
  if (!a) a = await ConnectedAccount.create({ id: await nextId('accounts'), owner_id: req.user.id, provider: 'demo', address: 'demo-mailbox@agentfence.test', scope: 'Synthetic messages, no real mail' });
  if (a.status === 'disconnected') { a.status = 'connected'; await a.save(); }
  const r = await inbox.sync(a, { req });
  res.status(201).json({ account: publicAccount(a), ...r });
});
accounts.post('/:id/sync', syncLimit, async (req, res) => {
  const a = await inbox.accountOf(req.user, int(req.params.id, 'id'));
  res.json(await inbox.sync(a, { mode: oneOf((req.body || {}).mode, 'mode', ['new', 'older'], 'new'), req }));
});
accounts.post('/:id/disconnect', async (req, res) => {
  const a = await inbox.accountOf(req.user, int(req.params.id, 'id'));
  const revoked = a.provider === 'gmail' ? await gmail.revoke(a) : true;
  Object.assign(a, { status: 'disconnected', refresh_token_enc: null, access_token_enc: null, access_expires_at: null, history_id: null, older_page_token: null, last_error: null });
  await a.save();
  await audit(req, { owner_id: req.user.id, action: 'account.disconnect', category: 'account', source: inbox.sourceOf(a), ref: `account/${a.id}`, detail: revoked ? 'Access removed' : 'Local tokens deleted; Google could not be reached to remove access' });
  res.json({ ok: true, revoked });
});
accounts.delete('/:id/data', async (req, res) => {
  const a = await inbox.accountOf(req.user, int(req.params.id, 'id'));
  const n = await inbox.removeAccountData(req.user, a);
  if (a.status === 'disconnected') await ConnectedAccount.deleteOne({ id: a.id, owner_id: req.user.id });
  else await ConnectedAccount.updateOne({ id: a.id }, { $set: { history_id: null, older_page_token: null, last_sync_count: null } });
  await audit(req, { owner_id: req.user.id, action: 'account.data_deleted', category: 'account', severity: 'low', source: inbox.sourceOf(a), ref: `account/${a.id}`, detail: `${n} emails and their scans deleted from AgentFence` });
  res.json({ deleted: n });
});

// ---------- inbox ----------
function emailFilter(req) {
  const q = req.query, f = { owner_id: req.user.id };
  if (q.source) f.source = oneOf(q.source, 'source', ['live', 'lab']);
  if (q.account) f.account_id = int(q.account, 'account');
  if (q.severity) f.severity = oneOf(q.severity, 'severity', SEVERITIES);
  if (q.language) f.language = str(q.language, 'language', { max: 20 });
  if (q.flagged === '1') f.flagged = true;
  if (q.rule) f.rule_codes = str(q.rule, 'rule', { max: 40 });
  if (q.domain) f.from_domain = str(q.domain, 'domain', { max: 200 }).toLowerCase();
  if (q.auth) { const [k, v] = str(q.auth, 'auth', { max: 30 }).split(':'); f[`auth.${oneOf(k, 'auth', ['spf', 'dkim', 'dmarc'])}`] = oneOf(v, 'auth', ['pass', 'fail', 'neutral', 'unavailable']); }
  if (q.links === '1') f.link_count = { $gt: 0 };
  if (q.attachments === '1') f.attachment_count = { $gt: 0 };
  if (q.from || q.to || q.days) { const r = dateRange(q); f.date = { $gte: r.from, $lt: r.to }; }
  const term = str(q.q, 'q', { max: 100 });
  if (term) f.$or = ['subject', 'from_name', 'from_address', 'snippet'].map((k) => ({ [k]: like(term) }));
  return f;
}
const row = (e) => ({ id: e.id, source: e.source, subject: e.subject, from_name: e.from_name, from_address: e.from_address, from_domain: e.from_domain, reply_to: e.reply_to, date: e.date, snippet: e.snippet, language: e.language,
  auth: e.auth, score: e.score, severity: e.severity, flagged: e.flagged, rule_codes: e.rule_codes, link_count: e.link_count, attachment_count: e.attachment_count, scanned_at: e.scanned_at, review: e.review && e.review.label ? e.review : null });

router.get('/', async (req, res) => {
  const f = emailFilter(req), { page, size, skip } = paging(req.query);
  const sort = oneOf(req.query.sort, 'sort', ['date', 'risk'], 'date') === 'risk' ? { score: -1, id: -1 } : { date: -1, id: -1 };
  const [total, items] = await Promise.all([Email.countDocuments(f), Email.find(f).sort(sort).skip(skip).limit(size).lean()]);
  res.json({ items: items.map(row), total, page, size });
});

const readContent = async (user, e) => {
  const b = await inbox.readBody(user, e);
  if (b.error) return { error: b.error };
  const text = b.msg.text || readHtml(b.msg.html || '').text;
  return { text: text.slice(0, 100000), empty: !text.trim(), had_html: !!b.msg.html };
};
router.get('/:id', async (req, res) => {
  const id = int(req.params.id, 'id'), owner_id = req.user.id;
  const [e, history, corrections] = await Promise.all([
    inbox.emailOf(req.user, id),
    ScanResult.find({ email_id: id, owner_id }, { _id: 0 }).sort({ id: -1 }).limit(20).lean(),
    AuditEvent.find({ owner_id, ref: `email/${id}`, action: 'scan.reviewed' }, { _id: 0 }).sort({ id: -1 }).limit(20).lean(),
  ]);
  const content = req.query.body === '0' ? null : await readContent(req.user, e);
  const scan = history.find((s) => s.id === e.scan_id) || history[0] || null;
  res.json({ email: row(e), scan, content, advice: ADVICE[e.severity], history: history.map((s) => ({ id: s.id, created_at: s.created_at, score: s.score, severity: s.severity, engine: s.engine, findings: s.findings.length })), corrections });
});
// Matan Gmail se aata hai (dheema ho sakta hai), isliye page isay alag se mangta hai
router.get('/:id/body', async (req, res) => res.json(await readContent(req.user, await inbox.emailOf(req.user, int(req.params.id, 'id')))));

router.post('/:id/scan', syncLimit, async (req, res) => {
  const e = await inbox.emailOf(req.user, int(req.params.id, 'id'));
  res.json({ scan_id: await inbox.rescan(req.user, e, req) });
});

// Insaan ki raaye: rules ka score waisa hi rehta hai, sirf label alag se save hota hai (history ke saath)
router.put('/:id/review', async (req, res) => {
  const e = await inbox.emailOf(req.user, int(req.params.id, 'id')), b = req.body || {};
  const label = oneOf(b.label, 'label', ['safe', 'suspicious', 'none']), note = str(b.note, 'note', { max: 300 });
  await Email.updateOne({ id: e.id, owner_id: req.user.id }, label === 'none' ? { $unset: { review: 1 } } : { $set: { review: { label, note, by: req.user.name, at: new Date() } } });
  await audit(req, { owner_id: req.user.id, action: 'scan.reviewed', category: 'scan', source: e.source, ref: `email/${e.id}`, detail: `${e.review && e.review.label ? e.review.label : 'not reviewed'} → ${label === 'none' ? 'not reviewed' : label}${note ? `: ${note}` : ''}` });
  res.json({ ok: true });
});

// ---------- links aur attachments (naye scan se) ----------
async function scanItems(req, kind) {
  const f = emailFilter(req);
  f[kind === 'links' ? 'link_count' : 'attachment_count'] = { $gt: 0 };
  const term = f.$or ? str(req.query.q, 'q', { max: 100 }) : '';
  delete f.$or;
  const emails = await Email.find(f).sort({ date: -1 }).limit(500).lean();
  const byScan = new Map(emails.map((e) => [e.scan_id, e]));
  const list = await ScanResult.find({ owner_id: req.user.id, id: { $in: [...byScan.keys()] } }).lean();
  let items = list.flatMap((s) => s[kind].map((x) => { const e = byScan.get(s.id); return { ...x, _id: undefined, email_id: e.id, subject: e.subject, from_address: e.from_address, date: e.date, source: e.source }; }));
  if (term) { const re = like(term); items = items.filter((x) => re.test(x.domain || '') || re.test(x.url || '') || re.test(x.filename || '') || re.test(x.text || '') || re.test(x.subject || '')); }
  if (req.query.only === 'flagged') items = items.filter((x) => x.flags.length);
  items.sort((a, b) => b.flags.length - a.flags.length || b.date - a.date);
  const { page, size, skip } = paging(req.query);
  return { items: items.slice(skip, skip + size), total: items.length, page, size };
}
scans.get('/links', async (req, res) => res.json(await scanItems(req, 'links')));
scans.get('/attachments', async (req, res) => res.json(await scanItems(req, 'attachments')));
scans.get('/rules', (req, res) => res.json({ engine: ENGINE, rules: RULE_LIST, levels: LEVELS.map(([name, from]) => ({ name, from })) }));

module.exports = { accounts, inbox: router, scans, emailFilter };
