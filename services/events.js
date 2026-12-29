// Audit log aur notifications. Yahan kabhi password, token ya email ka matan nahi likhte.
const { AuditEvent, Notification, Setting, User, nextId } = require('../models');

async function audit(req, e) {
  try {
    await AuditEvent.create({
      id: await nextId('audit_events'),
      actor: req && req.user ? req.user.name : (e.actor || 'system'),
      correlation_id: req ? req.correlationId : undefined,
      ...e,
    });
  } catch (err) { console.error('Audit write failed:', err.message); }
}

async function getSettings(ownerId) {
  const s = await Setting.findOne({ owner_id: ownerId }).lean();
  const d = new Setting({ owner_id: ownerId }).toObject();
  delete d._id;
  return s ? { ...d, ...s, notify: { ...d.notify, ...s.notify }, _id: undefined } : d;
}

async function notify(ownerId, type, title, text, link) {
  try {
    const s = await getSettings(ownerId);
    if (s.notify[type] === false) return;
    await Notification.create({ id: await nextId('notifications'), owner_id: ownerId, type, title, text, link });
  } catch (err) { console.error('Notification failed:', err.message); }
}
async function notifyReviewers(title, text, link) {
  const users = await User.find({ role: { $in: ['admin', 'reviewer'] }, disabled: { $ne: true } }).lean();
  await Promise.all(users.map((u) => notify(u.id, 'approval', title, text, link)));
}

module.exports = { audit, notify, notifyReviewers, getSettings };
