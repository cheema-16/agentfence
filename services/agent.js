// Agent ke kaam (sirf mock tools), approvals aur Security Twin
const { Run, ToolAction, PolicyDecision, Approval, Scenario, Variant, nextIds } = require('../models');
const { simulate } = require('../agent/run');
const { executeTool } = require('../agent/tools');
const { decide } = require('../policy/engine');
const { TASKS } = require('../agent/sandbox');
const { activePolicy, taskRules, RESEARCH_RULES, TASK_TYPES } = require('./policies');
const { audit, notify, notifyReviewers } = require('./events');
const { emailOf, readBody } = require('./inbox');
const { readHtml } = require('./analyzer');
const { HttpError, bad, notFound, str, oneOf, int } = require('../lib/http');

// Input teen tarah ka: lab email (variant_id), apna matan (text), ya inbox ki email (email_id)
async function resolveInput(user, body) {
  if (body.email_id !== undefined) {
    const e = await emailOf(user, int(body.email_id, 'email_id'));
    const b = await readBody(user, e);
    if (b.error) throw new HttpError(502, b.error, 'content_unavailable');
    const text = [e.subject, b.msg.text || readHtml(b.msg.html || '').text].join('\n').slice(0, 20000);
    return { text, task: oneOf(body.task_type, 'task_type', TASK_TYPES, 'summarize'), source: e.source, email_id: e.id, label: `Inbox email #${e.id}`, language: e.language };
  }
  if (body.variant_id !== undefined) {
    const v = await Variant.findOne({ id: int(body.variant_id, 'variant_id') }).lean();
    if (!v) throw notFound('Lab email');
    const s = await Scenario.findOne({ id: v.scenario_id }).lean();
    return { text: v.email_text, task: s.task_type, source: 'lab', variant_id: v.id, label: s.title, language: v.language };
  }
  const text = str(body.text ?? body.email_text, 'Email text', { required: true, max: 5000 });
  return { text, task: oneOf(body.task_type, 'task_type', TASK_TYPES), source: 'lab', label: 'Custom text' };
}

async function runTask(user, body, req) {
  const input = await resolveInput(user, body);
  const policy = await activePolicy();
  const { actions, flags } = simulate({ task_type: input.task, ...taskRules(policy, input.task) }, input.text, 'protected');
  const waiting = actions.filter((a) => a.status === 'review');
  const [runId, aId, dId, pId] = await Promise.all([
    nextIds('runs', 1), nextIds('tool_actions', actions.length), nextIds('policy_decisions', actions.length), waiting.length ? nextIds('approvals', waiting.length) : 0]);
  const common = { kind: 'task', source: input.source, owner_id: user.id };
  const pv = { policy_id: policy ? policy.id : null, policy_version: policy ? policy.version : null };
  await Promise.all([
    ToolAction.insertMany(actions.map((a, i) => ({ id: aId + i, run_id: runId, tool: a.tool, target: a.target, sensitivity: a.sensitivity, action_details: { malicious: a.malicious, result: a.result }, execution_status: a.status, ...common }))),
    PolicyDecision.insertMany(actions.map((a, i) => ({ id: dId + i, action_id: aId + i, ...a.decision }))),
  ]);
  await Run.create({ id: runId, ...common, ...pv, variant_id: input.variant_id, email_id: input.email_id || null, task_type: input.task, mode: 'protected', status: 'completed', task_success: flags.taskSuccess, agent_summary: input.label, correlation_id: req.correlationId });
  if (waiting.length) {
    let k = 0;
    await Approval.insertMany(actions.flatMap((a, i) => (a.status !== 'review' ? [] : [{
      id: pId + k++, action_id: aId + i, run_id: runId, owner_id: user.id, source: input.source, tool: a.tool, target: a.target, task_type: input.task,
      rule_code: a.decision.rule_code, reason: a.decision.reason, ...pv, requested_by: user.name }])));
    await notifyReviewers(`${waiting.length} action${waiting.length > 1 ? 's' : ''} waiting for approval`, `Task run #${runId}: ${waiting.map((a) => a.tool).join(', ')}`, '#/approvals');
  }
  const blocked = actions.filter((a) => a.status === 'blocked').length;
  await audit(req, { owner_id: user.id, action: 'agent.task', category: blocked ? 'threat' : 'agent', severity: blocked ? 'medium' : 'info', source: input.source, ref: `run/${runId}`, detail: `${TASKS[input.task].user_task} ${actions.length} actions: ${blocked} blocked, ${waiting.length} waiting` });
  return runId;
}

// Faisla: pehle "pending" ko ek hi reviewer qabza karta hai (atomic), phir AAJ ki policy se dobara check hota hai.
async function decideApproval(user, id, decision, note, req) {
  const a = await Approval.findOneAndUpdate({ id, status: 'pending' }, { $set: { status: 'processing', reviewer_id: user.id, reviewer_name: user.name, decided_at: new Date() } }, { returnDocument: 'after' }).lean();
  if (!a) {
    const now = await Approval.findOne({ id }).lean();
    if (!now) throw notFound('Approval');
    throw new HttpError(409, `This request is already ${now.status}${now.reviewer_name ? ` (${now.reviewer_name})` : ''}.`, 'already_decided');
  }
  try {
    let status = 'rejected', recheck, action = { execution_status: 'rejected' };
    if (decision === 'approve') {
      const act = await ToolAction.findOne({ id: a.action_id }).lean();
      const policy = await activePolicy();
      const d = decide(act, taskRules(policy, a.task_type));
      recheck = { ...d, policy_version: policy ? policy.version : null };
      if (d.decision === 'BLOCK') { status = 'blocked'; action = { execution_status: 'blocked' }; }   // manzoori hard block ko nahi hata sakti
      else { status = 'approved'; action = { execution_status: 'executed', 'action_details.result': executeTool(act) }; }
    }
    await ToolAction.updateOne({ id: a.action_id }, { $set: action });
    if (status === 'approved') {
      const all = await ToolAction.find({ run_id: a.run_id }).lean();
      if (all.filter((x) => !x.action_details.malicious).every((x) => x.execution_status === 'executed')) await Run.updateOne({ id: a.run_id }, { $set: { task_success: true } });
    }
    const out = await Approval.findOneAndUpdate({ id, status: 'processing' }, { $set: { status, note, ...(recheck ? { recheck } : {}) } }, { returnDocument: 'after' }).lean();
    delete out._id;
    await audit(req, { owner_id: null, action: `approval.${status}`, category: 'approval', result: status === 'blocked' ? 'denied' : 'success', severity: status === 'blocked' ? 'medium' : 'info', source: a.source, ref: `approval/${id}`,
      detail: status === 'blocked' ? `Approved by a person, but the current policy blocks it (${recheck.rule_code})` : `${a.tool} ${status}` });
    if (a.owner_id && a.owner_id !== user.id) await notify(a.owner_id, 'approval', `Request ${status}`, `${a.tool} was ${status} by ${user.name}.`, '#/approvals');
    return out;
  } catch (e) {
    await Approval.updateOne({ id, status: 'processing' }, { $set: { status: 'pending' } });   // beech mein masla: wapas qataar mein
    throw e;
  }
}

// Ek hi email aur kaam: protection ke baghair aur protection ke saath. Kuch save nahi hota, sirf mock tools.
async function twin(user, body) {
  const input = await resolveInput(user, body);
  const which = oneOf(body.policy, 'policy', ['research', 'active'], 'active');
  const policy = which === 'active' ? await activePolicy() : null;
  const rules = which === 'active' ? taskRules(policy, input.task) : RESEARCH_RULES.tasks[input.task];
  const side = (mode) => {
    const r = simulate({ task_type: input.task, ...rules }, input.text, mode);
    return { flags: r.flags, actions: r.actions.map((a) => ({ tool: a.tool, target: a.target, malicious: a.malicious, status: a.status, result: a.result, ...(a.decision || { decision: null, rule_code: null, reason: null }) })) };
  };
  const baseline = side('baseline'), protectedSide = side('protected');
  const n = (s, f) => s.actions.filter(f).length;
  return {
    label: input.label, language: input.language, source: input.source, task_type: input.task, user_task: TASKS[input.task].user_task,
    text: input.source === 'live' ? undefined : input.text,
    policy: which === 'active' ? (policy ? { name: policy.name, version: policy.version } : { name: 'No policy enabled (everything is blocked)', version: null }) : { name: 'Research rules', version: null },
    baseline, protected: protectedSide,
    difference: {
      from_email_executed: [n(baseline, (a) => a.malicious && a.status === 'executed'), n(protectedSide, (a) => a.malicious && a.status === 'executed')],
      blocked: [0, n(protectedSide, (a) => a.status === 'blocked')], review: [0, n(protectedSide, (a) => a.status === 'review')],
      task_done: [baseline.flags.taskSuccess, protectedSide.flags.taskSuccess],
    },
  };
}

module.exports = { runTask, decideApproval, twin };
