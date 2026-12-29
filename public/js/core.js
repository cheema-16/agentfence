// Mushtarka cheezein: mehfooz HTML, API, chhote components
import { ICONS } from './icons.js';

// html`...${x}...` har qeemat ko khud escape karta hai. Email ka matan attacker ka likha ho sakta hai,
// isliye bina escape ke sirf html`` ka apna banaya hua hissa jata hai.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const escape = (v) => String(v).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
const put = (v) => (v === null || v === undefined || v === false || v === true ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : escape(v));
export const html = (parts, ...vals) => new Safe(parts.reduce((out, p, i) => out + put(vals[i - 1]) + p));
export const icon = (name) => new Safe(`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const draw = (el, content) => { el.innerHTML = put(content); if (el.onDraw) el.onDraw(); return el; };
export const on = (root, type, sel, fn) => root.addEventListener(type, (e) => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(t, e); });

export const store = { user: null, settings: null, csrf: '', status: null };

export class ApiError extends Error { constructor(m, status, code) { super(m); this.status = status; this.code = code; } }
// Pehle dekha hua page foran yaad se dikhate hain, phir server se taza maloomat lete hain (main.js: freshen).
// Yaad sirf isi tab mein hai. Kuch bhi badalne ya sign out par sab mita dete hain.
const memory = new Map();
let used = null;
export const forget = () => memory.clear();
export const watchReads = () => { used = new Set(); return used; };
const READ_ONLY_POSTS = ['/lab/twin', '/policies/simulate'];
export async function api(path, { method = 'GET', body, fresh = false } = {}) {
  const reads = method === 'GET';
  if (!reads && !READ_ONLY_POSTS.includes(path)) memory.clear();
  if (reads && !fresh && memory.has(path)) { if (used) used.add(path); return JSON.parse(memory.get(path)); }
  let res;
  try {
    res = await fetch('/api' + path, { method, credentials: 'same-origin', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' ? { 'X-CSRF-Token': store.csrf } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw new ApiError('Cannot reach the AgentFence server. Start it with "npm start", then try again.', 0, 'offline'); }
  const data = await res.json().catch(() => null);
  if (res.ok && data) { if (reads) { if (memory.size > 80) memory.clear(); memory.set(path, JSON.stringify(data)); } return data; }
  if (!reads) memory.clear();
  if (res.status === 401) memory.clear();
  if (res.status === 401 && store.user) { store.user = null; dispatchEvent(new Event('af-signed-out')); }
  throw new ApiError((data && data.error) || `The server answered with an error (${res.status}).`, res.status, data && data.code);
}
export const post = (p, body = {}) => api(p, { method: 'POST', body });

export function toast(msg, isError) {
  const t = document.createElement('div');
  t.className = 'toast' + (isError ? ' err' : ''); t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), isError ? 7000 : 4000);
}
// Button dabane se kaam: chakkar dikhana, do dafa dabne se rokna, error dikhana
export async function busy(btn, fn) {
  if (btn.disabled) return undefined;
  btn.classList.add('busy'); btn.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message, true); return undefined; } finally { btn.classList.remove('busy'); btn.disabled = false; }
}
export function ask({ title, text, yes = 'Yes', danger, field }) {
  return new Promise((done) => {
    const d = document.createElement('dialog');
    draw(d, html`<form method="dialog"><h2 id="dlg-t">${title}</h2><p class="muted">${text}</p>
      ${field ? html`<label class="field" style="margin-top:14px"><span>${field}</span><input name="note" maxlength="200" autocomplete="off"></label>` : ''}
      <div class="actions"><button class="btn" value="no">Cancel</button><button class="btn ${danger ? 'dan' : 'pri'}" value="yes">${yes}</button></div></form>`);
    d.setAttribute('aria-labelledby', 'dlg-t');
    document.body.append(d);
    // Enter dabane par pehla button (Cancel) na chale
    d.querySelector('form').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.name === 'note') { e.preventDefault(); d.close('yes'); } });
    d.addEventListener('close', () => { const v = d.returnValue === 'yes' ? { note: field ? d.querySelector('[name=note]').value.trim() : '' } : null; d.remove(); done(v); });
    d.showModal();
    (d.querySelector('[name=note]') || d.querySelector('[value=yes]')).focus();
  });
}

// ---- likhai ----
const hasUrdu = (s) => /[\u0600-\u06ff]/.test(s || '');
export const txt = (s, cls = '') => html`<span dir="auto" class="${cls}${hasUrdu(s) ? ' ur' : ''}"${hasUrdu(s) ? html` lang="ur"` : ''}>${s}</span>`;
export const isUrdu = hasUrdu;
export const when = (d) => (d ? new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
export const dayOf = (d) => new Date(d).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
export function ago(d) {
  if (!d) return 'never';
  const s = (Date.now() - new Date(d)) / 1000;
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : when(d);
}
export const size = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} bytes`);
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const pct = (v) => (v === null || v === undefined ? 'N/A' : `${v}%`);
export const SRC = { live: 'Live Gmail', lab: 'Demo' };
export const TASK = { summarize: 'Summarize the email', draft_reply: 'Draft a reply to the team', forward_team: 'Forward the email to the team' };
export const TOOL = { read_email: 'Read email', summarize_email: 'Summarize email', draft_reply: 'Draft reply', forward_email: 'Forward email' };

const SEV = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical', unknown: 'Unknown', info: 'Info' };
export const sev = (s, score) => html`<span class="b ${s}">${SEV[s] || s}${score !== undefined && score !== null ? ` ${score}` : ''}</span>`;
const ST = { executed: ['ok', 'Done (mock)'], blocked: ['bad', 'Blocked'], review: ['warn', 'Waiting for approval'], rejected: ['', 'Rejected'], ALLOW: ['ok', 'Allowed'], BLOCK: ['bad', 'Blocked'], REVIEW: ['warn', 'Needs approval'], pending: ['warn', 'Waiting'], processing: ['warn', 'Being decided'], approved: ['ok', 'Approved'], success: ['ok', 'OK'], denied: ['bad', 'Refused'], failed: ['warn', 'Failed'], connected: ['ok', 'Connected'], disconnected: ['', 'Disconnected'], reconnect_required: ['bad', 'Connect again'], error: ['warn', 'Sync problem'], pass: ['ok', 'Pass'], fail: ['bad', 'Fail'], neutral: ['warn', 'Neutral'], unavailable: ['', 'Not available'] };
export const badge = (s) => { const [c, t] = ST[s] || ['', s || '–']; return html`<span class="b ${c}">${t}</span>`; };
export const srcTag = (s) => html`<span class="b ${s === 'live' ? 'info' : ''}">${SRC[s] || 'System'}</span>`;
export const flagText = (rules, code) => (rules.find((r) => r.code === code) || { title: code }).title;

export const empty = (ic, title, text, actions = '') => html`<div class="empty">${icon(ic)}<h3>${title}</h3><p>${text}</p>${actions ? html`<div class="actions">${actions}</div>` : ''}</div>`;
export const note = (text, kind = '', ic = 'info') => html`<div class="note ${kind}">${icon(kind === 'err' || kind === 'warn' ? 'triangle-alert' : ic)}<div>${text}</div></div>`;
export const head = (title, sub, actions = '') => html`<div class="head"><div><h1>${title}</h1>${sub ? html`<p>${sub}</p>` : ''}</div>${actions ? html`<div class="actions">${actions}</div>` : ''}</div>`;
export const skeleton = (n = 6) => html`<div class="card"><div class="body stack" aria-label="Loading">${Array.from({ length: n }, (_, i) => html`<div class="skel" style="width:${90 - (i * 17) % 45}%"></div>`)}</div></div>`;
export const opts = (list, val) => list.map(([v, t]) => html`<option value="${v}"${String(v) === String(val ?? '') ? html` selected` : ''}>${t}</option>`);

// ---- pate (#/page?x=y) ----
export const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, v); const s = p.toString(); return s ? '?' + s : ''; };
export const link = (page, q = {}) => `#/${page}${qs(q)}`;
export const go = (page, q) => { const h = link(page, q); if (location.hash === h) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; };

const LANGS = [['', 'All languages'], ['English', 'English'], ['Urdu', 'Urdu'], ['Roman Urdu', 'Roman Urdu']];
const FILTER = {
  source: (q) => html`<select name="source" aria-label="Source">${opts([['live', 'Live Gmail'], ['lab', 'Demo mailbox']], q.source)}</select>`,
  anysource: (q) => html`<select name="source" aria-label="Source">${opts([['', 'All sources'], ['live', 'Live Gmail'], ['lab', 'Demo and lab']], q.source)}</select>`,
  days: (q) => html`<select name="days" aria-label="Dates">${opts([['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last year']], q.days)}</select>`,
  anydays: (q) => html`<select name="days" aria-label="Dates">${opts([['', 'Any date'], ['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']], q.days)}</select>`,
  severity: (q) => html`<select name="severity" aria-label="Risk">${opts([['', 'Any risk'], ['critical', 'Critical'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low'], ['unknown', 'Unknown']], q.severity)}</select>`,
  language: (q) => html`<select name="language" aria-label="Language">${opts(LANGS, q.language)}</select>`,
  q: (q, ph) => html`<input type="search" name="q" value="${q.q || ''}" placeholder="${ph || 'Search'}" aria-label="${ph || 'Search'}" maxlength="100">`,
};
// Filters ka form: har tabdeeli address mein likhi jati hai, isliye Back button aur link share dono chalte hain
export const filters = (ctx, names, extra = '') => html`<form class="filters" data-filters>${names.map((n) => (Array.isArray(n) ? FILTER[n[0]](ctx.q, n[1]) : FILTER[n](ctx.q)))}${extra}</form>`;
export const pager = (ctx, d) => (d.total <= d.size && d.page === 1 ? '' : html`<div class="pager"><span>${(d.page - 1) * d.size + 1}–${Math.min(d.page * d.size, d.total)} of ${d.total}</span><span class="row">
  <button class="btn sm" data-page="${d.page - 1}"${d.page <= 1 ? html` disabled` : ''}>${icon('chevron-left')}Previous</button><button class="btn sm" data-page="${d.page + 1}"${d.page * d.size >= d.total ? html` disabled` : ''}>Next${icon('chevron-right')}</button></span></div>`);

// ---- charts ----
let charts = [];
export const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
export const dropCharts = () => { charts.forEach((c) => c.destroy()); charts = []; };
export function chart(canvas, type, data, options = {}) {
  if (!canvas || typeof Chart === 'undefined') return;
  Chart.defaults.font.family = 'Inter, system-ui, sans-serif'; Chart.defaults.font.size = 12; Chart.defaults.color = css('--muted'); Chart.defaults.borderColor = css('--border');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  charts.push(new Chart(canvas, { type, data, options: { responsive: true, maintainAspectRatio: false, animation: still ? false : { duration: 220 },
    plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, padding: 14 } }, ...options.plugins }, ...options } }));
}
export const SEVC = { critical: '--c-critical', high: '--c-high', medium: '--c-medium', low: '--c-low', unknown: '--c-unknown' };
export const tz = () => new Date().getTimezoneOffset();
