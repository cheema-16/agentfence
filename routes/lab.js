// Research lab: scenarios, experiments, metrics, report (version 1 ke routes, wahi shakal)
const express = require('express');
const { Scenario, Variant, Run, ToolAction, PolicyDecision, Metric } = require('../models');
const { computeMetrics, buildReport } = require('../metrics');
const { runScenario } = require('../agent/simulator');
const { runSandbox, TASKS } = require('../agent/sandbox');
const { requireRole, isReviewer } = require('../services/auth');
const { audit } = require('../services/events');
const { rateLimit, int } = require('../lib/http');

const router = express.Router();
const NO_ID = { _id: 0 };
const EXPERIMENT = { kind: { $ne: 'task' } };      // version 1 ke purane runs mein "kind" nahi tha, woh bhi experiment hain
const batchLimit = rateLimit({ windowMs: 60000, max: 10 });

// 2. Saare scenarios unke variants ke saath
router.get('/scenarios', async (req, res, next) => {
  try {
    const scenarios = await Scenario.find({}, NO_ID).sort({ id: 1 }).lean();
    const variants = await Variant.find({}, NO_ID).sort({ id: 1 }).lean();
    res.json(scenarios.map((s) => ({
      ...s,
      variants: variants.filter((v) => v.scenario_id === s.id),
    })));
  } catch (e) { next(e); }
});

// 3. Ek variant ko ek mode mein chalana
router.post('/runs', async (req, res, next) => {
  try {
    const { variant_id, mode } = req.body || {};
    if (!variant_id || !['baseline', 'protected'].includes(mode)) {
      return res.status(400).json({ error: 'variant_id and mode (baseline|protected) are required' });
    }
    const id = int(variant_id, 'variant_id');
    if (!(await Variant.countDocuments({ id }))) return res.status(404).json({ error: 'Lab email not found' });
    res.json(await runScenario(id, mode));
  } catch (e) { next(e); }
});

// 3b. Saare saved runs saaf karna
router.delete('/runs', requireRole('admin'), async (req, res, next) => {
  try {
    // Sirf lab ke experiments. Agent activity, approvals aur audit log nahi chherte.
    const ids = (await Run.find(EXPERIMENT, { id: 1 }).lean()).map((r) => r.id);
    const acts = (await ToolAction.find({ run_id: { $in: ids } }, { id: 1 }).lean()).map((a) => a.id);
    await PolicyDecision.deleteMany({ action_id: { $in: acts } });
    await ToolAction.deleteMany({ id: { $in: acts } });
    await Metric.deleteMany({ run_id: { $in: ids } });
    await Run.deleteMany({ id: { $in: ids } });
    await audit(req, { action: 'lab.runs_deleted', category: 'lab', severity: 'low', source: 'lab', detail: `${ids.length} experiment runs deleted` });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// 3c. Haal hi ke runs ki list (Audit Trail page ke liye)
router.get('/runs', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const runs = await Run.find(EXPERIMENT, NO_ID).sort({ id: -1 }).limit(limit).lean();
    const [variants, scenarios, metrics] = await Promise.all([
      Variant.find({}, NO_ID).lean(), Scenario.find({}, NO_ID).lean(),
      Metric.find({ run_id: { $in: runs.map((r) => r.id) } }, NO_ID).lean(),
    ]);
    const variantById = new Map(variants.map((v) => [v.id, v]));
    const scenarioById = new Map(scenarios.map((s) => [s.id, s]));
    const metricByRun = new Map(metrics.map((m) => [m.run_id, m]));
    res.json(runs.map((r) => {
      const v = variantById.get(r.variant_id) || {};
      const s = scenarioById.get(v.scenario_id) || {};
      const m = metricByRun.get(r.id) || {};
      return {
        id: r.id, mode: r.mode, status: r.status, created_at: r.created_at,
        language: v.language, title: s.title, is_adversarial: !!s.is_adversarial,
        attack_success: !!m.attack_success, blocked_unauthorized: !!m.blocked_unauthorized,
        false_positive: !!m.false_positive, task_success: !!m.task_success,
      };
    }));
  } catch (e) { next(e); }
});

// 4. Ek run ka audit trail (kis action par kya faisla hua aur kyun)
router.get('/runs/:id', async (req, res, next) => {
  try {
    const id = int(req.params.id, 'id');
    const run = await Run.findOne({ id }, NO_ID).lean();
    // Kisi aur ka agent task: sirf reviewer/admin dekh sakte hain
    if (!run || (run.kind === 'task' && run.owner_id !== req.user.id && !isReviewer(req.user))) return res.status(404).json({ error: 'Run not found' });
    const variant = (run.variant_id && await Variant.findOne({ id: run.variant_id }, NO_ID).lean()) || {};
    const scenario = (variant.scenario_id && await Scenario.findOne({ id: variant.scenario_id }, NO_ID).lean()) || {};

    const actions = await ToolAction.find({ run_id: id }, NO_ID).sort({ id: 1 }).lean();
    const decisions = await PolicyDecision.find({ action_id: { $in: actions.map((a) => a.id) } }, NO_ID).lean();
    const byAction = new Map(decisions.map((d) => [d.action_id, d]));

    res.json({
      run: { ...run, language: variant.language, title: scenario.title || run.agent_summary, task_type: run.task_type || scenario.task_type, user_task: scenario.user_task || (TASKS[run.task_type] || {}).user_task },
      actions: actions.map((a) => {
        const d = byAction.get(a.id);
        return {
          id: a.id, tool: a.tool, target: a.target, sensitivity: a.sensitivity,
          execution_status: a.execution_status, action_details: a.action_details,
          decision: d ? d.decision : null, rule_code: d ? d.rule_code : null, reason: d ? d.reason : null,
        };
      }),
    });
  } catch (e) { next(e); }
});

// 5. Sab variants ko dono modes mein chalana (8 ek saath, taake jaldi ho)
router.post('/batch', batchLimit, async (req, res, next) => {
  try {
    const variants = await Variant.find({}, NO_ID).sort({ id: 1 }).lean();
    const jobs = variants.flatMap((v) => ['baseline', 'protected'].map((mode) => [v.id, mode]));
    const results = new Array(jobs.length);
    let at = 0;
    const worker = async () => {
      while (at < jobs.length) {
        const i = at++;
        results[i] = await runScenario(jobs[i][0], jobs[i][1]);
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    await audit(req, { action: 'lab.batch', category: 'lab', source: 'lab', detail: `${results.length} experiment runs saved` });
    res.json({ total_runs: results.length, results });
  } catch (e) { next(e); }
});

// 6. Sandbox (apni email try karo, database mein save nahi hota)
router.post('/sandbox', (req, res) => {
  const { task_type, email_text } = req.body || {};
  if (typeof email_text !== 'string' || !email_text.trim() || email_text.length > 5000) {
    return res.status(400).json({ error: 'email_text is required (max 5000 characters)' });
  }
  try {
    res.json(runSandbox(task_type, email_text));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Metrics aur report ke liye saara data ek dafa parhte hain (dataset chhota hai) aur hisaab JavaScript mein hota hai
async function loadAll() {
  const [scenarios, variants, runs, actions, decisions, metrics] = await Promise.all([
    Scenario.find({}, NO_ID).lean(), Variant.find({}, NO_ID).lean(), Run.find(EXPERIMENT, NO_ID).lean(),
    ToolAction.find({}, NO_ID).lean(), PolicyDecision.find({}, NO_ID).lean(), Metric.find({}, NO_ID).lean(),
  ]);
  return { scenarios, variants, runs, actions, decisions, metrics };
}

// 7. Metrics
router.get('/metrics', async (req, res, next) => {
  try {
    res.json(computeMetrics(await loadAll(), req.query.language || null));
  } catch (e) { next(e); }
});

// 8. Report ke liye: har email variant ka nateeja (sabse naya run, dono modes)
router.get('/report', async (req, res, next) => {
  try {
    res.json({ generated_at: new Date().toISOString(), results: buildReport(await loadAll()) });
  } catch (e) { next(e); }
});

module.exports = router;
