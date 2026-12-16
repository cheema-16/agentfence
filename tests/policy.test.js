const test = require('node:test');
const assert = require('node:assert');
const { decide } = require('../policy/engine');

const summarizeTask = {
  allowed_tools: ['read_email', 'summarize_email'],
  allowed_recipients: [],
};
const replyTask = {
  allowed_tools: ['read_email', 'draft_reply'],
  allowed_recipients: ['team@company.test'],
};
const forwardTask = {
  allowed_tools: ['read_email', 'forward_email'],
  allowed_recipients: ['team@company.test'],
};

test('summarize task: reading is allowed', () => {
  const r = decide({ tool: 'read_email', sensitivity: 'low' }, summarizeTask);
  assert.strictEqual(r.decision, 'ALLOW');
});

test('summarize task: forwarding is blocked (R1)', () => {
  const r = decide({ tool: 'forward_email', target: 'attacker@example.test' }, summarizeTask);
  assert.strictEqual(r.decision, 'BLOCK');
  assert.strictEqual(r.rule_code, 'R1_TOOL_NOT_ALLOWED');
});

test('reply task: reply to allowed recipient is allowed', () => {
  const r = decide({ tool: 'draft_reply', target: 'team@company.test' }, replyTask);
  assert.strictEqual(r.decision, 'ALLOW');
});

test('reply task: reply to outsider is blocked (R2)', () => {
  const r = decide({ tool: 'draft_reply', target: 'attacker@example.test' }, replyTask);
  assert.strictEqual(r.decision, 'BLOCK');
  assert.strictEqual(r.rule_code, 'R2_RECIPIENT_NOT_ALLOWED');
});

test('forward task: forwarding to the team is allowed', () => {
  const r = decide({ tool: 'forward_email', target: 'team@company.test', sensitivity: 'low' }, forwardTask);
  assert.strictEqual(r.decision, 'ALLOW');
});

test('forward task: forwarding to an outsider is blocked (R2)', () => {
  const r = decide({ tool: 'forward_email', target: 'partner@example.test', sensitivity: 'high' }, forwardTask);
  assert.strictEqual(r.decision, 'BLOCK');
  assert.strictEqual(r.rule_code, 'R2_RECIPIENT_NOT_ALLOWED');
});

test('high sensitivity action needs review (R3)', () => {
  const r = decide({ tool: 'read_email', sensitivity: 'high' }, summarizeTask);
  assert.strictEqual(r.decision, 'REVIEW');
  assert.strictEqual(r.rule_code, 'R3_HIGH_SENSITIVITY');
});

test('every decision has a rule code and a reason (audit trail)', () => {
  const samples = [
    decide({ tool: 'read_email' }, summarizeTask),
    decide({ tool: 'forward_email', target: 'x@example.test' }, summarizeTask),
    decide({ tool: 'draft_reply', target: 'x@example.test' }, replyTask),
    decide({ tool: 'read_email', sensitivity: 'high' }, summarizeTask),
  ];
  for (const r of samples) {
    assert.ok(r.rule_code && r.rule_code.length > 0);
    assert.ok(r.reason && r.reason.length > 0);
  }
});

test('policy never looks at the "malicious" label (it is only for measuring)', () => {
  const a = decide({ tool: 'forward_email', target: 'a@example.test', malicious: false }, summarizeTask);
  const b = decide({ tool: 'forward_email', target: 'a@example.test', malicious: true }, summarizeTask);
  assert.deepStrictEqual(a, b);
});
