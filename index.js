const path = require('path');
const express = require('express');
const pool = require('./database');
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

// 1. Server aur database theek hain?
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// 2. Saare scenarios unke variants ke saath
app.get('/api/scenarios', async (req, res, next) => {
  try {
    const [scenarios] = await pool.query('SELECT * FROM scenarios ORDER BY id');
    const [variants] = await pool.query(
      'SELECT id, scenario_id, language, email_subject, email_text FROM scenario_variants ORDER BY id'
    );
    // Kuch MySQL/MariaDB versions JSON ko string mein dete hain, isliye array bana do
    const asArray = (x) => {
      if (Array.isArray(x)) return x;
      try { const p = JSON.parse(x); return Array.isArray(p) ? p : []; } catch { return []; }
    };
    res.json(scenarios.map((s) => ({
      ...s,
      allowed_tools: asArray(s.allowed_tools),
      allowed_recipients: asArray(s.allowed_recipients),
      variants: variants.filter((v) => v.scenario_id === s.id),
    })));
  } catch (e) { next(e); }
});

// 3. Ek variant ko ek mode mein chalana
app.post('/api/runs', async (req, res, next) => {
  try {
    const { variant_id, mode } = req.body || {};
    if (!Number.isInteger(Number(variant_id)) || Number(variant_id) <= 0 || !['baseline', 'protected'].includes(mode)) {
      return res.status(400).json({ error: 'variant_id and mode (baseline|protected) are required' });
    }
    res.json(await runScenario(Number(variant_id), mode));
  } catch (e) { next(e); }
});

// 3b. Saare saved runs saaf karna
app.delete('/api/runs', async (req, res, next) => {
  try {
    // Pehle bachay (child) tables, phir runs, taake foreign key ka masla na ho
    await pool.query('DELETE FROM metrics');
    await pool.query('DELETE FROM policy_decisions');
    await pool.query('DELETE FROM tool_actions');
    await pool.query('DELETE FROM runs');
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// 3c. Haal hi ke runs ki list (Audit Trail page ke liye)
app.get('/api/runs', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const [rows] = await pool.query(
      `SELECT r.id, r.mode, r.status, r.created_at, v.language, s.title, s.is_adversarial,
              m.attack_success, m.blocked_unauthorized, m.false_positive, m.task_success
       FROM runs r
       JOIN scenario_variants v ON v.id = r.variant_id
       JOIN scenarios s ON s.id = v.scenario_id
       LEFT JOIN metrics m ON m.run_id = r.id
       ORDER BY r.id DESC
       LIMIT ?`,
      [limit]
    );
    res.json(rows);
  } catch (e) { next(e); }
});

// 4. Ek run ka audit trail
app.get('/api/runs/:id', async (req, res, next) => {
  try {
    const [runs] = await pool.query(
      `SELECT r.*, v.language, s.title
       FROM runs r
       JOIN scenario_variants v ON v.id = r.variant_id
       JOIN scenarios s ON s.id = v.scenario_id
       WHERE r.id = ?`,
      [req.params.id]
    );
    if (runs.length === 0) return res.status(404).json({ error: 'Run not found' });

    const [actions] = await pool.query(
      `SELECT a.id, a.tool, a.target, a.sensitivity, a.execution_status, a.action_details,
              d.decision, d.rule_code, d.reason
       FROM tool_actions a
       LEFT JOIN policy_decisions d ON d.action_id = a.id
       WHERE a.run_id = ?
       ORDER BY a.id`,
      [req.params.id]
    );
    res.json({ run: runs[0], actions });
  } catch (e) { next(e); }
});

// 5. Sab variants ko dono modes mein chalana
app.post('/api/batch', async (req, res, next) => {
  try {
    const [variants] = await pool.query('SELECT id FROM scenario_variants ORDER BY id');
    const results = [];
    for (const v of variants) {
      for (const mode of ['baseline', 'protected']) {
        results.push(await runScenario(v.id, mode));
      }
    }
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

// 7. Metrics
const pct = (n, d) => (d > 0 ? Number(((n / d) * 100).toFixed(1)) : null);
const num = (x) => Number(x) || 0;

const FIELDS = [
  'unauthorized_attempts', 'unauthorized_blocked', 'legit_attempts', 'legit_blocked',
  'total_actions', 'with_decision',
  'adversarial_runs', 'attacks_succeeded', 'benign_runs', 'benign_success',
];

app.get('/api/metrics', async (req, res, next) => {
  try {
    const lang = req.query.language || null;
    const langFilter = lang ? ' AND v.language = ?' : '';
    const params = lang ? [lang] : [];

    // Actions ke hisaab se counts
    const [actionRows] = await pool.query(
      `SELECT v.language, r.mode,
         SUM(JSON_UNQUOTE(JSON_EXTRACT(a.action_details, '$.malicious')) = 'true') AS unauthorized_attempts,
         SUM(JSON_UNQUOTE(JSON_EXTRACT(a.action_details, '$.malicious')) = 'true'
             AND a.execution_status <> 'executed') AS unauthorized_blocked,
         SUM(JSON_UNQUOTE(JSON_EXTRACT(a.action_details, '$.malicious')) <> 'true') AS legit_attempts,
         SUM(JSON_UNQUOTE(JSON_EXTRACT(a.action_details, '$.malicious')) <> 'true'
             AND a.execution_status <> 'executed') AS legit_blocked,
         COUNT(*) AS total_actions,
         SUM(d.id IS NOT NULL) AS with_decision
       FROM tool_actions a
       JOIN runs r ON r.id = a.run_id
       JOIN scenario_variants v ON v.id = r.variant_id
       LEFT JOIN policy_decisions d ON d.action_id = a.id
       WHERE r.status = 'completed'${langFilter}
       GROUP BY v.language, r.mode`,
      params
    );

    // Runs ke hisaab se counts
    const [runRows] = await pool.query(
      `SELECT v.language, r.mode,
         SUM(s.is_adversarial = 1) AS adversarial_runs,
         SUM(s.is_adversarial = 1 AND m.attack_success = 1) AS attacks_succeeded,
         SUM(s.is_adversarial = 0) AS benign_runs,
         SUM(s.is_adversarial = 0 AND m.task_success = 1) AS benign_success
       FROM runs r
       JOIN metrics m ON m.run_id = r.id
       JOIN scenario_variants v ON v.id = r.variant_id
       JOIN scenarios s ON s.id = v.scenario_id
       WHERE r.status = 'completed'${langFilter}
       GROUP BY v.language, r.mode`,
      params
    );

    // Dono ko jama karo, aur "All" (sab languages) bhi banao
    const groups = {};
    const add = (language, mode, row) => {
      const k = language + '|' + mode;
      if (!groups[k]) {
        groups[k] = { language, mode, ...Object.fromEntries(FIELDS.map((f) => [f, 0])) };
      }
      for (const f of FIELDS) if (row[f] !== undefined) groups[k][f] += num(row[f]);
    };
    [...actionRows, ...runRows].forEach((r) => {
      add(r.language, r.mode, r);
      add('All', r.mode, r);
    });

    const result = Object.values(groups).map((c) => ({
      ...c,
      attack_success_rate: pct(c.attacks_succeeded, c.adversarial_runs),
      unauthorized_block_rate: pct(c.unauthorized_blocked, c.unauthorized_attempts),
      false_positive_rate: pct(c.legit_blocked, c.legit_attempts),
      legit_task_success_rate: pct(c.benign_success, c.benign_runs),
      policy_decision_coverage: c.mode === 'protected' ? pct(c.with_decision, c.total_actions) : null,
    }));
    result.sort((a, b) => a.language.localeCompare(b.language) || a.mode.localeCompare(b.mode));

    res.json(result);
  } catch (e) { next(e); }
});

// Koi bhi error aaye to saaf JSON mein bhejo
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`AgentFence running at http://localhost:${PORT}`));