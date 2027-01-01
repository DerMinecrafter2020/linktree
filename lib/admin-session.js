'use strict';

const DAY = 86400000;
const configured = Number(process.env.SESSION_MAX_AGE_MS);
const maxAge = Number.isSafeInteger(configured) && configured > 0 ? Math.min(DAY, configured) : DAY;

// Auch bei aktiver Nutzung und auf öffentlichen Routen gilt die feste Anmeldefrist.
function enforceExpiry(req, res, next) {
  const session = req.session;
  if (!session?.userId || (Number.isSafeInteger(session.loginAt) &&
      session.loginAt <= Date.now() && session.loginAt + maxAge > Date.now())) return next();
  session.regenerate(err => {
    if (err) return next(err);
    res.clearCookie('openweb.sid', { path: '/' });
    next();
  });
}

module.exports = { maxAge, enforceExpiry };
