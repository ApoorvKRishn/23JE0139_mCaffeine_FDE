const jwt = require('jsonwebtoken');

/**
 * Verifies the JWT stored in the httpOnly `token` cookie.
 * Rule 1: A request with no valid login is refused (401).
 * For browser HTML navigation, redirects to /login; for API/JSON calls, returns 401 JSON.
 */
function requireAuth(req, res, next) {
  const token = req.cookies && req.cookies.token;
  const wantsJson =
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html'));

  if (!token) {
    if (wantsJson) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    return res.status(401).redirect('/login');
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = {
      userId: decoded.userId,
      username: decoded.username,
      roles: decoded.roles || [],
    };
    res.locals.user = req.user;
    return next();
  } catch (err) {
    res.clearCookie('token');
    if (wantsJson) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }
    return res.status(401).redirect('/login');
  }
}

/**
 * Enforces that req.user has at least the specified role.
 * Rule 2: Only Approvers can approve or reject (403 for anyone else).
 */
function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || !Array.isArray(req.user.roles) || !req.user.roles.includes(role)) {
      const wantsJson =
        req.xhr ||
        (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html'));
      if (wantsJson) {
        return res.status(403).json({ error: `Forbidden: requires ${role} role` });
      }
      return res.status(403).render('error', {
        title: '403 — Forbidden',
        message: `You do not have permission to perform this action (requires ${role} role).`,
        user: req.user || null,
      });
    }
    return next();
  };
}

module.exports = { requireAuth, requireRole };
