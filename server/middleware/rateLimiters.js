const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const SecurityEvent = require('../models/SecurityEvent');
const Employee = require('../employee/models/Employee');
const Employer = require('../employer/models/Employer');

const getAccount = (req) => {
  if (req.employee) return { user: req.employee, role: 'candidate' };
  if (req.user && req.user.isConsultant) return { user: req.user, role: 'consultant' };
  if (req.user) return { user: req.user, role: 'employer' };
  return null;
};

const ipAuthRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'Too many authentication requests. Please try again later.'
  }
});

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const AUTO_BLOCK_WINDOW_MS = 10 * 60 * 1000;
const AUTO_BLOCK_STRIKE_THRESHOLD = 5;

// Synchronous per-process guard so concurrent 429s in the same 60s window
// record at most one RATE_LIMIT strike instead of multiple strikes per burst.
const recentStrikeByAccount = new Map();

const recordRateLimitStrike = async (account, req) => {
  const strikeKey = `${account.role}:${account.user._id}`;
  const now = Date.now();
  const lastStrikeAt = recentStrikeByAccount.get(strikeKey);
  if (lastStrikeAt && now - lastStrikeAt < RATE_LIMIT_WINDOW_MS) {
    return;
  }

  recentStrikeByAccount.set(strikeKey, now);
  if (recentStrikeByAccount.size > 5000) {
    for (const [key, ts] of recentStrikeByAccount.entries()) {
      if (now - ts >= RATE_LIMIT_WINDOW_MS) {
        recentStrikeByAccount.delete(key);
      }
    }
  }

  const eventDetails = {
    userId: account.user._id,
    role: account.role,
    type: 'RATE_LIMIT',
    ip: req.ip || '',
    path: req.originalUrl || req.path,
    note: 'Authenticated API request limit exceeded'
  };

  try {
    const existingWindowStrike = await SecurityEvent.exists({
      userId: account.user._id,
      role: account.role,
      type: 'RATE_LIMIT',
      createdAt: { $gte: new Date(now - RATE_LIMIT_WINDOW_MS) }
    });
    if (existingWindowStrike) {
      return;
    }

    await SecurityEvent.create(eventDetails);

    const recentRateLimits = await SecurityEvent.countDocuments({
      userId: account.user._id,
      role: account.role,
      type: 'RATE_LIMIT',
      createdAt: { $gte: new Date(now - AUTO_BLOCK_WINDOW_MS) }
    });

    if (recentRateLimits >= AUTO_BLOCK_STRIKE_THRESHOLD) {
      const UserModel = account.role === 'candidate' ? Employee : Employer;
      const blockedUser = await UserModel.findOneAndUpdate(
        { _id: account.user._id, 'account.status': { $ne: 'blocked' } },
        {
          $set: {
            'account.status': 'blocked',
            'account.blockReason': 'Suspicious activity: too many requests',
            'account.blockedAt': new Date(),
            'account.blockedBy': 'system',
            'account.blockedByEmail': '',
            'account.unblockedAt': null
          }
        },
        { new: true }
      );
      if (blockedUser) {
        await SecurityEvent.create({
          ...eventDetails,
          type: 'AUTO_BLOCK',
          note: 'Automatically blocked after five rate-limit events within ten minutes'
        });
      }
    }
  } catch (error) {
    recentStrikeByAccount.delete(strikeKey);
    console.error('[Security] Failed to record rate-limit event:', error.message);
  }
};

const userApiRateLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const account = getAccount(req);
    return account?.user?._id
      ? `account:${account.user._id}`
      : ipKeyGenerator(req.ip);
  },
  skip: (req) => Boolean(req.admin),
  handler: async (req, res) => {
    const account = getAccount(req);
    if (account?.user?._id) {
      await recordRateLimitStrike(account, req);
    }

    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.'
    });
  }
});

module.exports = {
  ipAuthRateLimiter,
  userApiRateLimiter,
  recordRateLimitStrike,
  _recentStrikeByAccount: recentStrikeByAccount
};
