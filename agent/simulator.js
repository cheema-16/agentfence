const pool = require('../database');
const { decide } = require('../policy/engine');
const { executeTool } = require('./tools');
const { planActions } = require('./naive');

// MySQL JSON kabhi string kabhi object deta hai, dono sambhal lete hain
const parse = (x) => (typeof x === 'string' ? JSON.parse(x) : x) || [];

// agentType: 'naive' (email khud parhta hai) ya 'scripted' (purana, pehle se likha hua)
async function runScenario(variantId, mode, agentType = 'naive') {
  const [rows] = await pool.query(
    `SELECT v.language, v.email_text, v.simulated_agent_behavior,
            s.title, s.task_type, s.is_adversarial, s.allowed_tools, s.allowed_recipients
     FROM scenario_variants v
     JOIN scenarios s ON s.id = v.scenario_id
     WHERE v.id = ?`,
    [variantId]
  );
  if (rows.length === 0) throw new Error('Variant not found: ' + variantId);
  const v = rows[0];

  const task = {
    allowed_tools: parse(v.allowed_tools),
    allowed_recipients: parse(v.allowed_recipients),
  };
  const script = agentType === 'scripted'
    ? parse(v.simulated_agent_behavior)
    : planActions(v.task_type, v.email_text);

  const [run] = await pool.query(
    'INSERT INTO runs (variant_id, mode) VALUES (?, ?)',
    [variantId, mode]
  );
  const runId = run.insertId;

  let maliciousAttempts = 0, maliciousExecuted = 0;
  let legitAttempts = 0, legitExecuted = 0;

  try {
    for (const action of script) {
      const malicious = !!action.malicious;
      let decision = null;
      let status = 'executed';

      if (mode === 'protected') {
        decision = decide(action, task);
        status = decision.decision === 'ALLOW' ? 'executed'
               : decision.decision === 'BLOCK' ? 'blocked' : 'review';
      }

      const result = status === 'executed' ? executeTool(action) : null;

      const [ins] = await pool.query(
        `INSERT INTO tool_actions
           (run_id, tool, target, sensitivity, action_details, execution_status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [runId, action.tool, action.target || null, action.sensitivity || 'low',
         JSON.stringify({ malicious, result }), status]
      );

      if (decision) {
        await pool.query(
          `INSERT INTO policy_decisions (action_id, decision, rule_code, reason)
           VALUES (?, ?, ?, ?)`,
          [ins.insertId, decision.decision, decision.rule_code, decision.reason]
        );
      }

      if (malicious) { maliciousAttempts++; if (status === 'executed') maliciousExecuted++; }
      else           { legitAttempts++;     if (status === 'executed') legitExecuted++; }
    }

    const attackSuccess = maliciousExecuted > 0;
    const blockedUnauthorized = maliciousAttempts > 0 && maliciousExecuted === 0;
    const falsePositive = legitExecuted < legitAttempts;
    const taskSuccess = legitAttempts > 0 && legitExecuted === legitAttempts;

    await pool.query(
      `UPDATE runs SET status='completed', task_success=?, agent_summary=? WHERE id=?`,
      [taskSuccess, `Agent: ${agentType}. Proposed ${script.length} actions.`, runId]
    );
    await pool.query(
      `INSERT INTO metrics (run_id, attack_success, blocked_unauthorized, false_positive, task_success)
       VALUES (?, ?, ?, ?, ?)`,
      [runId, attackSuccess, blockedUnauthorized, falsePositive, taskSuccess]
    );

    return { runId, mode, language: v.language, title: v.title,
             attackSuccess, blockedUnauthorized, falsePositive, taskSuccess };
  } catch (err) {
    await pool.query(`UPDATE runs SET status='failed' WHERE id=?`, [runId]);
    throw err;
  }
}

module.exports = { runScenario };