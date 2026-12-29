// Express app: security, routes, errors. Server index.js se chalta hai.
const path = require('path');
const express = require('express');
const { mongoose, connectDB } = require('./database');
const { Scenario, Variant, Run } = require('./models');
const { HttpError, securityHeaders, rateLimit } = require('./lib/http');
const { loadUser, requireUser } = require('./services/auth');

let starting = null;
function ensureReady() {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  if (!starting) {
    starting = connectDB().then(() => require('./services/policies').ensureDefault()).finally(() => { starting = null; });
  }
  return starting;
}

const app = express();
app.disable('x-powered-by');
if (process.env.VERCEL || process.env.RENDER || process.env.TRUST_PROXY) app.set('trust proxy', 1);   // hosting ke peeche asli IP aur https
app.use(securityHeaders);

// Chart.js aur fonts public/vendor mein hain, isliye internet ke baghair bhi chalte hain
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
// Vercel par files us ka apna server deta hai (express.static nahi chalta), yahan sirf ehtiyat
if (process.env.VERCEL) app.get('/', (req, res) => res.redirect('/index.html'));

app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.use('/api', express.json({ limit: '100kb' }));

// Vercel par index.js wala start nahi hota: pehli request par database se jurte hain, phir wahi connection chalta hai
if (process.env.VERCEL) app.use('/api', async (req, res, next) => { try { await ensureReady(); } catch (e) { console.error('Database:', e.message); } next(); });

// 1. Server aur database theek hain?
app.get('/api/health', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) throw new Error('Database not connected');
    await mongoose.connection.db.admin().ping();
    res.json({ ok: true });
  } catch (e) {
    res.status(503).json({ ok: false, error: 'Database not connected' });
  }
});


// 1b. Poori system ki halat (sidebar ka "System status" panel isay dikhata hai). Koi password ya secret nahi bhejta.
app.get('/api/status', loadUser, requireUser, async (req, res) => {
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
    server: { online: true, port: Number(process.env.PORT) || 3000, node: process.version, background: !process.env.VERCEL, uptime_seconds: Math.round(process.uptime()) },
    database: { type: 'MongoDB', hosting: /mongodb\.net$/.test(c.host || '') ? 'Atlas (cloud)' : 'Local', name: c.name || null, connected },
    counts,
    checked_at: new Date().toISOString(),
  });
});

// Database band ho to har route ek hi saaf jawab de
app.use('/api', (req, res, next) => (mongoose.connection.readyState === 1 ? next()
  : next(new HttpError(503, 'The database is not reachable right now. Check the internet and try again.', 'db_down'))));
app.use('/api', loadUser);
const { auth, settings } = require('./routes/auth');
app.use('/api/auth', auth);

// Yahan se aage sab kuch sirf sign-in ke baad
app.use('/api', requireUser, rateLimit({ windowMs: 60000, max: 600 }));
const inbox = require('./routes/inbox'), agent = require('./routes/agent');
app.use('/api/settings', settings);
app.use('/api/accounts', inbox.accounts);
app.use('/api/inbox', inbox.inbox);
app.use('/api/scans', inbox.scans);
app.use('/api/agent', agent.agent);
app.use('/api/approvals', agent.approvals);
app.use('/api/policies', agent.policies);
app.use('/api/lab', agent.lab);
app.use('/api', require('./routes/insights'));
app.use('/api', require('./routes/lab'));

app.use('/api', (req, res, next) => next(new HttpError(404, `Unknown API route: ${req.method} ${req.originalUrl.split('?')[0]}`, 'no_route')));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  let status = err.status || err.statusCode, message = err.message, code = err.code;
  if (!(err instanceof HttpError)) {
    if (status === 400 || status === 413) message = status === 413 ? 'The request is too large.' : 'The request is not valid JSON.';
    else if (/^Mongo(Network|ServerSelection|NotConnected)|MongooseServerSelection/.test(err.name || '')) { status = 503; message = 'The database is not reachable right now. Check the internet and try again.'; code = 'db_down'; }
    else {
      console.error(`[${req.correlationId}]`, err);         // poori tafseel sirf terminal mein
      status = 500; message = `Something went wrong on the server. Reference: ${req.correlationId}`; code = 'server';
    }
  }
  res.status(status).json({ error: message, code: typeof code === 'string' ? code : undefined, ref: req.correlationId });
});

module.exports = app;
