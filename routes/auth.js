const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET / -> redirect to /pos (if logged in) or /login
router.get('/', (req, res) => {
  if (req.cookies && req.cookies.token) {
    return res.redirect(303, '/pos');
  }
  return res.redirect('/login');
});

// GET /login
router.get('/login', (req, res) => {
  res.render('login', {
    title: 'Login — PEP Brands PO Portal',
    error: null,
    username: '',
    user: null,
  });
});

// POST /login
router.post('/login', async (req, res, next) => {
  try {
    const username = (req.body.username || '').trim().toLowerCase();
    const password = req.body.password || '';

    if (!username || !password) {
      return res.status(400).render('login', {
        title: 'Login — PEP Brands PO Portal',
        error: 'Username and password are required.',
        username,
        user: null,
      });
    }

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(401).render('login', {
        title: 'Login — PEP Brands PO Portal',
        error: 'Invalid username or password.',
        username,
        user: null,
      });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).render('login', {
        title: 'Login — PEP Brands PO Portal',
        error: 'Invalid username or password.',
        username,
        user: null,
      });
    }

    const token = jwt.sign(
      {
        userId: user._id.toString(),
        username: user.username,
        roles: user.roles,
      },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000,
    });

    return res.redirect(303, '/pos');
  } catch (err) {
    return next(err);
  }
});

// GET /logout
router.get('/logout', (req, res) => {
  res.clearCookie('token');
  res.redirect('/login');
});

module.exports = router;
