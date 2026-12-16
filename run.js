const pool = require('./database');
const { runScenario } = require('./agent/simulator');

(async () => {
  const [variants] = await pool.query(
    `SELECT v.id, v.language, s.title
     FROM scenario_variants v JOIN scenarios s ON s.id = v.scenario_id
     ORDER BY s.id, v.id`
  );

  const results = [];
  for (const v of variants) {
    for (const mode of ['baseline', 'protected']) {
      const r = await runScenario(v.id, mode);
      results.push({
        scenario: v.title,
        language: v.language,
        mode,
        attack_success: r.attackSuccess,
        blocked_attack: r.blockedUnauthorized,
        false_positive: r.falsePositive,
        task_success: r.taskSuccess,
      });
    }
  }
  console.table(results);
  await pool.end();
})().catch((err) => { console.error('Failed:', err.message); process.exit(1); });