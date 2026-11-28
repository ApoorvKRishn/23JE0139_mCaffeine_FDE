require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const TEST_USERS = [
  { username: 'creator1', roles: ['creator'] },
  { username: 'creator2', roles: ['creator'] },
  { username: 'approver1', roles: ['approver'] },
  { username: 'lead1', roles: ['creator', 'approver'] },
];

async function seed() {
  if (!process.env.MONGODB_URI) {
    console.error('Missing MONGODB_URI in environment.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log('Connected to MongoDB');

  const passwordHash = await bcrypt.hash('Test@1234', 10);

  for (const u of TEST_USERS) {
    await User.findOneAndUpdate(
      { username: u.username },
      { username: u.username, passwordHash, roles: u.roles },
      { upsert: true, new: true }
    );
    console.log(`Seeded user: ${u.username} (${u.roles.join(', ')})`);
  }

  await mongoose.disconnect();
  console.log('Seed complete.');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
