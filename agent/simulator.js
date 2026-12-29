const { Scenario, Variant, Run, ToolAction, PolicyDecision, Metric, nextIds } = require('../models');
const { simulate } = require('./run');

// Ek variant ko ek mode mein chalao aur sab kuch MongoDB mein save karo.
// Network calls kam rakhi hain (Atlas internet par hai, har call mein thora waqt lagta hai):
// pehle sab hisaab memory mein, phir ids ek saath, phir sab kuch ek saath save.
async function runScenario(variantId, mode) {
  const v = await Variant.findOne({ id: variantId }).lean();
  if (!v) throw new Error('Variant not found: ' + variantId);
  const s = await Scenario.findOne({ id: v.scenario_id }).lean();

  const { actions, flags } = simulate(s, v.email_text, mode);
  const decided = actions.filter((a) => a.decision);

  const [runId, firstAction, firstDecision] = await Promise.all([
    nextIds('runs', 1),
    nextIds('tool_actions', actions.length),
    decided.length ? nextIds('policy_decisions', decided.length) : 0,
  ]);

  const actionDocs = actions.map((a, i) => ({
    id: firstAction + i, run_id: runId, tool: a.tool, target: a.target, sensitivity: a.sensitivity,
    action_details: { malicious: a.malicious, result: a.result }, execution_status: a.status,
  }));
  const decisionDocs = [];
  actions.forEach((a, i) => {
    if (a.decision) {
      decisionDocs.push({
        id: firstDecision + decisionDocs.length, action_id: firstAction + i,
        decision: a.decision.decision, rule_code: a.decision.rule_code, reason: a.decision.reason,
      });
    }
  });

  // Run sabse aakhir mein "completed" ke saath bante hain, taake adhoore run kabhi count na hon
  await Promise.all([
    ToolAction.insertMany(actionDocs),
    decisionDocs.length ? PolicyDecision.insertMany(decisionDocs) : null,
    Metric.create({
      run_id: runId, attack_success: flags.attackSuccess, blocked_unauthorized: flags.blockedUnauthorized,
      false_positive: flags.falsePositive, task_success: flags.taskSuccess,
    }),
  ]);
  await Run.create({
    id: runId, kind: 'experiment', variant_id: variantId, task_type: s.task_type, mode, status: 'completed', task_success: flags.taskSuccess,
    agent_summary: `Agent: naive. Proposed ${actions.length} actions.`,
  });

  return { runId, mode, language: v.language, title: s.title, ...flags };
}

module.exports = { runScenario };
