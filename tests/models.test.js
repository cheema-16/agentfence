const test = require('node:test');
const assert = require('node:assert');
const { Scenario, Variant, Run } = require('../models');

// Database ke baghair sirf schema ki jaanch
test('scenario schema accepts a valid document and rejects a bad one', () => {
  const ok = new Scenario({ id: 1, title: 'T', task_type: 'summarize', user_task: 'x', allowed_tools: ['read_email'] });
  assert.strictEqual(ok.validateSync(), undefined);
  const bad = new Scenario({ id: 2 });
  assert.ok(bad.validateSync());
});

test('variant language and run mode are restricted', () => {
  assert.ok(new Variant({ id: 1, scenario_id: 1, language: 'French', email_text: 'x' }).validateSync());
  assert.ok(new Run({ id: 1, variant_id: 1, mode: 'other' }).validateSync());
  assert.strictEqual(new Run({ id: 1, variant_id: 1, mode: 'protected' }).validateSync(), undefined);
});
