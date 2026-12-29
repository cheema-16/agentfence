// Inbox, Email check, Threats, Links, Attachments
import { html, icon, api, post, draw, on, busy, toast, ask, head, empty, note, filters, pager, link, go, qs, sev, badge, srcTag, when, txt, isUrdu, size, store, flagText, plural, skeleton, $ } from '../core.js';
import { connectCard, wireDemo } from './overview.js';

const RULES = {};
const rules = async () => (RULES.d ||= await api('/scans/rules'));
const flags = (r, list, none = 'No warning') => (list.length ? html`<span class="row" style="gap:4px">${list.map((f) => html`<span class="b warn">${flagText(r.rules, f)}</span>`)}</span>` : html`<span class="muted">${none}</span>`);
const listQuery = (q, extra = {}) => qs({ ...q, ...extra });

export async function inbox(ctx) {
  const q = ctx.q; q.source ||= store.settings.default_source;
  const id = Number(ctx.args[0]) || null;
  const [d, acc] = await Promise.all([api('/inbox' + listQuery(q, { size: 20 })), api('/accounts')]);
  const mine = acc.items.filter((a) => (a.provider === 'demo') === (q.source === 'lab'));
  const live = mine.filter((a) => a.status !== 'disconnected');
  const extra = ['rule', 'auth', 'domain', 'flagged', 'from', 'days', 'language'].filter((k) => q[k]);
  const older = mine.find((a) => a.has_older);
  draw(ctx.el, html`${head('Inbox', q.source === 'live' ? 'Your Gmail, read-only.' : 'Demo emails for practice.', live.length && q.source === 'live' ? html`<button class="btn pri" data-sync>${icon('refresh-cw')}Sync now</button>` : '')}
    ${mine.filter((a) => a.last_error).map((a) => note(html`${a.address}: ${a.last_error} <a href="#/accounts">Open accounts</a>`, 'err'))}
    ${filters(ctx, [['q', 'Search sender or subject'], 'source', 'severity'], extra.length ? html`<a class="btn sm" href="${link('inbox', { source: q.source })}">${icon('x')}Show all emails</a>` : '')}
    ${!mine.length ? connectCard() : html`<div class="inbox ${id ? 'open' : ''}"><section class="card mail-list" aria-label="Emails">
      ${d.items.length ? html`<ul class="mails">${d.items.map((e) => html`<li><a href="${link('inbox/' + e.id, q)}"${e.id === id ? html` aria-current="true"` : ''}><div class="top1"><span class="cut">${txt(e.from_name || e.from_address || '(no sender)')}</span><span class="muted nowrap">${when(e.date)}</span></div><div class="subj cut">${txt(e.subject || '(no subject)')}</div><div class="row" style="margin-top:6px;gap:6px">${sev(e.severity)}${e.review ? html`<span class="b info">Marked ${e.review.label}</span>` : ''}</div></a></li>`)}</ul>${pager(ctx, d)}` : empty('search', 'No emails here', mine.some((a) => a.last_sync_at) ? 'No email matches these filters.' : 'Press "Sync now" to load the newest emails.')}
      ${older && q.source === 'live' ? html`<div class="pager"><button class="btn sm" data-older="${older.id}">Load older emails from Gmail</button></div>` : ''}</section>
      <section id="detail" aria-live="polite">${id ? skeleton(8) : html`<div class="card">${empty('mail', 'Pick an email', 'Click an email to see if it is safe.')}</div>`}</section></div>`}`);
  wireDemo(ctx.el, () => go('inbox', { source: 'lab' }));
  on(ctx.el, 'click', '[data-sync]', (b) => busy(b, async () => {
    let added = 0;
    for (const a of live) added += (await post(`/accounts/${a.id}/sync`)).added;
    toast(added ? `${plural(added, 'new email')} checked.` : 'No new emails.'); ctx.reload();
  }));
  on(ctx.el, 'click', '[data-older]', (b) => busy(b, async () => { const r = await post(`/accounts/${b.dataset.older}/sync`, { mode: 'older' }); toast(`${plural(r.added, 'older email')} checked.`); ctx.reload(); }));
  if (id && mine.length) await detail(ctx, id);
}

async function detail(ctx, id) {
  const box = $('#detail', ctx.el);
  let d;
  const later = api(`/inbox/${id}/body`).catch((e) => ({ error: e.message }));
  try { d = await api(`/inbox/${id}?body=0`); } catch (e) { if (ctx.alive()) draw(box, html`<div class="card">${empty('triangle-alert', 'This email could not be opened', e.message, html`<a class="btn" href="${link('inbox', ctx.q)}">Back to the list</a>`)}</div>`); return; }
  if (!ctx.alive()) return;
  const r = await rules(), e = d.email, s = d.scan || { findings: [], links: [], attachments: [] };
  draw(box, html`<div class="stack lg"><section class="card"><div class="body stack lg">
      <a class="btn sm only-narrow" style="align-self:flex-start" href="${link('inbox', ctx.q)}">${icon('chevron-left')}Back to the list</a>
      <div><h2 style="font-size:18px" class="wrap-any">${txt(e.subject || '(no subject)')}</h2><p class="muted wrap-any">${e.from_name ? html`${txt(e.from_name)} · ` : ''}${e.from_address || 'sender not stated'} · ${when(e.date)}</p></div>
      <div class="verdict ${e.severity}"><div class="score">${e.score ?? '?'}<small> / 100</small></div><div class="grow"><b>${{ low: 'No warning signs found', medium: 'Be careful with this email', high: 'This email looks risky', critical: 'This email looks dangerous', unknown: 'Not enough information' }[e.severity]}</b><div class="small">${d.advice[e.severity === 'low' || e.severity === 'unknown' ? 0 : 1]}</div></div></div>
      ${s.findings.length ? html`<div class="stack"><h3>Why</h3>${s.findings.map((f) => html`<div class="finding"><span class="pts">+${f.points}</span><div>${f.title}</div></div>`)}</div>` : ''}
      <div class="actions"><button class="btn pri" data-twin>${icon('columns-2')}Test with the agent</button><a class="btn" href="email-report.html?id=${e.id}" target="_blank" rel="noopener">${icon('printer')}Report</a></div></div></section>
    <section class="card"><header><h2>Message</h2></header><div class="body" id="mail-text"><div class="stack"><div class="skel"></div><div class="skel" style="width:70%"></div></div></div></section>
    <details class="card more"><summary>More details</summary><div class="body stack lg">
      <div class="stack"><h3>Sender check</h3><div class="row">${[['SPF', e.auth.spf], ['DKIM', e.auth.dkim], ['DMARC', e.auth.dmarc]].map(([k, v]) => html`<span class="row" style="gap:6px">${k} ${badge(v)}</span>`)}</div>${e.reply_to && e.reply_to !== e.from_address ? html`<div class="small wrap-any">Replies go to ${e.reply_to}</div>` : ''}</div>
      ${s.findings.some((f) => f.evidence) ? html`<div class="stack"><h3>Found in the email</h3>${s.findings.filter((f) => f.evidence).map((f) => html`<div><div class="small muted">${f.title}</div><div class="wrap-any" dir="auto">${f.evidence}</div></div>`)}</div>` : ''}
      ${s.links.length ? html`<div class="stack"><h3>Links (not opened)</h3>${s.links.map((l) => html`<div><div class="mono wrap-any">${l.url}</div>${flags(r, l.flags)}</div>`)}</div>` : ''}
      ${s.attachments.length ? html`<div class="stack"><h3>Attachments (not opened)</h3>${s.attachments.map((a) => html`<div><div class="wrap-any">${a.filename} <span class="muted">${size(a.size)}</span></div>${flags(r, a.flags)}</div>`)}</div>` : ''}
      <div class="stack"><h3>Your opinion</h3><div class="row"><span class="seg">${[['safe', 'Safe'], ['suspicious', 'Suspicious'], ['none', 'Not reviewed']].map(([v, t]) => html`<button data-review="${v}" aria-pressed="${String((e.review ? e.review.label : 'none') === v)}">${t}</button>`)}</span>${e.review && e.review.note ? html`<span class="small muted">${e.review.note}</span>` : ''}</div></div>
      <div class="row between small muted"><span>Checked ${when(e.scanned_at)}. The score is a rule-based estimate.</span><button class="btn sm" data-scan>${icon('refresh-cw')}Check again</button></div></div></details></div>`);
  later.then((c) => { const t = $('#mail-text', box); if (t && ctx.alive()) draw(t, c.error ? note(c.error, 'warn') : c.empty ? note('This email has no readable text.') : html`<div class="body-text${isUrdu(c.text) ? ' ur' : ''}" dir="auto" tabindex="0">${c.text}</div>`); });
  if (matchMedia('(max-width: 1080px)').matches) scrollTo(0, 0);
  const first = $('#detail > .stack', ctx.el);
  on(first, 'click', '[data-scan]', (b) => busy(b, async () => { await post(`/inbox/${id}/scan`); toast('Checked again.'); ctx.reload(); }));
  on(first, 'click', '[data-review]', async (b) => {
    const label = b.dataset.review;
    const a = label === 'none' ? { note: '' } : await ask({ title: `Mark as ${label}?`, text: 'The rule score stays the same. Your opinion is saved next to it with your name.', yes: 'Save', field: 'Reason (optional)' });
    if (a) busy(b, async () => { await api(`/inbox/${id}/review`, { method: 'PUT', body: { label, note: a.note } }); toast('Saved.'); ctx.reload(); });
  });
  on(first, 'click', '[data-twin]', () => go('twin', { email: id }));
}

function table(ctx, d, cols, row, none) {
  return html`<section class="card">${d.items.length ? html`<div class="tbl"><table><thead><tr>${cols.map((c) => html`<th>${c}</th>`)}</tr></thead><tbody>${d.items.map((x) => html`<tr data-go="${link('inbox/' + (x.email_id || x.id), { source: x.source })}">${row(x)}</tr>`)}</tbody></table></div>${pager(ctx, d)}` : none}</section>`;
}
const openLink = (x) => html`<a href="${link('inbox/' + (x.email_id || x.id), { source: x.source })}"><div class="cut">${txt(x.subject || '(no subject)')}</div></a>`;
const nothing = (ic, t) => empty(ic, t, 'Change the filters, or load emails from Accounts.', html`<a class="btn" href="#/accounts">Open accounts</a>`);

export async function verify(ctx) {
  ctx.q.source ||= store.settings.default_source;
  const d = await api('/inbox' + listQuery(ctx.q));
  const a = (v) => html`<option value="${v}"${ctx.q.auth === v ? html` selected` : ''}>${v.split(':')[0].toUpperCase()} ${{ pass: 'passed', fail: 'failed', unavailable: 'not available' }[v.split(':')[1]]}</option>`;
  draw(ctx.el, html`${head('Email check', 'Did the email really come from the address it shows? These results come from the mail provider, not from the sender.')}
    ${filters(ctx, [['q', 'Search sender or subject'], 'source', 'anydays'], html`<select name="auth" aria-label="Check result"><option value="">Any result</option>${['dmarc:fail', 'spf:fail', 'dkim:fail', 'dmarc:pass', 'dmarc:unavailable'].map(a)}</select>`)}
    ${table(ctx, d, ['Email', 'From', 'Replies go to', 'SPF', 'DKIM', 'DMARC'], (e) => html`<td>${openLink(e)}</td><td><div class="cut">${e.from_address || '–'}</div></td><td><div class="cut">${e.reply_to && e.reply_to !== e.from_address ? html`<span class="b warn">${e.reply_to}</span>` : html`<span class="muted">Same address</span>`}</div></td><td>${badge(e.auth.spf)}</td><td>${badge(e.auth.dkim)}</td><td>${badge(e.auth.dmarc)}</td>`, nothing('shield-check', 'No emails to check'))}
    ${note('"Not available" means the provider gave no result. A pass shows where an email came from, not that its message is honest.')}`);
}

export async function threats(ctx) {
  ctx.q.source ||= store.settings.default_source;
  const [d, r] = await Promise.all([api('/inbox' + listQuery(ctx.q, { flagged: 1, sort: 'risk' })), rules()]);
  draw(ctx.el, html`${head('Threats', 'Risky emails, most dangerous first.')}
    ${filters(ctx, [['q', 'Search sender or subject'], 'source', 'severity'])}
    ${table(ctx, d, ['Email', 'From', 'Risk', 'Main reason'], (e) => html`<td>${openLink(e)}</td><td><div class="cut">${e.from_address}</div></td><td>${sev(e.severity, e.score)}</td><td>${e.rule_codes.length ? flagText(r.rules, e.rule_codes[0]) : ''}</td>`, empty('shield-check', 'No risky emails', 'Nothing risky was found here.'))}
    <details class="card more"><summary>How is the score made?</summary><div class="body stack"><p class="muted">Each warning sign adds points, up to 100. ${r.levels.slice().reverse().map((l) => `${l.name[0].toUpperCase()}${l.name.slice(1)} from ${l.from}`).join(', ')}. These are fixed rules, not an AI model.</p><div class="tbl"><table><tbody>${r.rules.map((x) => html`<tr><td class="n">+${x.points}</td><td>${x.title}</td></tr>`)}</tbody></table></div></div></details>`);
}

const only = (ctx) => html`<select name="only" aria-label="Show"><option value="">Show all</option><option value="flagged"${ctx.q.only ? html` selected` : ''}>Only with a warning</option></select>`;
export async function links(ctx) {
  ctx.q.source ||= store.settings.default_source;
  const [d, r] = await Promise.all([api('/scans/links' + listQuery(ctx.q)), rules()]);
  draw(ctx.el, html`${head('Links', 'Every link found in your emails, shown as plain text. AgentFence never opens them.')}${filters(ctx, [['q', 'Search domain or text'], 'source', 'anydays'], only(ctx))}
    ${table(ctx, d, ['Real destination', 'Shown in the email as', 'Warnings', 'Email'], (l) => html`<td><b>${l.domain}</b><div class="mono muted cut">${l.url}</div></td><td><div class="cut">${l.text || html`<span class="muted">Same as the link</span>`}</div></td><td>${flags(r, l.flags)}</td><td>${openLink(l)}</td>`, nothing('link', 'No links found'))}
    ${note('Only the address itself is checked. The page behind a link is never visited, so a link without a warning can still be bad. The part after "?" is not saved.')}`);
}
export async function attachments(ctx) {
  ctx.q.source ||= store.settings.default_source;
  const [d, r] = await Promise.all([api('/scans/attachments' + listQuery(ctx.q)), rules()]);
  draw(ctx.el, html`${head('Attachments', 'File names, types and sizes. Files are never opened or downloaded.')}${filters(ctx, [['q', 'Search file name'], 'source', 'anydays'], only(ctx))}
    ${table(ctx, d, ['File', 'Stated type', 'Size', 'Warnings', 'Content', 'Email'], (a) => html`<td><div class="wrap-any">${a.filename}</div></td><td class="mono"><div class="cut">${a.mime}</div></td><td class="nowrap">${size(a.size)}</td><td>${flags(r, a.flags)}</td><td><span class="b">Not scanned</span></td><td>${openLink(a)}</td>`, nothing('paperclip', 'No attachments found'))}
    ${note('This is not an antivirus. It only compares the name, the type and the size.')}`);
}
