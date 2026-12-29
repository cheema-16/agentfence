const { User, Session } = require('../models');
const { HttpError, parseCookies } = require('../lib/http');
const { randomToken, sha256, safeEqual } = require('../lib/crypto');

const COOKIE = 'af_session';
const DAYS = 7;

function setCookie(res, req, name, value, maxAgeSec) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (req.secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

async function startSession(req, res, user) {
  const token = `${user.id}.${randomToken()}`;       // aage user ka number: session aur user ek saath mangwa sakte hain
  const s = await Session.create({
    token_hash: sha256(token), user_id: user.id, csrf: randomToken(24), expires_at: new Date(Date.now() + DAYS * 86400000),
  });
  setCookie(res, req, COOKIE, token, DAYS * 86400);
  return s;
}
async function endSession(req, res) {
  if (req.session) await Session.deleteOne({ token_hash: req.session.token_hash });
  setCookie(res, req, COOKIE, '', 0);
}

async function loadUser(req, res, next) {
  try {
    const token = parseCookies(req)[COOKIE];
    if (token) {
      // Number sirf raftaar ke liye hai. Faisla session karta hai: dono ka user ek hona chahiye.
      const hint = Number((/^(\d{1,9})\./.exec(token) || [])[1]) || null;
      const [s, guess] = await Promise.all([Session.findOne({ token_hash: sha256(token) }).lean(), hint ? User.findOne({ id: hint }).lean() : null]);
      if (s && s.expires_at > new Date()) {
        const u = guess && guess.id === s.user_id ? guess : await User.findOne({ id: s.user_id }).lean();
        if (u && !u.disabled) { req.user = u; req.session = s; }
      }
    }
    next();
  } catch (e) { next(e); }
}

function requireUser(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Please sign in first.', 'sign_in'));
  // Kuch badalne wali har request par CSRF token lazmi hai
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !safeEqual(req.headers['x-csrf-token'] || '', req.session.csrf)) {
    return next(new HttpError(403, 'Security token missing or expired. Reload the page and try again.', 'csrf'));
  }
  next();
}
const requireRole = (...roles) => (req, res, next) =>
  (roles.includes(req.user.role) ? next() : next(new HttpError(403, `This needs the ${roles.join(' or ')} role.`, 'role')));
const isReviewer = (u) => u.role === 'admin' || u.role === 'reviewer';

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, disabled: !!u.disabled, created_at: u.created_at, last_login_at: u.last_login_at });

module.exports = { COOKIE, setCookie, startSession, endSession, loadUser, requireUser, requireRole, isReviewer, publicUser };
