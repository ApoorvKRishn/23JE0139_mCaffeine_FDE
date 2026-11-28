const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    // Passwords hashed with bcryptjs (10 rounds) — never stored plain
    passwordHash: {
      type: String,
      required: true,
    },
    roles: [
      {
        type: String,
        enum: ['creator', 'approver'],
      },
    ],
  },
  { timestamps: true }
);

// Guard against model re-registration in Vercel serverless warm instances
module.exports = mongoose.models.User || mongoose.model('User', userSchema);
