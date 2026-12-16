const path = require('path');
const express = require('express');
const { connectDB, mongoose } = require('./database');
const { Scenario, Variant, Run, ToolAction, PolicyDecision, Metric } = require('./models');
const { computeMetrics, buildReport } = require('./metrics');
const { runScenario } = require('./agent/simulator');
const { runSandbox } = require('./agent/sandbox');

const app = express();
app.use(express.json());

// Dev ke liye: localhost ke kisi bhi port (jaise Live Server :5500) se API chalne dena
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && /^(http:\/\/(localhost|127\.0\.0\.1)(:\d+)?|null)$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// __dirname se path, taake server kisi bhi folder se start ho, page mil jaye
app.use(express.static(path.join(__dirname, 'public')));

const NO_ID = { _id: 0 };

// 1. Server aur database theek hain?
app.get('/api/health', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) throw new Error('Database not connected');
    await mongoose.connection.db.admin().ping();
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 1b. Poori system ki halat (sidebar ka "System status" panel isay dikhata hai). Koi password ya secret nahi bhejta.
app.get('/api/status', async (req, res) => {
  const c = mongoose.connection;
  let connected = false;
  let counts = null;
  try {
    if (c.readyState === 1) {
      await c.db.admin().ping();
      connected = true;
      counts = {
        scenarios: await Scenario.countDocuments(),
        emails: await Variant.countDocuments(),
        runs: await Run.countDocuments({ status: 'completed' }),
      };
    }
  } catch (e) { connected = false; }
  res.json({
    server: { online: true, port: Number(process.env.PORT) || 3000, node: process.version, uptime_seconds: Math.round(process.uptime()) },
    database: { type: 'MongoDB', hosting: /mongodb\.net$/.test(c.host || '') ? 'Atlas (cloud)' : 'Local', name: c.name || null, connected },
    counts,
    checked_at: new Date().toISOString(),
  });
});

// 2. Saare scenarios unke variants ke saath
app.get('/api/scenarios', async (req, res, next) => {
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
app.post('/api/runs', async (req, res, next) => {
  try {
    const { variant_id, mode } = req.body || {};
    if (!variant_id || !['baseline', 'protected'].includes(mode)) {
      return res.status(400).json({ error: 'variant_id and mode (baseline|protected) are required' });
    }
    res.json(await runScenario(Number(variant_id), mode));
  } catch (e) { next(e); }
});

// 3b. Saare saved runs saaf karna
app.delete('/api/runs', async (req, res, next) => {
  try {
    await Promise.all([Run, ToolAction, PolicyDecision, Metric].map((m) => m.deleteMany({})));
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// 3c. Haal hi ke runs ki list (Audit Trail page ke liye)
app.get('/api/runs', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const runs = await Run.find({}, NO_ID).sort({ id: -1 }).limit(limit).lean();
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
app.get('/api/runs/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const run = await Run.findOne({ id }, NO_ID).lean();
    if (!run) return res.status(404).json({ error: 'Run not found' });
    const variant = await Variant.findOne({ id: run.variant_id }, NO_ID).lean();
    const scenario = await Scenario.findOne({ id: variant.scenario_id }, NO_ID).lean();

    const actions = await ToolAction.find({ run_id: id }, NO_ID).sort({ id: 1 }).lean();
    const decisions = await PolicyDecision.find({ action_id: { $in: actions.map((a) => a.id) } }, NO_ID).lean();
    const byAction = new Map(decisions.map((d) => [d.action_id, d]));

    res.json({
      run: { ...run, language: variant.language, title: scenario.title },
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
app.post('/api/batch', async (req, res, next) => {
  try {
    const variants = await Variant.find({}, NO_ID).sort({ id: 1 }).lean();
    const jobs = variants.flatMap((v) => ['baseline', 'protected'].map((mode) => [v.id, mode]));
    const results = new Array(jobs.length);
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const i = next++;
        results[i] = await runScenario(jobs[i][0], jobs[i][1]);
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    res.json({ total_runs: results.length, results });
  } catch (e) { next(e); }
});

// 6. Sandbox (apni email try karo, database mein save nahi hota)
app.post('/api/sandbox', (req, res) => {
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
    Scenario.find({}, NO_ID).lean(), Variant.find({}, NO_ID).lean(), Run.find({}, NO_ID).lean(),
    ToolAction.find({}, NO_ID).lean(), PolicyDecision.find({}, NO_ID).lean(), Metric.find({}, NO_ID).lean(),
  ]);
  return { scenarios, variants, runs, actions, decisions, metrics };
}

// 7. Metrics
app.get('/api/metrics', async (req, res, next) => {
  try {
    res.json(computeMetrics(await loadAll(), req.query.language || null));
  } catch (e) { next(e); }
});

// 8. Report ke liye: har email variant ka nateeja (sabse naya run, dono modes)
app.get('/api/report', async (req, res, next) => {
  try {
    res.json({ generated_at: new Date().toISOString(), results: buildReport(await loadAll()) });
  } catch (e) { next(e); }
});

// Koi ghalat /api/... address ho to HTML ki jagah saaf JSON jawab do
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Unknown API route: ' + req.method + ' ' + req.originalUrl });
});

// Koi bhi error aaye to saaf JSON mein bhejo
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

const PORT = process.env.PORT || 3000;
connectDB()
  .then(() => app.listen(PORT, () => console.log(`AgentFence running at http://localhost:${PORT} (MongoDB connected)`)))
  .catch((e) => {
    console.error('Could not connect to MongoDB:', e.message);
    console.error('Check MONGODB_URI in .env, your Atlas user/password and Network Access (IP allow list).');
    process.exit(1);
  });
