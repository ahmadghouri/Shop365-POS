const { unauthorized, forbidden } = require('../lib/errors');
const { verifyAccessToken } = require('../lib/tokens');
const { checkPermission, hasAccess } = require('../models/User');
const sessionService = require('../services/session.service');

function readBearerToken(req) {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  return scheme === 'Bearer' && token ? token : null;
}

/**
 * Requires a valid access token for an active session.
 * The session lookup makes logout and "sign out all devices" take effect
 * immediately instead of waiting for the access token to expire.
 */
async function authenticate(req, res, next) {
  const token = readBearerToken(req);
  if (!token) {
    throw unauthorized('AUTH_REQUIRED', 'Authentication required');
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw unauthorized('ACCESS_TOKEN_EXPIRED', 'Access token expired');
    }
    throw unauthorized('INVALID_ACCESS_TOKEN', 'Invalid access token');
  }

  const active = await sessionService.isSessionActive({
    sessionId: payload.sid,
    userId: payload.sub,
  });
  if (!active) {
    throw unauthorized('SESSION_REVOKED', 'Your session has ended. Please sign in again.');
  }

  req.auth = { userId: payload.sub, role: payload.role, sessionId: payload.sid };
  next();
}

/** Use after `authenticate`. Allows only the listed roles. */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return next(forbidden());
    }
    return next();
  };
}

const permissionDenied = () =>
  forbidden('PERMISSION_DENIED', 'The owner has turned this off for your account.');

/** Throws 403 PERMISSION_DENIED when `key` is switched off for this user. */
async function assertPermission(auth, key) {
  if (!(await checkPermission(auth, key))) {
    throw permissionDenied();
  }
}

/** Use after `authenticate` and any role guard. Applies the user's switches on every request. */
function requirePermission(key) {
  return async (req, res, next) => {
    await assertPermission(req.auth, key);
    next();
  };
}

/** Use after `authenticate`. Opens an area to management, and to a cashier with any of `keys` on. */
function requireAccess(...keys) {
  return async (req, res, next) => {
    if (!(await hasAccess(req.auth, keys))) {
      throw permissionDenied();
    }
    next();
  };
}

module.exports = { authenticate, requireRole, requirePermission, requireAccess, assertPermission };
