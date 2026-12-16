// MongoDB se connection check:  npm run testdb
const { connectDB, mongoose } = require('./database');
const { Scenario } = require('./models');

(async () => {
  await connectDB();
  console.log('Connected to MongoDB database:', mongoose.connection.name);
  console.log('Scenarios in database:', await Scenario.countDocuments());
  await mongoose.disconnect();
})().catch((err) => { console.error('Connection failed:', err.message); process.exit(1); });
