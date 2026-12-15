const { rateLimit } = require('express-rate-limit');
const { tooManyRequests } = require('../lib/errors');

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
// Sign-in and refresh have their own limiters, so a busy screen using up the general API limit
// cannot sign staff out. Paths are relative to the `/api` mount.
const OWN_LIMIT_PATHS = new Set(['/auth/login', '/auth/refresh']);

function createLimiter(limit, options = {}) {
  return rateLimit({
    windowMs: FIFTEEN_MINUTES_MS,
    limit,
    ...options,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) => next(tooManyRequests()),
  });
}

/**
 * Each call creates fresh in-memory stores.
 * NOTE: the memory store is per process. Use a shared store (for example
 * Redis) when running more than one API instance.
 */
function createRateLimiters({ apiMax, authMax, refreshMax }) {
  return {
    api: createLimiter(apiMax, { skip: (req) => OWN_LIMIT_PATHS.has(req.path) }),
    auth: createLimiter(authMax),
    // Only failed sign-ins count, so staff signing in all day never hit the limit.
    login: createLimiter(authMax, { skipSuccessfulRequests: true }),
    refresh: createLimiter(refreshMax),
  };
}

module.exports = { createRateLimiters };
