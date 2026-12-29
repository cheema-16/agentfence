require('dotenv').config();

// Agar aap ke internet ka DNS Atlas (mongodb+srv) nahi dhoondta to .env mein likhein: DNS_SERVERS=8.8.8.8,1.1.1.1
if (process.env.DNS_SERVERS) {
  require('dns').setServers(process.env.DNS_SERVERS.split(',').map((x) => x.trim()).filter(Boolean));
}
const mongoose = require('mongoose');
const { directUri, isDnsError } = require('./lib/atlas-dns');

// "npm run start:local": isi laptop ka MongoDB, internet ke baghair
const LOCAL_URI = 'mongodb://127.0.0.1:27017/agentfence';
if (process.argv.includes('--local')) process.env.MONGODB_URI = LOCAL_URI;

// .env mein MONGODB_URI likhein, jaise: mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/agentfence
async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is missing. Add it to the .env file (see .env.example).');
  const options = { serverSelectionTimeoutMS: 15000 };
  // Vercel par har naya server jaldi tayyar ho: indexes "npm run migrate" bana chuka hai, dobara check nahi karte
  if (process.env.VERCEL) Object.assign(options, { autoIndex: false, autoCreate: false, maxPoolSize: 10, minPoolSize: 3 });
  try { await mongoose.connect(uri, options); } catch (e) {
    if (!/^mongodb\+srv:/.test(uri) || !isDnsError(e)) throw e;
    console.log('This internet cannot look up the Atlas address. Trying another way...');
    await mongoose.disconnect().catch(() => {});
    await mongoose.connect((await directUri(uri)).uri, options);
  }
  return mongoose.connection;
}

module.exports = { connectDB, mongoose, LOCAL_URI };
