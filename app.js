require('dotenv').config();
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');

const authRoutes = require('./routes/auth');
const poRoutes = require('./routes/po');

const app = express();

// ─── Database Connection (cached promise for Vercel serverless) ──────────────
let connectPromise = null;

async function connectDB() {
  if (mongoose.connection.readyState === 1 && mongoose.connection.db) return;
  if (!connectPromise) {
    connectPromise = mongoose
      .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
      .then(() => {
        console.log(`[${new Date().toISOString()}] MongoDB connected`);
      })
      .catch((err) => {
        connectPromise = null;
        throw err;
      });
  }
  await connectPromise;
}

// Attempt connection on startup (non-blocking)
connectDB().catch((err) =>
  console.error(`[${new Date().toISOString()}] DB init error: ${err.message}`)
);

// ─── View Engine ─────────────────────────────────────────────────────────────
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ─── Core Middleware ─────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true })); // parses line_items[0][sku] form fields
app.use(express.json());
app.use(cookieParser());

// Ensure DB is connected on every request (critical for Vercel cold starts)
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    console.error(`[${new Date().toISOString()}] DB error on request: ${err.message}`);
    next(err);
  }
});

// ─── Template Helpers (available in all EJS views via res.locals) ─────────────
app.use((req, res, next) => {
  // Paise → ₹ display string  (12000 paise → "₹120.00")
  res.locals.formatCurrency = (paise) => {
    if (paise === null || paise === undefined) return '—';
    return (
      '₹' +
      (paise / 100).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  };

  // ISO date YYYY-MM-DD → DD-MM-YYYY display
  res.locals.formatDate = (dateStr) => {
    if (!dateStr) return '—';
    const parts = dateStr.split('-');
    if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
    return dateStr;
  };

  // Paise → decimal string for form inputs  (12000 → "120.00")
  res.locals.paiseToCurrencyInput = (paise) => {
    if (paise === null || paise === undefined) return '';
    return (paise / 100).toFixed(2);
  };

  next();
});

// ─── Routes ──────────────────────────────────────────────────────────────────
app.use('/', authRoutes);
app.use('/pos', poRoutes);

// ─── Health Check ─────────────────────────────────────────────────────────────
// Returns OK only when the app is up AND can reach the database.
app.get('/health', async (req, res) => {
  try {
    await mongoose.connection.db.admin().ping();
    res.json({
      status: 'OK',
      db: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      status: 'ERROR',
      db: 'disconnected',
      error: err.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// ─── 404 Handler ─────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).render('error', {
    title: '404 — Not Found',
    message: 'The page you are looking for does not exist.',
    user: req.user || null,
  });
});

// ─── Global Error Handler (users never see stack traces) ─────────────────────
app.use((err, req, res, next) => {
  const ts = new Date().toISOString();
  console.error(`[${ts}] ERROR ${err.status || 500}: ${err.message}`);
  if (process.env.NODE_ENV !== 'production') console.error(err.stack);

  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).render('error', {
      title: 'File Too Large',
      message: 'PDF must be under 5 MB. Please upload a smaller file.',
      user: req.user || null,
    });
  }

  res.status(err.status || 500).render('error', {
    title: 'Something Went Wrong',
    message:
      process.env.NODE_ENV === 'production'
        ? 'An unexpected error occurred. Please try again later.'
        : err.message,
    user: req.user || null,
  });
});

module.exports = app;

// ─── Local Dev Server ─────────────────────────────────────────────────────────
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () =>
    console.log(`[${new Date().toISOString()}] Server at http://localhost:${PORT}`)
  );
}
