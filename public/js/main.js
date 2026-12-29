// App ka dhancha: sign-in, sidebar, upar ki patti, pages ka rasta
import { html, icon, $, $$, draw, on, api, post, store, busy, toast, link, go, when, skeleton, empty, dropCharts, badge, forget, watchReads } from './core.js';
import { dashboard, analytics } from './pages/overview.js';
import { inbox, verify, threats, links, attachments } from './pages/inbox.js';
import { monitor, approvals, policies, tester, twin } from './pages/agent.js';
import { lab, results, timeline, graph, reports } from './pages/research.js';
import { accounts, audit, settings } from './pages/admin.js';

const NAV = [
  ['', [['dashboard', 'Dashboard', 'layout-dashboard', dashboard], ['inbox', 'Inbox', 'inbox', inbox], ['threats', 'Threats', 'triangle-alert', threats]]],
  ['Agent', [['lab', 'Security lab', 'flask-conical', lab], ['twin', 'Security twin', 'columns-2', twin], ['monitor', 'Agent activity', 'activity', monitor], ['approvals', 'Approvals', 'user-check', approvals], ['policies', 'Policies', 'sliders-horizontal', policies]]],
  ['Research', [['results', 'Results', 'chart-column', results], ['reports', 'Reports', 'file-text', reports]]],
  ['Setup', [['accounts', 'Accounts', 'plug', accounts], ['settings', 'Settings', 'settings', settings]]],
];
// Yeh pages menu mein nahi, lekin apne pate se khulte hain. Aakhri naam batata hai ke menu mein kaun sa button roshan ho.
const EXTRA = [['tester', 'Edit policy', tester, 'policies'], ['audit', 'Audit log', audit, 'settings'], ['verify', 'Email check', verify, 'inbox'], ['links', 'Links', links, 'inbox'],
  ['attachments', 'Attachments', attachments, 'inbox'], ['analytics', 'Analytics', analytics, 'dashboard'], ['timeline', 'Timeline', timeline, 'dashboard'], ['graph', 'Connection map', graph, 'dashboard']];
const PAGES = new Map([...NAV.flatMap(([, list]) => list.map(([id, title, ic, fn]) => [id, { title, fn, nav: id }])), ...EXTRA.map(([id, title, fn, nav]) => [id, { title, fn, nav }])]);
const app = $('#app');
const local = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* theek hai */ } } };

function applySettings() {
  const t = store.settings.theme;
  local.set('af-theme', t);
  document.documentElement.dataset.theme = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  document.documentElement.dataset.urdu = store.settings.urdu_font;
}

// ---------- sign in ----------
async function signIn() {
  dropCharts(); document.title = 'Sign in · AgentFence';
  let info;
  try { info = await api('/auth/me'); } catch (e) {
    draw(app, html`<main class="auth"><div class="card">${empty('unplug', 'AgentFence is not reachable', e.message, html`<button class="btn pri" data-again>Try again</button>`)}</div></main>`);
    $('[data-again]').onclick = start; return;
  }
  let reg = info.first_run;
  const show = (err) => {
    draw(app, html`<main class="auth" id="main"><div class="card"><div class="brand"><img src="favicon.svg" alt="">AgentFence</div><h1>${reg ? (info.first_run ? 'Create the admin account' : 'Create an account') : 'Sign in'}</h1>
      <p class="muted" style="margin-top:6px">${info.first_run ? 'This is the first account, so it becomes the admin.' : 'Check emails for hidden instructions and test what an AI agent may do.'}</p>
      <form class="stack lg">${err ? html`<div class="note err" role="alert">${icon('triangle-alert')}<div>${err}</div></div>` : ''}${reg ? html`<label class="field"><span>Name</span><input name="name" required minlength="2" maxlength="60" autocomplete="name"></label>` : ''}
      <label class="field"><span>Email</span><input name="email" type="email" required autocomplete="username"></label><label class="field"><span>Password</span><input name="password" type="password" required minlength="8" autocomplete="${reg ? 'new-password' : 'current-password'}">${reg ? html`<small>At least 8 characters. Do not reuse your Gmail password.</small>` : ''}</label><button class="btn pri">${reg ? 'Create account' : 'Sign in'}</button></form>
      ${!info.first_run && info.registration_open ? html`<p style="margin-top:16px" class="muted">${reg ? 'Already have an account?' : 'New here?'} <button class="btn gh sm" data-swap style="color:var(--primary-text)">${reg ? 'Sign in' : 'Create an account'}</button></p>` : ''}</div></main>`);
    const f = $('form', app), swap = $('[data-swap]', app);
    if (swap) swap.onclick = () => { reg = !reg; show(); };
    f.addEventListener('submit', (e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(f)); busy($('.btn.pri', f), async () => {
      try { enter(await post(reg ? '/auth/register' : '/auth/login', b)); } catch (er) { show(er.message); $('[name=email]', app).value = b.email; if (b.name) $('[name=name]', app).value = b.name; }
    }); });
    $('input', f).focus();
  };
  show();
}

// ---------- shell ----------
let timer = null;
function enter(me) {
  Object.assign(store, { user: me.user, settings: me.settings, csrf: me.csrf });
  applySettings();
  draw(app, html`<div class="shell" data-side="${local.get('af-side') || 'full'}"><aside class="side" id="side" aria-label="Main menu"><a class="brand" href="#/dashboard"><img src="favicon.svg" alt=""><span class="lbl">AgentFence</span></a>
      <nav class="nav">${NAV.map(([g, list]) => html`${g ? html`<h2>${g}</h2>` : ''}${list.map(([id, t, ic]) => html`<a href="#/${id}" data-nav="${id}" title="${t}">${icon(ic)}<span class="lbl">${t}</span>${id === 'approvals' ? html`<span class="count" id="n-ap" hidden></span>` : ''}</a>`)}`)}</nav>
      <div class="side-foot"><button class="btn gh" data-collapse aria-label="Make the menu smaller or larger">${icon('chevron-left')}<span class="lbl">Collapse menu</span></button></div></aside><div class="scrim" data-close></div>
    <header class="top"><button class="btn gh sq only-m" data-menu aria-label="Open menu" aria-controls="side" aria-expanded="false">${icon('menu')}</button><div class="crumbs" id="crumbs"></div>
      <form class="search" role="search">${icon('search')}<input type="search" name="q" placeholder="Search emails" aria-label="Search emails" maxlength="100"></form>
      <div class="menu"><button class="btn gh conn sm-ico" data-pop="conn" aria-expanded="false" aria-label="Connection status"><span id="conn"></span></button><div class="pop" id="p-conn" hidden></div></div>
      <button class="btn gh sq" data-theme-btn aria-label="Change theme">${icon('moon')}</button>
      <div class="menu"><button class="btn gh sq" data-pop="ntf" aria-expanded="false" aria-label="Notifications">${icon('bell')}<span class="dot-n" id="n-ntf" hidden></span></button><div class="pop" id="p-ntf" hidden></div></div>
      <div class="menu"><button class="btn gh sq" data-pop="user" aria-expanded="false" aria-label="Account menu">${icon('user')}</button><div class="pop sm" id="p-user" hidden></div></div></header>
    <main class="main" id="main" tabindex="-1"></main></div>`);
  const shell = $('.shell');
  const drawer = (o) => { shell.classList.toggle('nav-open', o); $('[data-menu]').setAttribute('aria-expanded', String(o)); if (o) $('.nav a').focus(); };
  on(shell, 'click', '[data-menu]', () => drawer(true)); on(shell, 'click', '[data-close], .nav a, .side .brand', () => drawer(false));
  on(shell, 'click', '[data-collapse]', () => { shell.dataset.side = shell.dataset.side === 'mini' ? 'full' : 'mini'; local.set('af-side', shell.dataset.side); dispatchEvent(new Event('resize')); });
  $('.search').addEventListener('submit', (e) => { e.preventDefault(); const q = e.target.q.value.trim(); if (q) go('inbox', { q, source: store.settings.default_source }); });
  on(shell, 'click', '[data-theme-btn]', async () => { const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; store.settings.theme = theme; applySettings(); render(); try { await api('/settings', { method: 'PATCH', body: { theme } }); } catch (e) { toast(e.message, true); } });
  on(shell, 'click', '[data-pop]', (b) => { const p = $('#p-' + b.dataset.pop), open = p.hidden; closePops(); if (open) { p.hidden = false; b.setAttribute('aria-expanded', 'true'); fill[b.dataset.pop](p); } });
  on(shell, 'click', '[data-ntf]', async (b) => { closePops(); post('/notifications/read', { id: Number(b.dataset.ntf) }).then(refresh, () => {}); if (b.dataset.href) location.hash = b.dataset.href; });
  on(shell, 'click', '[data-readall]', async () => { await post('/notifications/read'); refresh(); fill.ntf($('#p-ntf')); });
  on(shell, 'click', '[data-unread]', async (b, e) => { e.stopPropagation(); await post('/notifications/read', { id: Number(b.dataset.unread), read: false }); refresh(); fill.ntf($('#p-ntf')); });
  on(shell, 'click', '[data-out]', async () => { try { await post('/auth/logout'); } catch (e) { /* phir bhi bahar */ } store.user = null; forget(); signIn(); });
  clearInterval(timer); timer = setInterval(() => { if (!document.hidden) refresh(); }, 45000);
  refresh(); render();
}
const closePops = () => { $$('.pop').forEach((p) => { p.hidden = true; }); $$('[data-pop]').forEach((b) => b.setAttribute('aria-expanded', 'false')); };
document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) closePops(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePops(); const s = $('.shell.nav-open'); if (s) { s.classList.remove('nav-open'); $('[data-menu]').focus(); } } });

const fill = {
  user: (p) => draw(p, html`<div style="padding:8px 10px"><b>${store.user.name}</b><div class="small muted wrap-any">${store.user.email}</div><span class="b" style="margin-top:4px">${store.user.role}</span></div><a href="#/settings">${icon('settings')}Settings</a><button data-out>${icon('log-out')}Sign out</button>`),
  conn: async (p) => { draw(p, html`<div class="body" style="padding:14px"><div class="skel"></div></div>`); let s, a; try { [s, a] = await Promise.all([api('/status', { fresh: true }), api('/accounts', { fresh: true })]); } catch (e) { draw(p, html`<div style="padding:14px">${e.message}</div>`); return; }
    const row = (l, v) => html`<li class="row between"><span>${l}</span>${v}</li>`;
    draw(p, html`<header><b>Connections</b><span class="small muted">${when(s.checked_at)}</span></header><ul class="list">${row('Server', html`<span class="b ok">Running</span>`)}${row(`Database (${s.database.hosting})`, html`<span class="b ${s.database.connected ? 'ok' : 'bad'}">${s.database.connected ? 'Connected' : 'Not connected'}</span>`)}${a.items.length ? a.items.map((x) => row(html`<span class="cut" style="max-width:200px;display:block">${x.address}</span>`, badge(x.status))) : row('Gmail', html`<a href="#/accounts">Not connected</a>`)}</ul>`); },
  ntf: async (p) => { draw(p, html`<div style="padding:14px"><div class="skel"></div></div>`); let d; try { d = await api('/notifications', { fresh: true }); } catch (e) { draw(p, html`<div style="padding:14px">${e.message}</div>`); return; }
    draw(p, html`<header><b>Notifications</b>${d.unread ? html`<button class="btn gh sm" data-readall>Mark all read</button>` : ''}</header>${d.items.length ? d.items.map((n) => html`<div role="button" tabindex="0" class="ntf ${n.read ? '' : 'new'}" data-ntf="${n.id}" data-href="${n.link}"><b>${n.title}</b><div class="small">${n.text}</div><div class="row between small muted"><span>${when(n.created_at)}</span>${n.read ? html`<button class="btn gh sm" data-unread="${n.id}">Mark unread</button>` : ''}</div></div>`) : empty('bell', 'Nothing new', 'Finished checks, risky emails and approvals show up here.')}`); },
};
async function refresh() {
  if (!store.user) return;
  const chip = (c, t) => { const el = $('#conn'); if (el) draw(el, html`<span class="b ${c}"><span class="lbl2">${t}</span>${c === 'ok' ? icon('check') : icon('triangle-alert')}</span>`); };
  try {
    const [n, a, ac] = await Promise.all([api('/notifications', { fresh: true }), api('/approvals?size=1', { fresh: true }), api('/accounts', { fresh: true })]);
    const set = (id, v) => { const el = $(id); if (el) { el.hidden = !v; el.textContent = v > 99 ? '99+' : v; } };
    set('#n-ntf', n.unread); set('#n-ap', a.total);
    const bad = ac.items.some((x) => ['reconnect_required', 'error'].includes(x.status)), live = ac.items.some((x) => x.provider === 'gmail' && x.status === 'connected');
    if (bad) chip('warn', 'Mailbox problem'); else chip('ok', live ? 'Gmail connected' : 'Online');
  } catch (e) { if (store.user) chip('bad', 'Offline'); }
}
addEventListener('af-refresh', refresh);
addEventListener('af-settings', applySettings);
addEventListener('af-signed-out', () => { toast('You were signed out. Please sign in again.', true); signIn(); });

// ---------- pages ----------
let run = 0;
async function render() {
  if (!store.user) return;
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), [id, ...args] = path.split('/');
  if (location.hash === '#main') return;
  const page = PAGES.get(id || 'dashboard'), me = ++run, main = $('#main');
  closePops(); dropCharts();
  $$('[data-nav]').forEach((a) => { if (page && a.dataset.nav === page.nav) { a.setAttribute('aria-current', 'page'); if (id && id !== 'dashboard') a.scrollIntoView({ block: 'nearest' }); } else a.removeAttribute('aria-current'); });
  if (!page) { document.title = 'Not found · AgentFence'; draw(main, html`<div class="card">${empty('search', 'This page does not exist', 'Pick a page from the menu.', html`<a class="btn pri" href="#/dashboard">Open dashboard</a>`)}</div>`); return; }
  document.title = `${page.title} · AgentFence`;
  draw($('#crumbs'), html`${page.title}`);
  const el = document.createElement('div'); el.className = 'page';
  const ctx = { el, args, q: Object.fromEntries(new URLSearchParams(query || '')), alive: () => me === run, reload: () => { if (me === run) render(); } };
  const keep = document.activeElement && document.activeElement.closest('[data-filters]') ? document.activeElement.name : null;
  // Pehle se koi page dikh raha ho to jhalak se bachne ke liye thori der baad hi "loading" dikhate hain
  const wait = setTimeout(() => { if (ctx.alive() && !el.isConnected) draw(main, skeleton()); }, main.childElementCount ? 250 : 0);
  // Page ka pehla draw hote hi use screen par laga dete hain (charts ko dikhne wali jagah chahiye)
  el.onDraw = () => { if (ctx.alive() && !el.isConnected) { clearTimeout(wait); main.replaceChildren(el); } };
  let touched = false;
  el.addEventListener('input', () => { touched = true; });
  const fromMemory = watchReads();
  try { await page.fn(ctx); } catch (e) {
    if (ctx.alive() && store.user) draw(el, html`<div class="card">${empty('triangle-alert', 'This page could not be loaded', e.message, html`<button class="btn pri" data-retry>Try again</button>`)}</div>`);
    on(el, 'click', '[data-retry]', ctx.reload);
  }
  clearTimeout(wait);
  if (!ctx.alive() || !store.user) return;
  freshen([...fromMemory], () => ctx.alive() && !touched && !document.querySelector('dialog[open]'), ctx.reload);
  if (keep) { const f = $(`[data-filters] [name="${keep}"]`, el); if (f) { f.focus(); if (f.type === 'search') f.setSelectionRange(f.value.length, f.value.length); } }
}
// Jo cheez yaad se dikhayi, usay server se dobara poochho. Farq nikle to page chupke se taza ho jata hai.
async function freshen(paths, okay, reload) {
  if (!paths.length) return;
  try {
    const before = await Promise.all(paths.map((p) => api(p))), now = await Promise.all(paths.map((p) => api(p, { fresh: true })));
    if (okay() && JSON.stringify(before.map(steady)) !== JSON.stringify(now.map(steady))) reload();
  } catch (e) { /* purani maloomat dikhti rahegi; masla ho to upar ka nishan batata hai */ }
}
const steady = (d) => JSON.stringify(d, (k, v) => (['from', 'to', 'checked_at', 'uptime_seconds'].includes(k) ? undefined : v));
let lastPath = '';
addEventListener('hashchange', () => { const p = location.hash.split('?')[0]; if (p !== lastPath && !(p.startsWith('#/inbox') && lastPath.startsWith('#/inbox'))) scrollTo(0, 0); lastPath = p; render(); });

const setQuery = (changes) => { const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), q = Object.fromEntries(new URLSearchParams(query || '')); go(path.replace(/^inbox\/.*/, 'inbox') || 'dashboard', { ...q, page: undefined, ...changes }); };
let typing;
document.addEventListener('input', (e) => { if (e.target.type === 'search' && e.target.closest('[data-filters]')) { clearTimeout(typing); const t = e.target; typing = setTimeout(() => setQuery({ [t.name]: t.value.trim() }), 350); } });
document.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT' && e.target.closest('[data-filters]')) setQuery({ [e.target.name]: e.target.value }); });
document.addEventListener('submit', (e) => { if (e.target.matches('[data-filters]')) { e.preventDefault(); clearTimeout(typing); const s = $('[type=search]', e.target); if (s) setQuery({ [s.name]: s.value.trim() }); } });
document.addEventListener('click', (e) => {
  const p = e.target.closest('[data-page]'); if (p) { setQuery({ page: p.dataset.page }); return; }
  const r = e.target.closest('tr[data-go]'); if (r && !e.target.closest('a, button, select') && !String(getSelection())) location.hash = r.dataset.go;
});
document.addEventListener('keydown', (e) => { if (e.target.matches('.ntf') && e.key === 'Enter') e.target.click(); });

async function start() {
  try { const me = await api('/auth/me'); if (me.user) enter(me); else signIn(); } catch (e) { signIn(); }
}
start();
