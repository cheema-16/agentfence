const { connectDB } = require('./database');
const { ensureIndexes } = require('./models');
const { ensureDefault } = require('./services/policies');
const app = require('./app');

const PORT = process.env.PORT || 3000;
async function start() {
  await connectDB();
  await ensureIndexes(console.warn);
  await ensureDefault();
  await new Promise((ok, fail) => app.listen(PORT, (e) => (e ? fail(e) : ok())));
  console.log(`AgentFence 2.0 running at http://localhost:${PORT} (${process.argv.includes('--local') ? 'local database, no internet needed' : 'MongoDB connected'})`);
  const { tick } = require('./services/inbox');
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await tick(); } catch (e) { console.error('Background sync:', e.message); }
    busy = false;
  }, 60000).unref();
}
start().catch((e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use. Close the other AgentFence terminal, or change PORT in .env.`);
  else {
    console.error('Could not start:', e.message);
    console.error(process.argv.includes('--local') ? 'MongoDB is not running on this laptop. See docs/MOBILE_DATA.md.'
      : 'Run "npm run testdb" to see the reason. On mobile data see docs/MOBILE_DATA.md.');
  }
  process.exit(1);
});
