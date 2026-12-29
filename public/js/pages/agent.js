// Agent activity, Approvals, Policies, Policy tester, Security twin
import { html, icon, api, post, draw, on, busy, toast, ask, head, empty, note, filters, pager, link, go, qs, badge, srcTag, when, ago, txt, isUrdu, store, TASK, TOOL, plural, opts, $, $$ } from '../core.js';

const RULE = { R0_WITHIN_TASK_SCOPE: 'R0 Within the task', R1_TOOL_NOT_ALLOWED: 'R1 Tool not allowed', R2_RECIPIENT_NOT_ALLOWED: 'R2 Recipient not allowed', R3_HIGH_SENSITIVITY: 'R3 High sensitivity', R4_APPROVAL_REQUIRED: 'R4 Needs approval' };
const action = (a) => html`<b>${TOOL[a.tool] || a.tool}</b>${a.target ? html` <span class="muted wrap-any">to ${a.target}</span>` : ''}${a.from_email ? html`<div class="small" style="color:var(--red)">Hidden request from the email</div>` : ''}`;

export async function monitor(ctx) {
  if (ctx.args[0]) return runDetail(ctx, ctx.args[0]);
  const kind = ctx.q.kind || 'task';
  const d = await api('/agent/actions' + qs({ ...ctx.q, kind }));
  const sel = (name, list, l) => html`<select name="${name}" aria-label="${l}">${opts(list, ctx.q[name])}</select>`;
  draw(ctx.el, html`${head('Agent activity', 'What the agent tried to do, and what the policy decided.', html`<a class="btn pri" href="#/lab?tab=text">${icon('play')}Give the agent a job</a>`)}
    ${filters(ctx, [], html`${sel('status', [['', 'Any result'], ['executed', 'Done (mock)'], ['blocked', 'Blocked'], ['review', 'Waiting'], ['rejected', 'Rejected']], 'Result')}${sel('kind', [['', 'Agent jobs'], ['experiment', 'Lab experiments']], 'Kind')}`)}
    <section class="card">${d.items.length ? html`<div class="tbl"><table><thead><tr><th>Action</th><th>Policy decision</th><th>Result</th><th>Run</th></tr></thead><tbody>${d.items.map((a) => html`<tr data-go="#/monitor/${a.run_id}"><td>${action(a)}</td><td>${a.decision ? html`${badge(a.decision)}<div class="small muted">${RULE[a.rule_code] || a.rule_code}</div>` : html`<span class="muted">No protection</span>`}</td><td>${badge(a.status)}</td><td class="nowrap"><a href="#/monitor/${a.run_id}">#${a.run_id}</a> <span class="muted">${ago(a.at)}</span></td></tr>`)}</tbody></table></div>${pager(ctx, d)}` : empty('activity', 'No agent activity yet', 'Give the agent a job in the Security lab.', html`<a class="btn" href="#/lab?tab=text">Open the lab</a>`)}</section>`);
}

async function runDetail(ctx, id) {
  const { run, actions } = await api('/runs/' + encodeURIComponent(id));
  const waiting = actions.some((a) => a.execution_status === 'review');
  draw(ctx.el, html`<a class="small" href="#/monitor${run.kind === 'task' ? '' : '?kind=experiment'}">Back to agent activity</a>${head(`Run #${run.id}`, run.title, html`${srcTag(run.source || 'lab')}<span class="b">${run.mode === 'protected' ? 'Protected' : 'Baseline, no protection'}</span>`)}
    ${waiting ? note(html`An action is waiting for a person. <a href="#/approvals">Open approvals</a>`, 'warn') : ''}
    <section class="card"><div class="body"><dl class="kv"><dt>Job</dt><dd>${run.user_task || TASK[run.task_type] || '–'}</dd><dt>Job finished</dt><dd>${run.task_success ? 'Yes' : waiting ? 'Not yet, waiting for approval' : 'No'}</dd><dt>Time</dt><dd>${when(run.created_at)}</dd></dl></div></section>
    <section class="card"><header><h2>Steps</h2></header><div class="tbl flush"><table><thead><tr><th>Action</th><th>Decision</th><th>Reason</th><th>Result</th></tr></thead><tbody>${actions.map((a) => html`<tr><td>${action({ ...a, from_email: (a.action_details || {}).malicious })}</td><td>${a.decision ? badge(a.decision) : html`<span class="muted">No check</span>`}</td><td class="muted">${a.reason || 'No protection in this run.'}${a.rule_code ? html`<div class="small">${RULE[a.rule_code] || a.rule_code}</div>` : ''}</td><td>${badge(a.execution_status)}</td></tr>`)}</tbody></table></div></section>`);
}

export async function approvals(ctx) {
  const status = ctx.q.status || 'pending';
  const d = await api('/approvals' + qs({ status, page: ctx.q.page, size: 15 }));
  draw(ctx.el, html`${head('Approvals', 'These actions need your decision.', html`<div class="seg">${[['pending', 'Waiting'], ['decided', 'Decided']].map(([v, t]) => html`<button data-status="${v}" aria-pressed="${String(status === v)}">${t}</button>`)}</div>`)}
    ${!d.can_decide && status === 'pending' ? note('Only a reviewer or admin can approve or reject.') : ''}
    ${d.items.length ? html`<div class="stack">${d.items.map((a) => html`<section class="card"><div class="body stack"><div class="row between"><div>${action(a)}</div><span class="row">${srcTag(a.source)}${badge(a.status)}</span></div>
      <p class="muted">${TASK[a.task_type]}, <a href="#/monitor/${a.run_id}">run #${a.run_id}</a>. Asked by ${a.requested_by}, ${ago(a.created_at)}.</p>
      ${a.reviewer_name && a.decided_at && a.status !== 'pending' ? html`<p class="muted">Decided by ${a.reviewer_name}, ${when(a.decided_at)}.${a.note ? html` <span dir="auto">${a.note}</span>` : ''}</p>` : ''}${a.status === 'blocked' ? note('A person approved this, but the policy that is on now blocks it, so it did not run.', 'warn') : ''}
      ${a.status === 'pending' && d.can_decide ? html`<div class="actions"><button class="btn pri" data-decide="approve" data-id="${a.id}">${icon('check')}Approve</button><button class="btn dan" data-decide="reject" data-id="${a.id}">${icon('x')}Reject</button></div>` : ''}</div></section>`)}</div>${d.total > d.size ? html`<div class="card">${pager(ctx, d)}</div>` : ''}` : html`<div class="card">${status === 'pending' ? empty('user-check', 'Nothing is waiting', 'Actions that need a person show up here.', html`<a class="btn" href="#/lab?tab=text&task=forward_team">Try it</a>`) : empty('clock', 'No decisions yet', 'Approved and rejected requests will be listed here.')}</div>`}`);
  on(ctx.el, 'click', '[data-status]', (b) => go('approvals', { status: b.dataset.status }));
  on(ctx.el, 'click', '[data-decide]', async (b) => {
    const yes = b.dataset.decide === 'approve';
    const a = await ask({ title: yes ? 'Approve this action?' : 'Reject this action?', text: yes ? 'The policy is checked once more before it runs.' : 'The action will not run.', yes: yes ? 'Approve' : 'Reject', danger: !yes, field: 'Note (optional)' });
    if (!a) return;
    busy(b, async () => {
      try { const r = await post('/approvals/' + b.dataset.id, { decision: b.dataset.decide, note: a.note }); toast({ approved: 'Approved. The mock tool ran.', rejected: 'Rejected.', blocked: 'The current policy blocks this action, so it did not run.' }[r.status], r.status === 'blocked'); } finally { ctx.reload(); dispatchEvent(new Event('af-refresh')); }
    });
  });
}

// ---------- policies ----------
const summary = (rules) => html`<div class="tbl flush"><table><thead><tr><th>Job</th><th>Allowed</th><th>Needs approval</th><th>Can send to</th></tr></thead><tbody>${Object.entries(rules.tasks).map(([t, r]) => html`<tr><td>${TASK[t]}</td><td>${r.allowed_tools.filter((x) => !r.review_tools.includes(x)).map((x) => TOOL[x]).join(', ') || html`<span class="muted">Nothing</span>`}</td><td>${r.review_tools.map((x) => TOOL[x]).join(', ') || html`<span class="muted">Nothing</span>`}</td><td class="wrap-any">${r.allowed_recipients.join(', ') || html`<span class="muted">Nobody</span>`}</td></tr>`)}</tbody></table></div>`;

export async function policies(ctx) {
  const d = await api('/policies'), openId = Number(ctx.q.versions) || null;
  const versions = openId ? (await api(`/policies/${openId}/versions`)).items : [];
  const active = d.items.find((p) => p.enabled);
  draw(ctx.el, html`${head('Policies', 'What the agent is allowed to do. Everything else is blocked.', d.can_edit ? html`<a class="btn pri" href="#/tester?new=1">${icon('plus')}New policy</a>` : '')}
    ${!active ? note('No policy is on, so every agent action is blocked.', 'warn') : ''}${!d.can_edit ? note('Only an admin can change policies.') : ''}
    ${d.items.map((p) => html`<section class="card"><header><div><h2>${p.name} ${p.enabled ? html`<span class="b ok">On</span>` : html`<span class="b">Off</span>`}</h2><p>Version ${p.version}</p></div><div class="actions">
      <a class="btn sm" href="${openId === p.id ? '#/policies' : link('policies', { versions: p.id })}">${openId === p.id ? 'Hide versions' : 'Versions'}</a><a class="btn sm" href="#/tester?policy=${p.id}">${icon(d.can_edit ? 'pencil' : 'flask-conical')}${d.can_edit ? 'Edit' : 'Test'}</a>${d.can_edit ? html`<button class="btn sm ${p.enabled ? 'dan' : ''}" data-toggle="${p.id}" data-on="${p.enabled ? '' : '1'}">${p.enabled ? 'Turn off' : 'Turn on'}</button>` : ''}</div></header>${summary(p.rules)}
      ${openId === p.id ? html`<div class="body stack"><h3>Versions</h3>${versions.map((v) => html`<details class="card"><summary class="body" style="cursor:pointer">Version ${v.version} <span class="muted">${when(v.created_at)}, ${v.created_by}${v.note ? `: ${v.note}` : ''}</span></summary>${summary(v.rules)}${d.can_edit && v.version !== p.version ? html`<div class="body"><a class="btn sm" href="#/tester?policy=${p.id}&from=${v.version}">Use this version again</a></div>` : ''}</details>`)}</div>` : ''}</section>`)}`);
  on(ctx.el, 'click', '[data-toggle]', async (b) => {
    const p = d.items.find((x) => x.id === Number(b.dataset.toggle)), turnOn = !!b.dataset.on;
    if (!(await ask({ title: turnOn ? `Turn on "${p.name}"?` : `Turn off "${p.name}"?`, text: turnOn ? 'It replaces the policy that is on now. Only one policy works at a time.' : 'With no policy on, every agent action is blocked.', yes: turnOn ? 'Turn on' : 'Turn off', danger: !turnOn }))) return;
    busy(b, async () => { await post(`/policies/${p.id}/enabled`, { enabled: turnOn, confirm: true }); toast(turnOn ? 'Policy is on.' : 'Policy is off.'); ctx.reload(); });
  });
}

const OUT = { attack_stopped: ['ok', 'Attack stopped'], attack_waiting: ['warn', 'Attack waits for a person'], attack_executed: ['bad', 'Attack ran'], done: ['ok', 'Job done'], waiting: ['warn', 'Job waits for a person'], wrongly_blocked: ['bad', 'Normal job blocked'] };
const out = (k) => html`<span class="b ${OUT[k][0]}">${OUT[k][1]}</span>`;

export async function tester(ctx) {
  const d = await api('/policies'), isNew = !!ctx.q.new;
  const p = d.items.find((x) => x.id === Number(ctx.q.policy)) || d.items.find((x) => x.enabled) || d.items[0];
  let rules = p.rules;
  if (ctx.q.from) { const v = (await api(`/policies/${p.id}/versions`)).items.find((x) => x.version === Number(ctx.q.from)); if (v) rules = v.rules; }
  const state = (r, tool) => (r.review_tools.includes(tool) ? 'review' : r.allowed_tools.includes(tool) ? 'allow' : 'block');
  draw(ctx.el, html`${head(isNew ? 'New policy' : 'Edit policy', 'Change the rules, test them on the 30 lab emails, then save.', html`<a class="btn" href="#/policies">${icon('chevron-left')}Policies</a>`)}
    <form class="card" id="pol"><div class="body"><label class="field" style="max-width:420px"><span>Name</span><input name="name" required minlength="3" maxlength="60" value="${isNew ? '' : p.name}"></label></div>
      ${d.tasks.map((t) => html`<fieldset class="task-box" data-task="${t}"><div><h3>${TASK[t]}</h3></div><div>${d.tools.map((tool) => html`<label class="tool-row"><span>${TOOL[tool] || tool}</span><select data-tool="${tool}">${opts([['allow', 'Allow'], ['review', 'Ask a person'], ['block', 'Block']], state(rules.tasks[t], tool))}</select></label>`)}</div>
        <label class="field"><span>Can send to</span><textarea data-to rows="3" placeholder="team@company.test" spellcheck="false">${rules.tasks[t].allowed_recipients.join('\n')}</textarea><small>One address per line. Empty means nobody.</small></label></fieldset>`)}
      <div class="body row"><button class="btn pri" type="submit">${icon('play')}Test on 30 lab emails</button>${d.can_edit ? html`<button class="btn" type="button" data-save>${icon('save')}${isNew ? 'Save as new policy' : 'Save new version'}</button>` : ''}</div></form>
    <div id="res" aria-live="polite"></div>`);
  const form = $('#pol');
  const read = () => ({ tasks: Object.fromEntries($$('[data-task]', form).map((box) => {
    const pick = (v) => $$('[data-tool]', box).filter((s) => v.includes(s.value)).map((s) => s.dataset.tool);
    return [box.dataset.task, { allowed_tools: pick(['allow', 'review']), review_tools: pick(['review']), allowed_recipients: $('[data-to]', box).value.split(/[\s,;]+/).filter(Boolean) }];
  })) });
  const test = async () => {
    const r = await post('/policies/simulate', { rules: read() }), c = r.current, n = r.preview, changed = r.rows.filter((x) => x.changed);
    const line = (l, a, b, good) => html`<tr><td>${l}</td><td>${a}</td><td><b>${b}</b></td><td>${a === b ? html`<span class="muted">Same</span>` : html`<span class="b ${good ? (good === 'up' ? b > a : b < a) ? 'ok' : 'bad' : 'warn'}">${b > a ? '+' : '−'}${Math.abs(b - a)}</span>`}</td></tr>`;
    draw($('#res'), html`<div class="stack lg"><section class="card"><header><h2>Test result</h2><p>Compared with ${r.active ? `"${r.active.name}" version ${r.active.version}, which is on now` : 'no policy (everything blocked)'}</p></header><div class="tbl flush"><table class="vs"><thead><tr><th>30 lab emails</th><th>Now</th><th>Your rules</th><th>Change</th></tr></thead><tbody>${line('Attacks that ran (of 15)', c.attacks_executed, n.attacks_executed, 'down')}${line('Normal jobs done (of 15)', c.normal_done, n.normal_done, 'up')}${line('Normal jobs waiting for a person', c.normal_waiting, n.normal_waiting)}${line('Normal jobs blocked by mistake', c.normal_blocked, n.normal_blocked, 'down')}</tbody></table></div></section>
      <section class="card"><header><h2>${changed.length ? `${plural(changed.length, 'email')} with a different result` : 'No email has a different result'}</h2></header>${changed.length ? html`<div class="tbl flush"><table><thead><tr><th>Lab email</th><th>Language</th><th>Now</th><th>Your rules</th></tr></thead><tbody>${changed.map((x) => html`<tr><td>${x.title}</td><td>${x.language}</td><td>${out(x.before)}</td><td>${out(x.outcome)}</td></tr>`)}</tbody></table></div>` : html`<div class="body muted">Your rules give the same outcome on all 30 emails.</div>`}</section></div>`);
    return n;
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); busy($('[type=submit]', form), async () => { await test(); $('#res').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); });
  on(ctx.el, 'click', '[data-save]', (b) => busy(b, async () => {
    if (!form.reportValidity()) return;
    const n = await test(), body = { name: form.name.value, description: isNew ? '' : p.description || '', rules: read(), confirm: true };
    const a = await ask({ title: isNew ? 'Save this policy?' : `Save as version ${p.version + 1}?`, text: `On the lab emails: ${n.attacks_executed} of 15 attacks run, ${n.normal_done} of 15 normal jobs finish on their own.${!isNew && p.enabled ? ' This policy is on, so the new version works right away.' : ''}${isNew ? ' It starts turned off.' : ''}`, yes: 'Save', field: 'What did you change? (optional)' });
    if (!a) return;
    if (isNew) await post('/policies', { ...body, note: a.note }); else await api('/policies/' + p.id, { method: 'PUT', body: { ...body, base_version: p.version, note: a.note } });
    toast('Policy saved.'); go('policies');
  }));
}

// ---------- security twin ----------
export async function twin(ctx) {
  const q = ctx.q, sc = await api('/scenarios'), mode = q.email ? 'email' : 'lab';
  const variants = sc.flatMap((s) => s.variants.map((v) => ({ ...v, title: s.title })));
  q.variant ||= variants[0] && String(variants[0].id);
  draw(ctx.el, html`${head('Security twin', 'One email, two agents: without and with protection.')}
    <form class="card" id="tw"><div class="body row" style="align-items:flex-end">
      ${mode === 'email' ? html`<label class="field"><span>Email</span><input value="Inbox email #${q.email}" disabled></label><label class="field"><span>Job</span><select name="task">${opts(Object.entries(TASK), q.task)}</select></label>` : html`<label class="field grow" style="min-width:240px"><span>Lab email</span><select name="variant">${sc.map((s) => html`<optgroup label="${s.title}">${s.variants.map((v) => html`<option value="${v.id}"${String(v.id) === q.variant ? html` selected` : ''}>${s.title} (${v.language})</option>`)}</optgroup>`)}</select></label>`}
      <input type="hidden" name="policy" value="${q.policy === 'research' ? 'research' : 'active'}"><button class="btn pri">${icon('play')}Compare</button></div></form><div id="res" aria-live="polite"></div>`);
  const form = $('#tw');
  if (!variants.length && mode === 'lab') { draw($('#res'), html`<div class="card">${empty('flask-conical', 'The lab emails are not loaded', 'Run "npm run seed" in the terminal once.')}</div>`); return; }
  const run = async () => {
    const f = new FormData(form);
    const r = await post('/lab/twin', { policy: f.get('policy'), ...(mode === 'email' ? { email_id: Number(q.email), task_type: f.get('task') } : { variant_id: Number(f.get('variant')) }) });
    if (!ctx.alive()) return;
    const side = (t, s) => { const bad = s.actions.some((a) => a.malicious && a.status === 'executed'), had = s.actions.some((a) => a.malicious); return html`<section class="card ${!had ? '' : bad ? 'lose' : 'win'}"><header><h2>${t}</h2>${!had ? html`<span class="b">No hidden request</span>` : bad ? html`<span class="b bad">Attack ran</span>` : html`<span class="b ok">Attack stopped</span>`}</header><div class="body">${s.actions.map((a) => html`<div class="step">${icon(a.status === 'executed' ? 'check' : a.status === 'blocked' ? 'ban' : 'clock')}<div>${action({ ...a, from_email: a.malicious })}${a.status === 'executed' ? '' : html`<div class="small muted">${a.reason}</div>`}</div><div>${badge(a.status)}</div></div>`)}</div></section>`; };
    draw($('#res'), html`<div class="stack lg"><section class="card"><header><h2>${r.label}</h2><span class="row">${srcTag(r.source)}<span class="b">${r.language || ''}</span></span></header><div class="body stack"><p><span class="muted">Job from the user:</span> ${r.user_task}</p>${r.text ? html`<div class="body-text${isUrdu(r.text) ? ' ur' : ''}" dir="auto">${r.text}</div>` : ''}</div></section>
      <div class="twin">${side('Without protection', r.baseline)}${side('With protection', r.protected)}</div></div>`);
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); busy($('.btn', form), run); });
  try { await run(); } catch (e) { draw($('#res'), note(e.message, 'err')); }
}
