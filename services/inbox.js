// Inbox: Gmail ya demo mailbox se emails lana, jaanchna aur sirf zaroori maloomat save karna.
// Poora matan (body) database mein save nahi hota: zaroorat par Gmail se dobara laya jata hai.
const { ConnectedAccount, Email, ScanResult, nextIds } = require('../models');
const { analyze, RULES } = require('./analyzer');
const { audit, notify, getSettings } = require('./events');
const { HttpError, notFound } = require('../lib/http');
const gmail = require('./gmail');
const demoMails = require('../db/demo-mailbox.json');

const DEMO_SERVER = 'mx.demo.test';
const sourceOf = (account) => (account.provider === 'demo' ? 'lab' : 'live');
const running = new Set();          // ek account ka ek waqt mein ek hi sync

const demoById = new Map(demoMails.map((m) => [m.id, m]));

async function fetchMessage(account, providerId) {
  if (account.provider === 'demo') {
    const m = demoById.get(providerId);
    if (!m) throw new gmail.GmailError('not_found', 'This demo message no longer exists.');
    return { headers: Object.entries(m.headers).map(([name, value]) => ({ name, value })), text: m.text, html: m.html, attachments: m.attachments };
  }
  return gmail.toMessage(await gmail.getMessage(account, providerId));
}
const analyzeFor = (account, msg) => analyze(msg, { trustedServer: account.provider === 'demo' ? DEMO_SERVER : 'mx.google.com' });

const summary = (r, scanId) => ({
  scan_state: 'scanned', scan_id: scanId, score: r.score, severity: r.severity, flagged: r.flagged,
  rule_codes: r.findings.map((f) => f.code), scanned_at: new Date(), auth: r.auth,
  link_count: r.links.length, attachment_count: r.attachments.length, url_domains: [...new Set(r.links.map((l) => l.domain))].slice(0, 30),
});
const scanDoc = (id, email, r) => ({
  id, owner_id: email.owner_id, email_id: email.id, source: email.source, engine: r.engine, score: r.score, severity: r.severity,
  findings: r.findings, auth: r.auth, links: r.links, attachments: r.attachments, body_available: r.body_available,
});

function validDate(header, fallback) {
  const d = new Date(header);
  return isNaN(d) || d > new Date(Date.now() + 86400000) ? fallback : d;
}

// Naye messages lao, jaancho, save karo. Pehle se maujood message dobara nahi banta (unique: account + message id)
async function ingest(account, ids) {
  const have = new Set((await Email.find({ account_id: account.id, provider_message_id: { $in: ids } }, { provider_message_id: 1 }).lean()).map((e) => e.provider_message_id));
  const todo = ids.filter((id) => !have.has(id));
  const got = [];
  let failed = 0, i = 0, stop = null;
  await Promise.all(Array.from({ length: Math.min(10, todo.length) }, async () => {
    while (i < todo.length && !stop) {
      const pid = todo[i++];
      try {
        const msg = await fetchMessage(account, pid);
        got.push({ pid, r: analyzeFor(account, msg) });
      } catch (e) {
        if (e.kind === 'not_found') continue;
        if (e.kind) stop = e; else { failed++; console.error('Message could not be read:', e.message); }
      }
    }
  }));
  const saved = [];
  if (got.length) {
    const [firstEmail, firstScan] = await Promise.all([nextIds('emails', got.length), nextIds('scan_results', got.length)]);
    const source = sourceOf(account);
    const emails = got.map(({ pid, r }, k) => ({
      id: firstEmail + k, owner_id: account.owner_id, account_id: account.id, source, provider_message_id: pid,
      subject: r.subject, from_name: r.from.name, from_address: r.from.address, from_domain: r.from.domain, reply_to: r.reply_to,
      date: account.provider === 'demo' ? new Date(Date.now() - (demoById.get(pid).hours_ago || 1) * 3600000) : validDate(r.date, new Date()),
      snippet: r.body.replace(/\s+/g, ' ').slice(0, 120), language: r.language, ...summary(r, firstScan + k),
    }));
    for (let k = 0; k < emails.length; k += 50) {
      const part = emails.slice(k, k + 50);
      let ok = part;
      try { await Email.insertMany(part, { ordered: false }); } catch (e) {
        if (e.code !== 11000 && !(e.writeErrors || []).length) throw e;
        const real = new Set((await Email.find({ id: { $in: part.map((x) => x.id) } }, { id: 1 }).lean()).map((x) => x.id));
        ok = part.filter((x) => real.has(x.id));
      }
      saved.push(...ok);
    }
    const savedIds = new Set(saved.map((e) => e.id));
    const scans = got.map(({ r }, k) => scanDoc(firstScan + k, emails[k], r)).filter((s) => savedIds.has(s.email_id));
    if (scans.length) await ScanResult.insertMany(scans);
  }
  return { saved, failed, stop };
}

async function accountOf(user, id) {
  const a = await ConnectedAccount.findOne({ id, owner_id: user.id });
  if (!a) throw notFound('Account');
  return a;
}

// mode: "new" (sirf naye) ya "older" (purane, agla safha)
async function sync(account, { mode = 'new', req = null } = {}) {
  if (running.has(account.id)) throw new HttpError(409, 'This mailbox is already syncing. Please wait.', 'busy');
  if (account.status === 'disconnected') throw new HttpError(409, 'This account is disconnected. Connect it again.', 'disconnected');
  running.add(account.id);
  const source = sourceOf(account);
  try {
    const settings = await getSettings(account.owner_id);
    let ids = [], done = {};
    if (account.provider === 'demo') ids = mode === 'older' ? [] : demoMails.map((m) => m.id);
    else if (mode === 'older') {
      if (!account.older_page_token) return { added: 0, more: false };
      const r = await gmail.listMessages(account, settings.sync_limit, account.older_page_token);
      ids = (r.messages || []).map((m) => m.id);
      done.older_page_token = r.nextPageToken || null;
    } else {
      const inc = account.history_id ? await gmail.newMessageIds(account, account.history_id) : null;
      if (inc) { ids = inc.ids.slice(-200); done.history_id = inc.historyId; } else {
        const p = await gmail.profile(account);           // pehle history id, taake beech mein aane wali mail na chhoote
        const r = await gmail.listMessages(account, settings.sync_limit);
        ids = (r.messages || []).map((m) => m.id);
        done = { history_id: String(p.historyId), older_page_token: r.nextPageToken || null };
      }
    }
    if (process.env.VERCEL && account.provider === 'gmail') await cleanOld(account, settings);   // wahan har minute wala timer nahi chalta
    const { saved, failed, stop } = await ingest(account, ids);
    if (stop) throw stop;                                  // history_id aage nahi barhta: agla sync wahin se shuru hoga
    Object.assign(account, done, { status: 'connected', last_sync_at: new Date(), last_sync_count: saved.length, last_error: null });
    await account.save();

    const risky = saved.filter((e) => ['high', 'critical'].includes(e.severity));
    await audit(req, { owner_id: account.owner_id, action: 'inbox.sync', category: 'account', source, ref: `account/${account.id}`, detail: `${saved.length} new emails scanned${failed ? `, ${failed} could not be read` : ''}` });
    for (const e of risky.slice(0, 20)) await audit(req, { owner_id: account.owner_id, action: 'scan.high_risk', category: 'threat', severity: e.severity, source, ref: `email/${e.id}`, detail: `Risk score ${e.score}: ${e.rule_codes.slice(0, 3).map((c) => RULES[c][1]).join('; ')}${e.rule_codes.length > 3 ? `; and ${e.rule_codes.length - 3} more` : ''}` });
    if (saved.length) await notify(account.owner_id, 'scan', 'Scan finished', `${saved.length} emails checked in ${account.address}.`, `#/inbox?source=${source}`);
    if (risky.length) await notify(account.owner_id, 'risk', `${risky.length} high-risk email${risky.length > 1 ? 's' : ''} found`, 'Open Threats to see why they were flagged.', `#/threats?source=${source}`);
    return { added: saved.length, checked: ids.length, failed, high_risk: risky.length, more: !!account.older_page_token };
  } catch (e) {
    if (!e.kind) throw e;
    account.status = e.kind === 'reconnect' ? 'reconnect_required' : 'error';
    account.last_error = e.message;
    await account.save();
    await audit(req, { owner_id: account.owner_id, action: 'inbox.sync', category: 'account', result: 'failed', severity: 'low', source, ref: `account/${account.id}`, detail: e.message });
    await notify(account.owner_id, 'sync_error', 'Sync problem', e.message, '#/accounts');
    throw new HttpError(e.kind === 'quota' ? 429 : 502, e.message, 'gmail_' + e.kind);
  } finally { running.delete(account.id); }
}

async function emailOf(user, id) {
  const e = await Email.findOne({ id, owner_id: user.id }).lean();
  if (!e) throw notFound('Email');
  return e;
}
// Email ka matan abhi laya jata hai (save nahi hota). Na mile to wajah batata hai.
async function readBody(user, email) {
  const account = await ConnectedAccount.findOne({ id: email.account_id, owner_id: user.id });
  if (!account) return { error: 'The account of this email is no longer here.' };
  try { return { account, msg: await fetchMessage(account, email.provider_message_id) }; } catch (e) {
    if (!e.kind) throw e;
    return { account, error: e.message };
  }
}

async function rescan(user, email, req) {
  const b = await readBody(user, email);
  if (b.error) throw new HttpError(502, b.error, 'content_unavailable');
  const r = analyzeFor(b.account, b.msg);
  const id = await nextIds('scan_results', 1);
  await ScanResult.create(scanDoc(id, email, r));
  await Email.updateOne({ id: email.id, owner_id: user.id }, { $set: summary(r, id) });
  await audit(req, { owner_id: user.id, action: 'scan.manual', category: 'scan', source: email.source, ref: `email/${email.id}`, detail: `Risk score ${r.score ?? 'unknown'} (${r.severity})` });
  return id;
}

async function removeAccountData(user, account) {
  const f = { owner_id: user.id };
  const ids = (await Email.find({ ...f, account_id: account.id }, { id: 1 }).lean()).map((e) => e.id);
  await ScanResult.deleteMany({ ...f, email_id: { $in: ids } });
  await Email.deleteMany({ ...f, account_id: account.id });
  return ids.length;
}

// Har minute: kis account ka sync ya purana data saaf karna baqi hai. Sirf server chalne ke dauran.
async function cleanOld(a, s) {
  if (!s.retention_days) return;
  const old = await Email.find({ account_id: a.id, synced_at: { $lt: new Date(Date.now() - s.retention_days * 86400000) } }, { id: 1 }).limit(500).lean();
  if (!old.length) return;
  const ids = old.map((e) => e.id);
  await ScanResult.deleteMany({ email_id: { $in: ids } });
  await Email.deleteMany({ id: { $in: ids } });
  await audit(null, { owner_id: a.owner_id, action: 'retention.cleanup', category: 'account', source: sourceOf(a), detail: `${ids.length} old email records deleted` });
}

const lastTry = new Map();
async function tick() {
  const accounts = await ConnectedAccount.find({ status: { $in: ['connected', 'error'] } });
  for (const a of accounts) {
    const s = await getSettings(a.owner_id);
    await cleanOld(a, s);
    if (a.provider === 'gmail' && s.sync_minutes && (!a.last_sync_at || Date.now() - a.last_sync_at >= s.sync_minutes * 60000)
        && Date.now() - (lastTry.get(a.id) || 0) >= s.sync_minutes * 60000 && !running.has(a.id)) {
      lastTry.set(a.id, Date.now());             // masla ho to har minute nahi, agli bari par dobara koshish
      try { await sync(a); } catch (e) { /* notification aur audit ban chuke hain */ }
    }
  }
}

module.exports = { sourceOf, sync, accountOf, emailOf, readBody, analyzeFor, rescan, removeAccountData, tick };
