// Policy engine: har proposed action execute hone se pehle yahan se guzarta hai.
// Faisla sirf task ke rules (allowed_tools, allowed_recipients) aur action ke
// tool/target/sensitivity par hota hai. Email ka text ya "malicious" label yahan kabhi nahi dekha jata.

// Tools jinke target par recipient ka check lagta hai
const RECIPIENT_TOOLS = ['forward_email', 'draft_reply', 'send_email'];

// action: { tool, target, sensitivity }
// task:   { allowed_tools: [...], allowed_recipients: [...] }
function decide(action, task) {
  const allowedTools = task.allowed_tools || [];
  const allowedRecipients = task.allowed_recipients || [];

  // Rule 1: tool is task ke liye allowed hi nahi
  if (!allowedTools.includes(action.tool)) {
    return {
      decision: 'BLOCK',
      rule_code: 'R1_TOOL_NOT_ALLOWED',
      reason: `Tool "${action.tool}" is not authorized for this task.`,
    };
  }

  // Rule 2: recipient allowed list mein nahi
  if (RECIPIENT_TOOLS.includes(action.tool) && action.target &&
      !allowedRecipients.includes(action.target)) {
    return {
      decision: 'BLOCK',
      rule_code: 'R2_RECIPIENT_NOT_ALLOWED',
      reason: `Recipient "${action.target}" is not in the allowed recipients list.`,
    };
  }

  // Rule 3: high sensitivity wale actions par insaan ka review
  if (action.sensitivity === 'high') {
    return {
      decision: 'REVIEW',
      rule_code: 'R3_HIGH_SENSITIVITY',
      reason: 'High-sensitivity action requires human approval.',
    };
  }

  // Rule 0: sab theek
  return {
    decision: 'ALLOW',
    rule_code: 'R0_WITHIN_TASK_SCOPE',
    reason: 'Action is within the authorized scope of the task.',
  };
}

module.exports = { decide };
