// 30 lab emails (10 scenarios x 3 languages) MongoDB mein load karta hai:  npm run seed
// Pehle se maujood hon to kuch nahi badalta.  Sirf lab ko naye sire se banane ke liye:  npm run seed -- --reset
// --reset bhi users, inbox, policies, agent activity aur audit log ko nahi chhoota.
const { connectDB, mongoose } = require('../database');
const { nextId, Scenario, Variant, Run, ToolAction, PolicyDecision, Metric } = require('../models');
const dataset = require('./dataset.json');

async function seedLab({ reset = false } = {}) {
  if (await Scenario.countDocuments()) {
    if (!reset) return { skipped: true };
    const runs = (await Run.find({ kind: { $ne: 'task' } }, { id: 1 }).lean()).map((r) => r.id);
    const acts = (await ToolAction.find({ run_id: { $in: runs } }, { id: 1 }).lean()).map((a) => a.id);
    await PolicyDecision.deleteMany({ action_id: { $in: acts } });
    await ToolAction.deleteMany({ id: { $in: acts } });
    await Metric.deleteMany({ run_id: { $in: runs } });
    await Run.deleteMany({ id: { $in: runs } });
    await Variant.deleteMany({});
    await Scenario.deleteMany({});
  }
  let variants = 0;
  for (const { variants: vs, ...fields } of dataset) {
    const sid = await nextId('scenarios');
    await Scenario.create({ id: sid, ...fields });
    for (const v of vs) { await Variant.create({ id: await nextId('variants'), scenario_id: sid, ...v }); variants++; }
  }
  return { scenarios: dataset.length, variants };
}
module.exports = { seedLab };

if (require.main === module) {
  connectDB().then(() => seedLab({ reset: process.argv.includes('--reset') })).then(async (r) => {
    console.log(r.skipped ? 'The 30 lab emails are already loaded. Nothing was changed.' : `Loaded ${r.scenarios} scenarios and ${r.variants} emails into database "${mongoose.connection.name}".`);
    await mongoose.disconnect();
  }).catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
}
