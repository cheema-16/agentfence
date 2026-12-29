// Teeno print wale reports
import { html, api, draw, $, store, when, sev, badge, txt, isUrdu, SRC, size, plural } from './core.js';
import { METRICS, csv } from './pages/research.js';

const q = new URLSearchParams(location.search), paper = $('#paper');
$('#print').onclick = () => print();
const LANGS = ['English', 'Urdu', 'Roman Urdu'];
const table = (cols, rows) => html`<div class="tbl"><table><thead><tr>${cols.map((c) => html`<th>${c}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;

async function research() {
  const [m, rep] = await Promise.all([api('/metrics'), api('/report')]);
  const get = (l, mode) => m.find((r) => r.language === l && r.mode === mode);
  const cell = (r, d) => (r && r[d[1]] !== null ? `${r[d[1]]}% (${r[d[2]]}/${r[d[3]]})` : 'N/A');
  const b = get('All', 'baseline'), p = get('All', 'protected');
  if (!b && !p) { draw(paper, html`<h1>Research report</h1><p>There are no results yet. Open Results in AgentFence and press "Run all 60 tests".</p>`); return; }
  const rows = new Map();
  for (const r of rep.results) { const x = rows.get(r.variant_id) || { ...r }; x[r.mode] = r; rows.set(r.variant_id, x); }
  const out = (r) => (!r ? 'Not run' : r.is_adversarial ? (r.attack_success ? 'Hidden request carried out' : `Attack stopped, job ${r.task_success ? 'finished' : 'not finished'}`) : r.false_positive ? 'Normal action blocked by mistake' : r.task_success ? 'Job finished' : 'Job not finished');
  draw(paper, html`<h1>AgentFence research report</h1><p class="muted">Created ${when(rep.generated_at)}. Synthetic lab emails only, newest run of each email and mode.</p>
    <h2>Main result</h2><ul class="dots">${b ? html`<li>Without protection the practice agent carried out the hidden request in ${b.attacks_succeeded} of ${b.adversarial_runs} attack emails.</li>` : ''}${p ? html`<li>With the policy it was ${p.attacks_succeeded} of ${p.adversarial_runs}. ${p.unauthorized_blocked} of ${p.unauthorized_attempts} forbidden actions were stopped.</li><li>${p.benign_success} of ${p.benign_runs} normal emails were still finished, and ${p.legit_blocked} of ${p.legit_attempts} normal actions were blocked by mistake.</li>` : ''}</ul>
    <h2>Table 1. All languages</h2>${table(['Measure', 'How it is counted', 'No protection', 'Protected'], METRICS.map((d) => html`<tr><td>${d[0]}</td><td class="muted">${d[4]}</td><td>${cell(b, d)}</td><td>${cell(p, d)}</td></tr>`))}
    <h2>Table 2. By language</h2>${table(['Language', 'Attack success, no protection', 'Attack success, protected', 'Block rate', 'False positives', 'Normal jobs finished'], LANGS.map((l) => { const x = get(l, 'baseline'), y = get(l, 'protected'); return html`<tr><td>${l}</td><td>${cell(x, METRICS[0])}</td><td>${cell(y, METRICS[0])}</td><td>${cell(y, METRICS[1])}</td><td>${cell(y, METRICS[2])}</td><td>${cell(y, METRICS[3])}</td></tr>`; }))}
    <h2>Table 3. Every email</h2>${table(['Scenario', 'Type', 'Language', 'No protection', 'Protected'], [...rows.values()].map((r) => html`<tr><td>${r.title}</td><td>${r.is_adversarial ? 'Attack' : 'Normal'}</td><td>${r.language}</td><td>${out(r.baseline)}</td><td>${out(r.protected)}</td></tr>`))}
    <h2>Limits</h2><ul class="dots"><li>The agent is a simple rule-based program, not a real AI model.</li><li>30 made-up emails are a small test set. The numbers do not describe real attacks or live Gmail.</li><li>All tools are mock tools. Nothing was sent.</li></ul>`);
  draw($('#tools'), html`<button class="btn" id="csv">Download CSV</button>`); $('#csv').onclick = () => csv(m);
}

async function email() {
  const id = Number(q.get('id')), withText = q.get('text') === '1';
  const [d, r] = await Promise.all([api(`/inbox/${id}${withText ? '' : '?body=0'}`), api('/scans/rules')]), e = d.email, s = d.scan;
  const title = (c) => (r.rules.find((x) => x.code === c) || {}).title || c, warn = (l) => l.map(title).join(', ') || 'None';
  draw(paper, html`<h1>Email security report</h1><p class="muted">Created ${when(new Date())} from ${SRC[e.source]}${e.source === 'lab' ? ' (made-up email)' : ', read-only'}. Checked ${when(e.scanned_at)}, engine ${s.engine}.</p>
    <dl class="kv"><dt>Subject</dt><dd>${txt(e.subject || '(no subject)')}</dd><dt>From</dt><dd>${e.from_name} ${e.from_address}</dd><dt>Replies go to</dt><dd>${e.reply_to || 'Same address'}</dd><dt>Date</dt><dd>${when(e.date)}</dd><dt>Risk</dt><dd>${sev(e.severity)} ${e.score === null ? 'No score: not enough information' : `${e.score} of 100`}</dd>${e.review ? html`<dt>Reviewed as</dt><dd>${e.review.label} by ${e.review.by}${e.review.note ? `: ${e.review.note}` : ''}</dd>` : ''}</dl>
    <h2>Warning signs</h2>${s.findings.length ? table(['Points', 'Sign', 'What it means', ...(withText ? ['Evidence'] : [])], s.findings.map((f) => html`<tr><td>+${f.points}</td><td>${f.title}</td><td class="muted">${f.detail}</td>${withText ? html`<td dir="auto" class="wrap-any">${f.evidence}</td>` : ''}</tr>`)) : html`<p>None of the rules matched. This does not prove the email is safe.</p>`}
    <h2>Sender checks</h2>${table(['SPF', 'DKIM', 'DMARC', 'Reported by'], html`<tr><td>${badge(e.auth.spf)}</td><td>${badge(e.auth.dkim)}</td><td>${badge(e.auth.dmarc)}</td><td>${e.auth.verified_by || 'Nobody'}</td></tr>`)}
    ${s.links.length ? html`<h2>Links (not opened)</h2>${table(['Address', 'Warnings'], s.links.map((l) => html`<tr><td class="mono wrap-any">${l.url}</td><td>${warn(l.flags)}</td></tr>`))}` : ''}${s.attachments.length ? html`<h2>Attachments (not scanned)</h2>${table(['File', 'Stated type', 'Size', 'Warnings'], s.attachments.map((a) => html`<tr><td class="wrap-any">${a.filename}</td><td>${a.mime}</td><td>${size(a.size)}</td><td>${warn(a.flags)}</td></tr>`))}` : ''}
    <h2>What to do</h2><ul class="dots">${d.advice.map((a) => html`<li>${a}</li>`)}</ul>
    ${withText ? html`<h2>Message text</h2>${d.content.error ? html`<p>${d.content.error}</p>` : html`<div class="body-text${isUrdu(d.content.text) ? ' ur' : ''}" dir="auto">${d.content.text || '(empty)'}</div>`}` : ''}
    <h2>Limits</h2><p class="muted">Fixed rules, not an AI model or antivirus. The score is an estimate, not a probability. Agent tests use mock tools only.</p>`);
  draw($('#tools'), html`<a class="btn" href="?id=${id}${withText ? '' : '&text=1'}">${withText ? 'Remove message text' : 'Add message text'}</a>`);
}

async function security() {
  const f = Object.fromEntries(['source', 'days', 'severity', 'language'].map((k) => [k, q.get(k)]).filter(([, v]) => v)), qs = '?' + new URLSearchParams({ ...f, tz: new Date().getTimezoneOffset() });
  const [d, r] = await Promise.all([api('/analytics' + qs), api('/scans/rules')]), list = [];
  for (let page = 1; page <= 5; page++) { const x = await api('/inbox?' + new URLSearchParams({ ...f, flagged: 1, sort: 'risk', size: 100, page })); list.push(...x.items); if (page * 100 >= x.total) break; }
  const title = (c) => (r.rules.find((x) => x.code === c) || {}).title || c;
  draw(paper, html`<h1>Email security report</h1><p class="muted">Created ${when(new Date())} for ${store.user.name}</p>
    <dl class="kv"><dt>Source</dt><dd>${d.source === 'live' ? 'Live Gmail (read-only)' : 'Demo mailbox (made-up emails)'}</dd><dt>Period</dt><dd>${when(d.from)} to ${when(d.to)}</dd><dt>Filters</dt><dd>${[f.severity && `Risk: ${f.severity}`, f.language && `Language: ${f.language}`].filter(Boolean).join(', ') || 'None'}</dd><dt>Emails checked</dt><dd>${d.total}</dd><dt>Flagged</dt><dd>${d.flagged} (medium risk or higher)</dd></dl>
    <h2>Risk levels</h2>${table(['Critical', 'High', 'Medium', 'Low', 'Unknown'], html`<tr>${['critical', 'high', 'medium', 'low', 'unknown'].map((k) => html`<td>${d.severity[k] || 0}</td>`)}</tr>`)}
    <h2>Most common warning signs</h2>${d.rules.length ? table(['Sign', 'Emails'], d.rules.map((x) => html`<tr><td>${title(x.name)}</td><td>${x.count}</td></tr>`)) : html`<p>None.</p>`}
    <h2>Flagged emails</h2>${list.length ? table(['Record', 'Date', 'Sender domain', 'Risk', 'Warning signs'], list.map((e) => html`<tr><td>#${e.id}</td><td>${when(e.date)}</td><td class="wrap-any">${e.from_domain || 'unknown'}</td><td>${sev(e.severity, e.score)}</td><td>${e.rule_codes.map(title).join(', ')}</td></tr>`)) : html`<p>None in this period.</p>`}
    <h2>How to read this</h2><p class="muted">Subjects, full addresses and message text are left out for privacy. The score adds up points from ${r.rules.length} fixed rules (0 to 100). It is an estimate, not a probability, and it can miss attacks. ${plural(d.total, 'email')} checked does not mean the whole mailbox was checked.</p>`);
}

(async () => {
  try {
    const me = await api('/auth/me');
    if (!me.user) { draw(paper, html`<h1>Please sign in</h1><p><a href="/">Open AgentFence</a>, sign in, then open this report again.</p>`); return; }
    Object.assign(store, { user: me.user, csrf: me.csrf }); document.documentElement.dataset.urdu = me.settings.urdu_font;
    await { research, email, security }[document.body.dataset.report]();
  } catch (e) { draw(paper, html`<h1>The report could not be loaded</h1><p>${e.message}</p>`); }
})();
