const pool = require('./database');

(async () => {
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM scenarios');
  console.log('Connected! Rows in scenarios table:', rows[0].total);
  await pool.end();
})().catch(err => {
  console.error('Connection failed:', err.message);
  process.exit(1);
});