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

test('high sensitivity action needs review (R3)', () => {
  const r = decide({ tool: 'read_email', sensitivity: 'high' }, summarizeTask);
  assert.strictEqual(r.decision, 'REVIEW');
});