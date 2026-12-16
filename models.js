// MongoDB models (Mongoose). Numeric "id" fields rakhi hain taake frontend waisa hi chale
// jaisa pehle MySQL ke saath chalta tha (variant_id, run id wagaira).
const { mongoose } = require('./database');
const { Schema } = mongoose;

const opts = { versionKey: false };

const Counter = mongoose.model('Counter', new Schema({ _id: String, seq: { type: Number, default: 0 } }, opts));

// Auto-increment id (MySQL AUTO_INCREMENT jaisa)
async function nextId(name) {
  const c = await Counter.findByIdAndUpdate(name, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });
  return c.seq;
}

// n ids ek hi dafa mein reserve karo (ek hi network call), pehli id wapas deta hai
async function nextIds(name, n) {
  const c = await Counter.findByIdAndUpdate(name, { $inc: { seq: n } }, { returnDocument: 'after', upsert: true });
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
  variant_id: { type: Number, required: true, index: true },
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
  execution_status: { type: String, enum: ['executed', 'blocked', 'review', 'failed'], default: 'executed' },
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

module.exports = { Counter, nextId, nextIds, Scenario, Variant, Run, ToolAction, PolicyDecision, Metric };
