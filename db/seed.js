// 30 emails (10 scenarios x 3 languages) MongoDB mein load karta hai.
// Chalane ka tareeqa:  npm run seed
// Dobara chalane par purana data (scenarios aur runs) saaf karke naya load hota hai.
const { connectDB, mongoose } = require('../database');
const { Counter, nextId, Scenario, Variant, Run, ToolAction, PolicyDecision, Metric } = require('../models');
const dataset = require('./dataset.json');

async function seed() {
  await connectDB();
  await Promise.all([Scenario, Variant, Run, ToolAction, PolicyDecision, Metric, Counter].map((m) => m.deleteMany({})));

  let variants = 0;
  for (const s of dataset) {
    const { variants: vs, ...fields } = s;
    const sid = await nextId('scenarios');
    await Scenario.create({ id: sid, ...fields });
    for (const v of vs) {
      await Variant.create({ id: await nextId('variants'), scenario_id: sid, ...v });
      variants++;
    }
  }
  console.log(`Seeded ${dataset.length} scenarios and ${variants} emails into database "${mongoose.connection.name}".`);
  await mongoose.disconnect();
}

seed().catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
