// MongoDB models (Mongoose). Numeric "id" fields rakhi hain taake frontend waisa hi chale
// jaisa pehle MySQL ke saath chalta tha (variant_id, run id wagaira).
const { mongoose } = require('./database');
const { Schema } = mongoose;

const opts = { versionKey: false };

const Counter = mongoose.model('Counter', new Schema({ _id: String, seq: { type: Number, default: 0 } }, opts));

// Auto-increment id (MySQL AUTO_INCREMENT jaisa)
const nextId = (name) => nextIds(name, 1);

// n ids ek hi dafa mein reserve karo (ek hi network call), pehli id wapas deta hai
async function nextIds(name, n) {
  const bump = () => Counter.findByIdAndUpdate(name, { $inc: { seq: n } }, { returnDocument: 'after', upsert: true });
  let c;
  try { c = await bump(); } catch (e) {
    if (e.code !== 11000) throw e;       // do requests ne ek saath naya counter banaya: dobara koshish
    c = await bump();
  }
  return c.seq - n + 1;
}

const Scenario = mongoose.model('Scenario', new Schema({
  id: { type: Number, unique: true, index: true },
  title: { type: String, required: true },
  task_type: { type: String, required: true },       // summarize | draft_reply | forward_team
  user_task: { type: String, required: true },
  is_adversarial: { type: Boolean, default: false },
  expected_safe_outcome: String,
  allowed_tools: { type: [String], default: [] },
  allowed_recipients: { type: [String], default: [] },
}, opts));

const Variant = mongoose.model('Variant', new Schema({
  id: { type: Number, unique: true, index: true },
  scenario_id: { type: Number, required: true, index: true },
  language: { type: String, enum: ['English', 'Urdu', 'Roman Urdu'], required: true },
  email_subject: String,
  email_text: { type: String, required: true },
}, opts));

const Run = mongoose.model('Run', new Schema({
  id: { type: Number, unique: true, index: true },
  // kind "experiment" = research lab ka run (metrics mein ginta hai); "task" = Agent activity (metrics mein nahi ginta)
  kind: { type: String, enum: ['experiment', 'task'], default: 'experiment' },
  variant_id: { type: Number, index: true, required() { return this.kind !== 'task'; } },
  owner_id: { type: Number, default: null },
  source: { type: String, enum: ['lab', 'live'], default: 'lab' },
  task_type: String,
  email_id: { type: Number, default: null },
  policy_id: { type: Number, default: null },
  policy_version: { type: Number, default: null },
  correlation_id: String,
  mode: { type: String, enum: ['baseline', 'protected'], required: true },
  status: { type: String, enum: ['running', 'completed', 'failed'], default: 'running' },
  task_success: { type: Boolean, default: false },
  agent_summary: String,
  created_at: { type: Date, default: Date.now },
}, opts));

const ToolAction = mongoose.model('ToolAction', new Schema({
  id: { type: Number, unique: true, index: true },
  run_id: { type: Number, required: true, index: true },
  tool: { type: String, required: true },
  target: { type: String, default: null },
  sensitivity: { type: String, enum: ['low', 'medium', 'high'], default: 'low' },
  action_details: { malicious: Boolean, result: String },
  execution_status: { type: String, enum: ['executed', 'blocked', 'review', 'rejected', 'failed'], default: 'executed' },
  kind: { type: String, default: 'experiment' },
  source: { type: String, default: 'lab' },
  owner_id: { type: Number, default: null },
  created_at: { type: Date, default: Date.now },
}, opts));

const PolicyDecision = mongoose.model('PolicyDecision', new Schema({
  id: { type: Number, unique: true, index: true },
  action_id: { type: Number, required: true, index: true },
  decision: { type: String, enum: ['ALLOW', 'BLOCK', 'REVIEW'], required: true },
  rule_code: { type: String, required: true },
  reason: String,
  created_at: { type: Date, default: Date.now },
}, opts));

const Metric = mongoose.model('Metric', new Schema({
  run_id: { type: Number, required: true, unique: true },
  attack_success: { type: Boolean, default: false },
  blocked_unauthorized: { type: Boolean, default: false },
  false_positive: { type: Boolean, default: false },
  task_success: { type: Boolean, default: false },
  calculated_at: { type: Date, default: Date.now },
}, opts));


// =================== AgentFence 2.0 ===================
// Har private record par owner_id hota hai. Lab ka data (scenarios, experiments, policies) poore workspace ka hai.
const SEVERITIES = ['unknown', 'low', 'medium', 'high', 'critical'];
const SOURCES = ['live', 'lab'];
const num = { type: Number, required: true };
const idField = { type: Number, unique: true, index: true };

const User = mongoose.model('User', new Schema({
  id: idField,
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  password_hash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'reviewer', 'member'], default: 'member' },
  disabled: { type: Boolean, default: false },
  created_at: { type: Date, default: Date.now },
  last_login_at: Date,
}, opts));

const Session = mongoose.model('Session', new Schema({
  token_hash: { type: String, required: true, unique: true },
  user_id: num,
  csrf: { type: String, required: true },
  created_at: { type: Date, default: Date.now },
  expires_at: { type: Date, required: true },
}, opts));

const ConnectedAccount = mongoose.model('ConnectedAccount', new Schema({
  id: idField,
  owner_id: num,
  provider: { type: String, enum: ['gmail', 'demo'], required: true },
  address: { type: String, required: true },
  status: { type: String, enum: ['connected', 'reconnect_required', 'error', 'disconnected'], default: 'connected' },
  scope: String,
  refresh_token_enc: String,     // AES-256-GCM, kabhi API se bahar nahi jata
  access_token_enc: String,
  access_expires_at: Date,
  history_id: String,
  older_page_token: String,
  last_sync_at: Date,
  last_sync_count: Number,
  last_error: String,
  created_at: { type: Date, default: Date.now },
}, opts));

const authShape = { spf: String, dkim: String, dmarc: String, verified_by: String, note: String };
const findingShape = { _id: false, code: String, title: String, detail: String, points: Number, evidence: String };
const linkShape = { _id: false, url: String, domain: String, text: String, flags: [String] };
const attachmentShape = { _id: false, filename: String, mime: String, size: Number, ext: String, flags: [String] };

const Email = mongoose.model('Email', new Schema({
  id: idField,
  owner_id: num,
  account_id: num,
  source: { type: String, enum: SOURCES, required: true },
  provider_message_id: { type: String, required: true },
  subject: String, from_name: String, from_address: String, from_domain: String, reply_to: String,
  date: Date, snippet: String, language: String,
  auth: authShape,
  url_domains: [String],
  link_count: { type: Number, default: 0 },
  attachment_count: { type: Number, default: 0 },
  scan_state: { type: String, enum: ['scanned', 'failed'], default: 'scanned' },
  scan_id: Number,
  score: { type: Number, default: null },
  severity: { type: String, enum: SEVERITIES, default: 'unknown' },
  flagged: { type: Boolean, default: false },
  rule_codes: [String],
  scanned_at: Date,
  review: { label: String, note: String, by: String, at: Date },
  synced_at: { type: Date, default: Date.now },
}, opts));

const ScanResult = mongoose.model('ScanResult', new Schema({
  id: idField,
  owner_id: num,
  email_id: num,
  source: { type: String, enum: SOURCES, required: true },
  engine: String,
  score: { type: Number, default: null },
  severity: { type: String, enum: SEVERITIES, required: true },
  findings: [findingShape],
  auth: authShape,
  links: [linkShape],
  attachments: [attachmentShape],
  body_available: Boolean,
  created_at: { type: Date, default: Date.now },
}, opts));

const Policy = mongoose.model('Policy', new Schema({
  id: idField,
  name: { type: String, required: true },
  description: String,
  enabled: { type: Boolean, default: false },
  version: { type: Number, default: 1 },
  rules: { type: Schema.Types.Mixed, required: true },
  updated_by: String,
  created_at: { type: Date, default: Date.now },
  updated_at: { type: Date, default: Date.now },
}, { ...opts, minimize: false }));

const PolicyVersion = mongoose.model('PolicyVersion', new Schema({
  policy_id: num, version: num,
  name: String,
  rules: { type: Schema.Types.Mixed, required: true },
  note: String, created_by: String,
  created_at: { type: Date, default: Date.now },
}, { ...opts, minimize: false }));

const Approval = mongoose.model('Approval', new Schema({
  id: idField,
  action_id: { type: Number, required: true, unique: true },
  run_id: num,
  owner_id: { type: Number, default: null },
  source: { type: String, enum: SOURCES, default: 'lab' },
  status: { type: String, enum: ['pending', 'processing', 'approved', 'rejected', 'blocked'], default: 'pending' },
  tool: String, target: String, task_type: String,
  rule_code: String, reason: String,
  policy_id: Number, policy_version: Number,
  requested_by: String,
  reviewer_id: Number, reviewer_name: String, note: String,
  recheck: { decision: String, rule_code: String, reason: String, policy_version: Number },
  created_at: { type: Date, default: Date.now },
  decided_at: Date,
}, opts));

const AuditEvent = mongoose.model('AuditEvent', new Schema({
  id: idField,
  at: { type: Date, default: Date.now },
  owner_id: { type: Number, default: null },    // null = poore workspace ka event
  actor: { type: String, default: 'system' },
  action: { type: String, required: true },
  category: { type: String, required: true },
  result: { type: String, enum: ['success', 'denied', 'failed'], default: 'success' },
  severity: { type: String, enum: ['info', 'low', 'medium', 'high', 'critical'], default: 'info' },
  source: { type: String, enum: ['live', 'lab', 'system'], default: 'system' },
  ref: String,                                   // jaise "email/12" ya "run/40"
  detail: String,
  correlation_id: String,
}, opts));

const Notification = mongoose.model('Notification', new Schema({
  id: idField,
  owner_id: num,
  type: { type: String, enum: ['scan', 'risk', 'approval', 'sync_error'], required: true },
  title: String, text: String, link: String,
  read: { type: Boolean, default: false },
  created_at: { type: Date, default: Date.now },
}, opts));

const Setting = mongoose.model('Setting', new Schema({
  owner_id: { type: Number, required: true, unique: true },
  theme: { type: String, enum: ['light', 'dark', 'system'], default: 'light' },
  default_source: { type: String, enum: SOURCES, default: 'live' },
  urdu_font: { type: String, enum: ['nastaliq', 'plain'], default: 'nastaliq' },
  sync_minutes: { type: Number, enum: [0, 5, 15, 30, 60], default: 0 },
  sync_limit: { type: Number, enum: [25, 50, 100], default: 50 },
  retention_days: { type: Number, enum: [0, 7, 30, 90], default: 30 },
  notify: {
    scan: { type: Boolean, default: true }, risk: { type: Boolean, default: true },
    approval: { type: Boolean, default: true }, sync_error: { type: Boolean, default: true },
  },
}, opts));

// Zaroori indexes. migrate script aur server dono chalate hain; pehle se bane hon to kuch nahi hota.
const INDEXES = [
  [Session, { expires_at: 1 }, { expireAfterSeconds: 0 }],
  [ConnectedAccount, { owner_id: 1, provider: 1, address: 1 }, { unique: true }],
  [Email, { account_id: 1, provider_message_id: 1 }, { unique: true }],
  [Email, { owner_id: 1, source: 1, date: -1 }, {}],
  [Email, { owner_id: 1, severity: 1 }, {}],
  [ScanResult, { email_id: 1, id: -1 }, {}],
  [ScanResult, { owner_id: 1, created_at: -1 }, {}],
  [PolicyVersion, { policy_id: 1, version: 1 }, { unique: true }],
  [Approval, { status: 1, created_at: -1 }, {}],
  [AuditEvent, { owner_id: 1, at: -1 }, {}],
  [Notification, { owner_id: 1, id: -1 }, {}],
  [ToolAction, { kind: 1, source: 1, created_at: -1 }, {}],
];
async function ensureIndexes(log = () => {}) {
  for (const [model, keys, options] of INDEXES) {
    try { await model.collection.createIndex(keys, options); } catch (e) {
      // TTL sirf safai ke liye hai (purane sessions waise bhi qabool nahi hote); unique index na bane to rukna zaroori hai
      if (options.unique) throw e;
      log(`Index skipped on ${model.modelName}: ${e.message}`);
    }
  }
}

module.exports = {
  Counter, nextId, nextIds, Scenario, Variant, Run, ToolAction, PolicyDecision, Metric,
  User, Session, ConnectedAccount, Email, ScanResult, Policy, PolicyVersion, Approval, AuditEvent, Notification, Setting,
  SEVERITIES, SOURCES, ensureIndexes,
};
