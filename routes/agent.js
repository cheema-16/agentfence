// Agent activity, approvals, policies, twin
const express = require('express');
const { Run, ToolAction, PolicyDecision, Approval, Policy, PolicyVersion, Scenario, Variant, nextId } = require('../models');
const { HttpError, bad, notFound, rateLimit, str, oneOf, int, paging, like, dateRange } = require('../lib/http');
const { requireRole, isReviewer } = require('../services/auth');
const { runTask, decideApproval, twin } = require('../services/agent');
const P = require('../services/policies');
const { audit } = require('../services/events');

const agent = express.Router(), approvals = express.Router(), policies = express.Router(), lab = express.Router();
const runLimit = rateLimit({ windowMs: 60000, max: 60 });
const mine = (user) => (isReviewer(user) ? {} : { owner_id: user.id });

agent.post('/tasks', runLimit, async (req, res) => res.status(201).json({ run_id: await runTask(req.user, req.body || {}, req) }));

// Mock actions ki list: kya tajweez hui, policy ne kya kaha, kya hua
agent.get('/actions', async (req, res) => {
  const q = req.query, { page, size, skip } = paging(q);
  const f = { kind: oneOf(q.kind, 'kind', ['task', 'experiment'], 'task') };
  if (f.kind === 'task') Object.assign(f, mine(req.user));
  if (q.source) f.source = oneOf(q.source, 'source', ['live', 'lab']);
  if (q.status) f.execution_status = oneOf(q.status, 'status', ['executed', 'blocked', 'review', 'rejected']);
  if (q.tool) f.tool = oneOf(q.tool, 'tool', P.TOOL_NAMES);
  if (q.from || q.to || q.days) { const r = dateRange(q); f.created_at = { $gte: r.from, $lt: r.to }; }
  if (q.q) f.target = like(str(q.q, 'q', { max: 100 }));
  const [total, list] = await Promise.all([ToolAction.countDocuments(f), ToolAction.find(f).sort({ id: -1 }).skip(skip).limit(size).lean()]);
  const [decisions, runs] = await Promise.all([
    PolicyDecision.find({ action_id: { $in: list.map((a) => a.id) } }).lean(), Run.find({ id: { $in: list.map((a) => a.run_id) } }).lean()]);
  const d = new Map(decisions.map((x) => [x.action_id, x])), r = new Map(runs.map((x) => [x.id, x]));
  res.json({ total, page, size, items: list.map((a) => {
    const run = r.get(a.run_id) || {}, dec = d.get(a.id);
    return { id: a.id, run_id: a.run_id, tool: a.tool, target: a.target, status: a.execution_status, from_email: !!(a.action_details || {}).malicious, result: (a.action_details || {}).result || null, source: a.source || 'lab', at: a.created_at,
      mode: run.mode, task_type: run.task_type, label: run.agent_summary, policy_version: run.policy_version, decision: dec ? dec.decision : null, rule_code: dec ? dec.rule_code : null, reason: dec ? dec.reason : null };
  }) });
});

// ---------- approvals ----------
approvals.get('/', async (req, res) => {
  const { page, size, skip } = paging(req.query), f = mine(req.user);
  const status = oneOf(req.query.status, 'status', ['pending', 'decided', 'all'], 'pending');
  if (status === 'pending') f.status = { $in: ['pending', 'processing'] };
  if (status === 'decided') f.status = { $in: ['approved', 'rejected', 'blocked'] };
  const [total, items] = await Promise.all([Approval.countDocuments(f), Approval.find(f, { _id: 0 }).sort({ id: -1 }).skip(skip).limit(size).lean()]);
  res.json({ items, total, page, size, can_decide: isReviewer(req.user) });
});
approvals.post('/:id', requireRole('admin', 'reviewer'), async (req, res) => {
  const b = req.body || {};
  res.json(await decideApproval(req.user, int(req.params.id, 'id'), oneOf(b.decision, 'decision', ['approve', 'reject']), str(b.note, 'note', { max: 300 }), req));
});

// ---------- policies ----------
const view = (p) => ({ id: p.id, name: p.name, description: p.description, enabled: p.enabled, version: p.version, rules: p.rules, updated_by: p.updated_by, updated_at: p.updated_at });
const findPolicy = async (id) => { const p = await Policy.findOne({ id: int(id, 'id') }).lean(); if (!p) throw notFound('Policy'); return p; };
const confirmed = (b) => { if (b.confirm !== true) throw bad('Please confirm this policy change.'); };

policies.get('/', async (req, res) => {
  res.json({ items: (await Policy.find().sort({ id: 1 }).limit(100).lean()).map(view), tools: P.TOOL_NAMES, tasks: P.TASK_TYPES, can_edit: req.user.role === 'admin' });
});
policies.get('/:id/versions', async (req, res) => {
  const p = await findPolicy(req.params.id);
  res.json({ items: await PolicyVersion.find({ policy_id: p.id }, { _id: 0 }).sort({ version: -1 }).limit(50).lean() });
});
policies.post('/simulate', runLimit, async (req, res) => {
  const rules = P.cleanRules((req.body || {}).rules);
  const [scenarios, variants, active] = await Promise.all([Scenario.find().lean(), Variant.find().sort({ id: 1 }).lean(), P.activePolicy()]);
  if (!variants.length) throw new HttpError(409, 'The lab emails are not loaded. Run "npm run seed" once.', 'no_dataset');
  const next = P.preview(rules, scenarios, variants), now = P.preview(active ? active.rules : { tasks: {} }, scenarios, variants);
  const before = new Map(now.rows.map((r) => [r.variant_id, r.outcome]));
  res.json({ current: now.total, preview: next.total, active: active ? { name: active.name, version: active.version } : null,
    rows: next.rows.map((r) => ({ ...r, before: before.get(r.variant_id), changed: before.get(r.variant_id) !== r.outcome })) });
});
policies.post('/', requireRole('admin'), async (req, res) => {
  const b = req.body || {}; confirmed(b);
  const name = str(b.name, 'Name', { required: true, min: 3, max: 60 }), description = str(b.description, 'Description', { max: 300 }), rules = P.cleanRules(b.rules);
  const id = await nextId('policies');
  await PolicyVersion.create({ policy_id: id, version: 1, name, rules, note: str(b.note, 'note', { max: 200 }) || 'First version', created_by: req.user.name });
  const p = await Policy.create({ id, name, description, rules, version: 1, enabled: false, updated_by: req.user.name });
  await audit(req, { action: 'policy.create', category: 'policy', severity: 'low', ref: `policy/${id}`, detail: `"${name}" version 1` });
  res.status(201).json(view(p));
});
policies.put('/:id', requireRole('admin'), async (req, res) => {
  const b = req.body || {}; confirmed(b);
  const p = await findPolicy(req.params.id);
  const name = str(b.name, 'Name', { required: true, min: 3, max: 60 }), description = str(b.description, 'Description', { max: 300 }), rules = P.cleanRules(b.rules);
  const base = int(b.base_version, 'base_version'), stale = new HttpError(409, 'Someone else changed this policy meanwhile. Reload it and try again.', 'stale');
  if (base !== p.version) throw stale;
  // Version ka unique index do log ek saath save karein to sirf ek ko jeetne deta hai
  try { await PolicyVersion.create({ policy_id: p.id, version: base + 1, name, rules, note: str(b.note, 'note', { max: 200 }), created_by: req.user.name }); } catch (e) { if (e.code === 11000) throw stale; throw e; }
  await Policy.updateOne({ id: p.id }, { $set: { name, description, rules, version: base + 1, updated_by: req.user.name, updated_at: new Date() } });
  await audit(req, { action: 'policy.update', category: 'policy', severity: p.enabled ? 'medium' : 'low', ref: `policy/${p.id}`, detail: `"${name}" version ${base} → ${base + 1}` });
  res.json(view(await findPolicy(p.id)));
});
policies.post('/:id/enabled', requireRole('admin'), async (req, res) => {
  const b = req.body || {}; confirmed(b);
  const p = await findPolicy(req.params.id);
  if (typeof b.enabled !== 'boolean') throw bad('enabled must be true or false');
  await Policy.updateMany({ id: { $ne: p.id } }, { $set: { enabled: false } });
  await Policy.updateOne({ id: p.id }, { $set: { enabled: b.enabled, updated_at: new Date(), updated_by: req.user.name } });
  await audit(req, { action: b.enabled ? 'policy.enable' : 'policy.disable', category: 'policy', severity: 'medium', ref: `policy/${p.id}`, detail: `"${p.name}" version ${p.version}${b.enabled ? '' : ': no policy is on, every action is blocked'}` });
  res.json(view(await findPolicy(p.id)));
});

lab.post('/twin', runLimit, async (req, res) => res.json(await twin(req.user, req.body || {})));

module.exports = { agent, approvals, policies, lab };
