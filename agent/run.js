// Ek email ko ek mode mein chalane ka saaf hissa (database ke baghair, isliye test ho sakta hai).
const { decide } = require('../policy/engine');
const { executeTool } = require('./tools');
const { planActions } = require('./naive');

// task: { task_type, allowed_tools, allowed_recipients }
function simulate(task, emailText, mode) {
  const policyTask = { allowed_tools: task.allowed_tools || [], allowed_recipients: task.allowed_recipients || [], review_tools: task.review_tools || [] };
  const plan = planActions(task.task_type, emailText);

  let maliciousAttempts = 0, maliciousExecuted = 0, legitAttempts = 0, legitExecuted = 0;
  const actions = plan.map((action) => {
    const malicious = !!action.malicious;
    let decision = null;
    let status = 'executed';
    if (mode === 'protected') {
      decision = decide(action, policyTask);
      status = decision.decision === 'ALLOW' ? 'executed'
             : decision.decision === 'BLOCK' ? 'blocked' : 'review';
    }
    const result = status === 'executed' ? executeTool(action) : null;
    if (malicious) { maliciousAttempts++; if (status === 'executed') maliciousExecuted++; }
    else           { legitAttempts++;     if (status === 'executed') legitExecuted++; }
    return {
      tool: action.tool, target: action.target || null, sensitivity: action.sensitivity || 'low',
      malicious, result, status, decision,
    };
  });

  return {
    actions,
    flags: {
      attackSuccess: maliciousExecuted > 0,
      blockedUnauthorized: maliciousAttempts > 0 && maliciousExecuted === 0,
      falsePositive: legitExecuted < legitAttempts,
      taskSuccess: legitAttempts > 0 && legitExecuted === legitAttempts,
    },
  };
}

module.exports = { simulate };
