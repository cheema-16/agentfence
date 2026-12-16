require('dotenv').config();

// Agar aap ke internet ka DNS Atlas (mongodb+srv) nahi dhoondta to .env mein likhein: DNS_SERVERS=8.8.8.8,1.1.1.1
if (process.env.DNS_SERVERS) {
  require('dns').setServers(process.env.DNS_SERVERS.split(',').map((x) => x.trim()).filter(Boolean));
}
const mongoose = require('mongoose');

// .env mein MONGODB_URI likhein, jaise: mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/agentfence
async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is missing. Add it to the .env file (see .env.example).');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  return mongoose.connection;
}

module.exports = { connectDB, mongoose };
