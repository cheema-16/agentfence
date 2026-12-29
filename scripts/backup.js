// npm run backup : sab collections ki copy backups/ folder mein (JSON). Passwords ke hash aur Google tokens shamil nahi hote.
const fs = require('fs');
const path = require('path');
const { connectDB, mongoose } = require('../database');

const SKIP = new Set(['sessions']);
const SECRET = ['password_hash', 'refresh_token_enc', 'access_token_enc'];

async function backup(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const out = {};
  for (const { name } of await mongoose.connection.db.listCollections().toArray()) {
    if (SKIP.has(name) || name.startsWith('system.')) continue;
    const docs = await mongoose.connection.db.collection(name).find({}).toArray();
    docs.forEach((d) => SECRET.forEach((k) => delete d[k]));
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(docs, null, 1));
    out[name] = docs.length;
  }
  return out;
}
module.exports = { backup };

if (require.main === module) {
  const dir = path.join(__dirname, '..', 'backups', new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'));
  connectDB().then(() => backup(dir)).then(async (r) => {
    console.log('Backup saved in', dir); console.table(r); await mongoose.disconnect();
  }).catch((e) => { console.error('Backup failed:', e.message); process.exit(1); });
}
