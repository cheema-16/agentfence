// Dashboard aur Analytics
import { html, icon, api, draw, on, head, empty, note, filters, link, go, qs, sev, badge, when, ago, plural, txt, chart, css, SEVC, tz, store, SRC, $, TOOL, busy, post, toast } from '../core.js';

const label = (day) => new Date(day + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' });
const seen = {};
// Ginti sirf tab chalti hai jab number waqai badla ho
function countUp(el, key, to) {
  const from = seen[key]; seen[key] = to;
  if (from === undefined || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / 400); el.textContent = Math.round(from + (to - from) * k); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

export function connectCard(gmailNote) {
  return html`<div class="card">${empty('mail', 'No mailbox is connected yet', gmailNote || 'Connect your Gmail, or start with 16 demo emails.', html`<a class="btn pri" href="#/accounts">${icon('plug')}Connect Gmail</a><button class="btn" data-demo>${icon('flask-conical')}Open demo mailbox</button>`)}</div>`;
}
export const wireDemo = (el, then) => on(el, 'click', '[data-demo]', (b) => busy(b, async () => { const r = await post('/accounts/demo'); toast(r.added ? `Demo mailbox ready: ${plural(r.added, 'email')} checked.` : 'The demo mailbox is already loaded.'); then(); }));

function trend(canvas, series, ctx) {
  const line = (name, key, v) => ({ label: name, data: series.map((d) => d[key]), borderColor: css(v), backgroundColor: css(v), borderWidth: 2, pointRadius: series.length > 31 ? 0 : 3, tension: .25 });
  chart(canvas, 'line', { labels: series.map((d) => label(d.day)), datasets: [line('Scanned', 'scanned', '--primary'), line('Risky', 'flagged', '--c-high')] }, {
    interaction: { mode: 'index', intersect: false }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true, ticks: { precision: 0 } } },
    onClick: (e, items) => { if (items[0]) { const d = series[items[0].index].day; go('inbox', { source: ctx.q.source, from: d, to: d }); } } });
}
function risk(canvas, severity, ctx, extra = {}) {
  const keys = Object.keys(SEVC).filter((k) => severity[k]);
  chart(canvas, 'doughnut', { labels: keys.map((k) => k[0].toUpperCase() + k.slice(1)), datasets: [{ data: keys.map((k) => severity[k]), backgroundColor: keys.map((k) => css(SEVC[k])), borderColor: css('--surface'), borderWidth: 2 }] },
    { cutout: '66%', onClick: (e, items) => { if (items[0]) go('inbox', { source: ctx.q.source, days: ctx.q.days, severity: keys[items[0].index], ...extra }); } });
}

export async function dashboard(ctx) {
  ctx.q.source ||= store.settings.default_source; ctx.q.days ||= '7';
  const d = await api('/dashboard' + qs({ source: ctx.q.source, days: ctx.q.days, tz: tz() }));
  const has = d.accounts.some((a) => (a.provider === 'demo') === (d.source === 'lab'));
  const win = ctx.q.days === '1' ? 'last 24 hours' : `last ${ctx.q.days} days`;
  const stat = (l, v, ic, href, cls) => html`<a class="card stat" href="${href}"><span class="tile ${cls}">${icon(ic)}</span><div><div class="v" data-n="${l}">${v}</div><span class="l">${l}</span></div></a>`;
  const base = { source: d.source, days: ctx.q.days };
  draw(ctx.el, html`<section class="hero"><div><h1>Hello, ${store.user.name.split(' ')[0]}</h1><p>${!has ? 'Connect a mailbox to start.' : d.flagged ? `${plural(d.flagged, 'risky email')} found in the ${win}.` : `No risky email found in the ${win}.`}</p></div><div class="actions"><a class="btn" href="#/lab?tab=text">${icon('play')}Try an attack</a>${filters(ctx, ['source', 'days'])}</div></section>
    ${!has ? connectCard(d.source === 'live' && d.accounts.length ? 'No Gmail account is connected. To see your demo emails, pick "Demo mailbox" above.' : '') : html`
    <div class="grid g4">
      ${stat('Emails scanned', d.scanned, 'mail', link('inbox', base), 'blue')}
      ${stat('Risky emails', d.flagged, 'triangle-alert', link('threats', base), 'red')}
      ${stat('Blocked actions', d.blocked, 'shield-check', link('monitor', { ...base, status: 'blocked' }), 'green')}
      ${stat('Waiting for approval', d.pending, 'user-check', link('approvals'), 'amber')}
    </div>
    <div class="grid g21 eq"><section class="card"><header><h2>Emails per day</h2></header><div class="body"><div class="chart"><canvas id="c1" role="img" aria-label="Scanned and flagged emails per day"></canvas></div></div></section>
      <section class="card"><header><h2>Risk levels</h2></header><div class="body">${d.scanned ? html`<div class="chart"><canvas id="c2" role="img" aria-label="Number of emails at each risk level"></canvas></div>` : empty('chart-column', 'Nothing to show', 'No emails in this period.')}</div></section></div>
    <section class="card"><header><h2>Latest risky emails</h2><a class="small" href="${link('threats', base)}">See all</a></header>
        ${d.incidents.length ? html`<ul class="list">${d.incidents.slice(0, 5).map((e) => html`<li><a class="mail-row" href="${link('inbox/' + e.id, { source: d.source })}"><span class="grow"><span class="cut">${txt(e.subject || '(no subject)')}</span><span class="cut small muted">${e.from_address}</span></span>${sev(e.severity)}</a></li>`)}</ul>` : empty('shield-check', 'No risky emails', 'Nothing risky was found in this period.')}</section>`}`);
  wireDemo(ctx.el, () => go('dashboard', { source: 'lab', days: '7' }));
  if (!has) return;
  [['Emails scanned', d.scanned], ['Risky emails', d.flagged], ['Blocked actions', d.blocked], ['Waiting for approval', d.pending]].forEach(([l, n]) => countUp($(`[data-n="${l}"]`, ctx.el), l + d.source + ctx.q.days, n));
  trend($('#c1'), d.series, ctx); if (d.scanned) risk($('#c2'), d.severity, ctx);
}

export async function analytics(ctx) {
  ctx.q.source ||= store.settings.default_source; ctx.q.days ||= '30';
  const [d, r] = await Promise.all([api('/analytics' + qs({ source: ctx.q.source, days: ctx.q.days, severity: ctx.q.severity, language: ctx.q.language, tz: tz() })), api('/scans/rules')]);
  const base = { source: d.source, days: ctx.q.days, severity: ctx.q.severity, language: ctx.q.language };
  const langs = Object.entries(d.languages);
  draw(ctx.el, html`${head('Analytics', 'Patterns in scanned emails. Lab experiment scores are kept apart, on the Results page.', filters(ctx, ['source', 'days', 'severity', 'language']))}
    ${!d.total ? html`<div class="card">${empty('chart-line', 'No emails match', 'Try another source or a longer period.', html`<a class="btn" href="#/accounts">Open accounts</a>`)}</div>` : html`
    <p class="muted">${plural(d.total, 'email')} in this view, ${d.flagged} flagged.${d.truncated ? ' Only the newest 5,000 are counted.' : ''} Click a chart to open the emails behind it.</p>
    <div class="grid g21 eq"><section class="card"><header><h2>Emails per day</h2></header><div class="body"><div class="chart"><canvas id="c1" role="img" aria-label="Emails per day"></canvas></div></div></section><section class="card"><header><h2>Risk levels</h2></header><div class="body"><div class="chart"><canvas id="c2" role="img" aria-label="Risk levels"></canvas></div></div></section></div>
    <div class="grid g2 eq"><section class="card"><header><h2>Most common warning signs</h2></header><div class="body">${d.rules.length ? html`<div class="chart tall"><canvas id="c3" role="img" aria-label="Warning signs by count"></canvas></div>` : empty('shield-check', 'No warning signs', 'None of the rules matched.')}</div></section>
      <section class="card"><header><h2>By language</h2></header><div class="body"><div class="chart tall"><canvas id="c4" role="img" aria-label="Scanned and flagged emails by language"></canvas></div></div></section></div>
    <div class="grid g2"><section class="card"><header><h2>Sender checks</h2><p>As reported by the mail provider</p></header><div class="tbl flush"><table><thead><tr><th>Check</th><th class="n">Pass</th><th class="n">Fail</th><th class="n">Neutral</th><th class="n">Not available</th></tr></thead><tbody>${['spf', 'dkim', 'dmarc'].map((k) => html`<tr><td>${k.toUpperCase()}</td>${['pass', 'fail', 'neutral', 'unavailable'].map((v) => html`<td class="n">${d.auth[k][v] ? html`<a href="${link('inbox', { ...base, auth: `${k}:${v}` })}">${d.auth[k][v]}</a>` : 0}</td>`)}</tr>`)}</tbody></table></div></section>
      <section class="card"><header><h2>Domains with flagged emails</h2></header>${d.senders.length ? html`<ul class="list">${d.senders.map((s) => html`<li class="row between"><a class="cut grow" href="${link('inbox', { ...base, flagged: 1, domain: s.name })}">${s.name}</a><span>${s.count}</span></li>`)}</ul>` : empty('shield-check', 'None', 'No flagged senders in this view.')}</section></div>`}`);
  if (!d.total) return;
  trend($('#c1'), d.series, ctx); risk($('#c2'), d.severity, ctx, { language: ctx.q.language });
  const name = (c) => (r.rules.find((x) => x.code === c) || {}).title || c;
  const noGrid = { grid: { display: false } };
  if (d.rules.length) chart($('#c3'), 'bar', { labels: d.rules.map((x) => name(x.name)), datasets: [{ data: d.rules.map((x) => x.count), backgroundColor: css('--primary'), borderRadius: 4, maxBarThickness: 18 }] }, { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: noGrid }, onClick: (e, i) => { if (i[0]) go('inbox', { ...base, rule: d.rules[i[0].index].name }); } });
  chart($('#c4'), 'bar', { labels: langs.map((l) => l[0]), datasets: [{ label: 'Scanned', data: langs.map((l) => l[1].scanned), backgroundColor: css('--primary'), borderRadius: 4, maxBarThickness: 28 }, { label: 'Flagged', data: langs.map((l) => l[1].flagged), backgroundColor: css('--c-high'), borderRadius: 4, maxBarThickness: 28 }] }, { scales: { x: noGrid, y: { beginAtZero: true, ticks: { precision: 0 } } }, onClick: (e, i) => { if (i[0]) go('inbox', { ...base, language: langs[i[0].index][0] }); } });
}
