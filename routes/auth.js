const express = require('express');
const { User, Session, Setting, nextId } = require('../models');
const { HttpError, bad, notFound, rateLimit, str, oneOf, int } = require('../lib/http');
const { hashPassword, checkPassword } = require('../lib/crypto');
const { startSession, endSession, requireUser, requireRole, publicUser } = require('../services/auth');
const { audit, getSettings } = require('../services/events');

const router = express.Router();
const limit = rateLimit({ windowMs: 15 * 60000, max: Number(process.env.AUTH_RATE_LIMIT) || 20, key: (req) => req.ip });
const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']+\.[^\s@<>"']{2,}$/;
const DUMMY = hashPassword('not-a-real-password');
const registrationOpen = async () => (await User.countDocuments()) === 0 || process.env.ALLOW_REGISTRATION !== 'false';

const readEmail = (v) => {
  const e = str(v, 'Email', { required: true, max: 200 }).toLowerCase();
  if (!EMAIL.test(e)) throw bad('Enter a valid email address');
  return e;
};
// Password ke spaces ko chhota nahi karte, isliye str() istemal nahi hota
const readPassword = (v) => {
  if (typeof v !== 'string' || v.length < 8) throw bad('Password must have at least 8 characters');
  if (v.length > 200) throw bad('Password is too long');
  return v;
};
const me = async (user, session) => ({ user: publicUser(user), csrf: session.csrf, settings: await getSettings(user.id) });

router.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null, first_run: (await User.countDocuments()) === 0, registration_open: await registrationOpen() });
  res.json(await me(req.user, req.session));
});

router.post('/register', limit, async (req, res) => {
  const b = req.body || {};
  const email = readEmail(b.email), name = str(b.name, 'Name', { required: true, min: 2, max: 60 }), password = readPassword(b.password);
  if (!(await registrationOpen())) throw new HttpError(403, 'New sign-ups are turned off. Ask the admin.', 'closed');
  if (await User.findOne({ email }).lean()) throw new HttpError(409, 'An account with this email already exists. Sign in instead.', 'exists');
  const password_hash = await hashPassword(password);
  const id = await nextId('users');
  // Sirf sab se pehla account (id 1) admin banta hai
  let user;
  try { user = await User.create({ id, email, name, password_hash, role: id === 1 ? 'admin' : 'member', last_login_at: new Date() }); } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'An account with this email already exists. Sign in instead.', 'exists');
    throw e;
  }
  const session = await startSession(req, res, user);
  req.user = user;
  await audit(req, { owner_id: id, action: 'auth.register', category: 'auth', detail: `Role: ${user.role}` });
  res.status(201).json(await me(user, session));
});

router.post('/login', limit, async (req, res) => {
  const b = req.body || {};
  const email = readEmail(b.email);
  const user = await User.findOne({ email }).lean();
  const ok = await checkPassword(String(b.password || '').slice(0, 200), user ? user.password_hash : await DUMMY);
  if (!user || !ok || user.disabled) {
    if (user) await audit(req, { owner_id: user.id, actor: 'unknown', action: 'auth.login', category: 'auth', result: 'denied', severity: 'low', detail: 'Sign-in refused' });
    throw new HttpError(401, 'Email or password is not correct.', 'login');
  }
  await User.updateOne({ id: user.id }, { $set: { last_login_at: new Date() } });
  const session = await startSession(req, res, user);
  req.user = user;
  await audit(req, { owner_id: user.id, action: 'auth.login', category: 'auth' });
  res.json(await me(user, session));
});

router.post('/logout', requireUser, async (req, res) => {
  await endSession(req, res);
  await audit(req, { owner_id: req.user.id, action: 'auth.logout', category: 'auth' });
  res.json({ ok: true });
});

router.patch('/profile', requireUser, async (req, res) => {
  const name = str((req.body || {}).name, 'Name', { required: true, min: 2, max: 60 });
  await User.updateOne({ id: req.user.id }, { $set: { name } });
  await audit(req, { owner_id: req.user.id, action: 'profile.update', category: 'settings' });
  res.json({ user: publicUser({ ...req.user, name }) });
});

router.post('/password', requireUser, limit, async (req, res) => {
  const b = req.body || {};
  if (!(await checkPassword(String(b.current || '').slice(0, 200), req.user.password_hash))) throw new HttpError(403, 'The current password is not correct.', 'login');
  await User.updateOne({ id: req.user.id }, { $set: { password_hash: await hashPassword(readPassword(b.password)) } });
  await Session.deleteMany({ user_id: req.user.id, token_hash: { $ne: req.session.token_hash } });   // baaki devices sign out
  await audit(req, { owner_id: req.user.id, action: 'auth.password_change', category: 'auth' });
  res.json({ ok: true });
});

router.post('/sessions/others', requireUser, async (req, res) => {
  const others = { user_id: req.user.id, token_hash: { $ne: req.session.token_hash } };
  const ended = await Session.countDocuments({ ...others, expires_at: { $gt: new Date() } });
  await Session.deleteMany(others);
  await audit(req, { owner_id: req.user.id, action: 'auth.signout_others', category: 'auth', detail: `${ended} other sessions ended` });
  res.json({ ended });
});

router.get('/users', requireUser, requireRole('admin'), async (req, res) => {
  res.json({ items: (await User.find().sort({ id: 1 }).limit(200).lean()).map(publicUser) });
});
router.patch('/users/:id', requireUser, requireRole('admin'), async (req, res) => {
  const id = int(req.params.id, 'id'), b = req.body || {};
  const u = await User.findOne({ id }).lean();
  if (!u) throw notFound('User');
  if (id === req.user.id) throw bad('You cannot change your own role or access.');   // is se hamesha kam az kam ek admin rehta hai
  const role = oneOf(b.role, 'role', ['admin', 'reviewer', 'member'], u.role);
  const disabled = typeof b.disabled === 'boolean' ? b.disabled : u.disabled;
  await User.updateOne({ id }, { $set: { role, disabled } });
  if (disabled) await Session.deleteMany({ user_id: id });
  await audit(req, { action: 'user.update', category: 'admin', severity: 'low', ref: `user/${id}`, detail: `Role ${role}${disabled ? ', access off' : ''}` });
  res.json(publicUser({ ...u, role, disabled }));
});

// ---- settings ----
const settings = express.Router();
settings.get('/', async (req, res) => res.json(await getSettings(req.user.id)));
settings.patch('/', async (req, res) => {
  const b = req.body || {}, set = {};
  const choices = { theme: ['light', 'dark', 'system'], default_source: ['live', 'lab'], urdu_font: ['nastaliq', 'plain'], sync_minutes: [0, 5, 15, 30, 60], sync_limit: [25, 50, 100], retention_days: [0, 7, 30, 90] };
  for (const [k, list] of Object.entries(choices)) if (b[k] !== undefined) set[k] = oneOf(b[k], k, list);
  if (b.notify !== undefined) for (const k of ['scan', 'risk', 'approval', 'sync_error']) if (typeof (b.notify || {})[k] === 'boolean') set[`notify.${k}`] = b.notify[k];
  if (!Object.keys(set).length) throw bad('Nothing to change');
  await Setting.updateOne({ owner_id: req.user.id }, { $set: set }, { upsert: true });
  if (Object.keys(set).some((k) => k !== 'theme')) await audit(req, { owner_id: req.user.id, action: 'settings.update', category: 'settings', detail: Object.keys(set).join(', ') });
  res.json(await getSettings(req.user.id));
});

module.exports = { auth: router, settings };
