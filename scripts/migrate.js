// npm run migrate : purane (version 1) database ko 2.0 ke liye tayyar karta hai.
// Kuch delete nahi hota. Baar baar chalana mehfooz hai.
const { connectDB, mongoose } = require('../database');
const { Run, ToolAction, Policy, ensureIndexes } = require('../models');
const { ensureDefault } = require('../services/policies');
const { seedLab } = require('../db/seed');

async function migrate(log = console.log) {
  const runs = await Run.collection.updateMany({ kind: { $exists: false } }, { $set: { kind: 'experiment', source: 'lab', owner_id: null } });
  log(`Old runs marked as lab experiments: ${runs.modifiedCount}`);
  const acts = await ToolAction.collection.updateMany({ kind: { $exists: false } }, { $set: { kind: 'experiment', source: 'lab', owner_id: null } });
  log(`Old actions marked: ${acts.modifiedCount}`);
  await ensureIndexes(log);
  await ensureDefault();
  log(`Policies: ${await Policy.countDocuments()}`);
  const s = await seedLab();
  log(s.skipped ? 'Lab emails: already there, not changed' : `Lab emails loaded: ${s.variants}`);
  return { runs: runs.modifiedCount, actions: acts.modifiedCount };
}
module.exports = { migrate };

if (require.main === module) {
  connectDB().then(() => migrate()).then(async () => { console.log('Migration finished.'); await mongoose.disconnect(); })
    .catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
}
