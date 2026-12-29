// npm run testdb : database kyun nahi mil raha? Teen cheezein baari baari dekhta hai aur hal batata hai.
const net = require('net');
const dns = require('dns').promises;
const { connectDB, mongoose } = require('./database');
const { directUri } = require('./lib/atlas-dns');
const { Scenario } = require('./models');

const reach = (h) => new Promise((done) => {
  const s = net.connect({ host: h.name, port: Number(h.port) });
  const end = (r) => { s.destroy(); done(r); };
  s.setTimeout(8000, () => end(false)); s.on('connect', () => end(true)); s.on('error', () => end(false));
});

(async () => {
  const uri = process.env.MONGODB_URI || '';
  if (/^mongodb\+srv:/.test(uri)) {
    const cluster = uri.replace(/^.*@/, '').split(/[/?]/)[0];
    let normal = true;
    try { await dns.resolveSrv(`_mongodb._tcp.${cluster}`); await dns.resolveTxt(cluster); } catch (e) { normal = false; }
    console.log(normal ? '1. Address lookup: OK' : '1. Address lookup: blocked on this internet. AgentFence uses another way by itself.');
    let hosts;
    try { ({ hosts } = await directUri(uri)); } catch (e) {
      if (!normal) { console.log(`   ${e.message}\n\nRESULT: no working internet, or the cluster name is wrong.`); process.exit(1); }
    }
    if (hosts) {
      const ok = (await Promise.all(hosts.map(reach))).filter(Boolean).length;
      console.log(`2. Database port ${hosts[0].port}: ${ok ? `OK (${ok} of ${hosts.length} servers)` : 'BLOCKED'}`);
      if (!ok) {
        console.log('\nRESULT: this internet blocks the database port, or Atlas is paused.\nFix: see docs/MOBILE_DATA.md (Cloudflare WARP, or the local database).');
        process.exit(1);
      }
    }
  }
  await connectDB();
  console.log(`3. Login: OK\n\nRESULT: connected to "${mongoose.connection.name}", ${await Scenario.countDocuments()} lab scenarios found.`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(`3. Login: failed (${e.message})\n\nRESULT: ${/auth/i.test(e.message) ? 'wrong user name or password in MONGODB_URI.' : 'check Atlas > Network Access: 0.0.0.0/0 must be Active. Mobile data changes your IP address often.'}`);
  process.exit(1);
});
