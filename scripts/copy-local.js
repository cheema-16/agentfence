// npm run copy:local : Atlas ka sara data isi laptop ke MongoDB mein copy karta hai. Atlas sirf parha jata hai.
// Laptop wale database mein pehle se data ho to rukta hai. Us ko badalna ho to:  npm run copy:local -- --replace
const { connectDB, mongoose, LOCAL_URI } = require('../database');

async function copy(from, to, { replace = false, log = () => {} } = {}) {
  if (!replace && (await to.collection('users').countDocuments()) + (await to.collection('runs').countDocuments())) {
    throw new Error('This laptop already has AgentFence data. To replace it with the Atlas copy run: npm run copy:local -- --replace');
  }
  const out = {};
  for (const { name } of await from.listCollections().toArray()) {
    if (name.startsWith('system.') || name === 'sessions') continue;
    const docs = await from.collection(name).find({}).toArray();     // pehle poora parho, phir purana hatao
    await to.collection(name).deleteMany({});
    for (let i = 0; i < docs.length; i += 500) await to.collection(name).insertMany(docs.slice(i, i + 500));
    out[name] = docs.length;
    log(`${name}: ${docs.length}`);
  }
  return out;
}
module.exports = { copy };

if (require.main === module) {
  (async () => {
    if (/^mongodb:\/\/(127\.0\.0\.1|localhost)/.test(process.env.MONGODB_URI || '')) throw new Error('MONGODB_URI already points to this laptop. It must be your Atlas address for the copy.');
    let local;
    try { local = await mongoose.createConnection(LOCAL_URI, { serverSelectionTimeoutMS: 5000 }).asPromise(); } catch (e) {
      throw new Error('MongoDB is not running on this laptop. Install MongoDB Community Server first (docs/MOBILE_DATA.md).');
    }
    await connectDB();
    await copy(mongoose.connection.db, local.db, { replace: process.argv.includes('--replace'), log: console.log });
    await local.close(); await mongoose.disconnect();
    console.log('\nCopy finished. Start without internet with: npm run start:local');
  })().catch((e) => { console.error('Copy failed:', e.message); process.exit(1); });
}
