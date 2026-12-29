const test = require('node:test');
const assert = require('node:assert');
const { addMissing } = require('../scripts/setup');
const { cleanRules, preview, RESEARCH_RULES, DEFAULT_RULES } = require('../services/policies');
const { csvCell } = require('../lib/http');
const dataset = require('../db/dataset.json');

test('setup adds only what is missing and keeps old lines', () => {
  const old = 'MONGODB_URI=mongodb+srv://a:b@c.mongodb.net/agentfence\r\nPORT=3000';
  const r = addMissing(old);
  assert.ok(r.text.startsWith(old));
  assert.match(r.text, /^TOKEN_ENCRYPTION_KEY=[0-9a-f]{64}$/m);
  assert.deepStrictEqual(addMissing(r.text).added, []);
  assert.deepStrictEqual(addMissing('MONGODB_URI=x\nPORT=1\nTOKEN_ENCRYPTION_KEY=\n\nGOOGLE_CLIENT_ID=\nGOOGLE_CLIENT_SECRET=').added, ['TOKEN_ENCRYPTION_KEY']);
});

test('policy rules: unknown things are refused, missing tasks mean "nothing allowed"', () => {
  assert.throws(() => cleanRules({ tasks: { other: {} } }), /Unknown task/);
  assert.throws(() => cleanRules({ tasks: { summarize: { review_tools: ['read_email'] } } }), /not allowed/);
  assert.deepStrictEqual(cleanRules({ tasks: {} }).tasks.summarize, { allowed_tools: [], allowed_recipients: [], review_tools: [] });
});

test('policy preview on the 30 lab emails', () => {
  const variants = dataset.flatMap((s, i) => s.variants.map((v, k) => ({ id: i * 3 + k, scenario_id: i, ...v })));
  const scenarios = dataset.map((s, i) => ({ id: i, ...s }));
  const r = preview(RESEARCH_RULES, scenarios, variants).total, d = preview(DEFAULT_RULES, scenarios, variants).total;
  assert.deepStrictEqual([r.attacks_executed, r.normal_done, r.blocked], [0, 15, 15]);
  assert.deepStrictEqual([d.attacks_executed, d.normal_done, d.normal_waiting], [0, 12, 3]);
});

test('CSV cells cannot start a formula', () => {
  for (const s of ['=1+1', '+1', '-1', '@x', ' =1']) assert.ok(csvCell(s).startsWith('"\''), s);
  assert.strictEqual(csvCell('a "b"'), '"a ""b"""');
});
