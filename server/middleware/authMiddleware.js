const jwt = require('jsonwebtoken');
const Employee = require('../employee/models/Employee');
const { userApiRateLimiter } = require('./rateLimiters');
const { respondIfAccountBlocked } = require('../utils/accountStatus');
const cacheService = require('../services/cacheService');

const protectEmployee = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      // Get user from L1+L2 cache or DB
      req.employee = await cacheService.getOrSet(
        `auth:employee:${decoded.id}`,
        async () => {
          const doc = await Employee.findById(decoded.id).select('-password').lean();
          if (doc && doc._id) doc.id = String(doc._id);
          return doc || null;
        },
        { ttlSeconds: 120, l1TtlSeconds: 120 }
      );
      if (!req.employee) {
        return res.status(401).json({ message: 'Not authorized, user not found' });
      }
      if (respondIfAccountBlocked(req.employee.account, res)) return;

      return userApiRateLimiter(req, res, next);
    } catch (error) {
      console.warn("Auth Middleware warning (invalid or expired token):", error.message);
      return res.status(401).json({ message: 'Not authorized, token failed' });
    }
  }

  if (!token) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }
};

const Employer = require('../employer/models/Employer');

const protectEmployer = async (req, res, next) => {
  let token;

  if (
    (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) ||
    req.query.token
  ) {
    try {
      token = req.headers.authorization?.startsWith('Bearer')
        ? req.headers.authorization.split(' ')[1]
        : req.query.token;
      if (!token || token === 'undefined' || token === 'null') {
        return res.status(401).json({ message: 'Not authorized, invalid token' });
      }
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret123');

      req.user = await cacheService.getOrSet(
        `auth:employer:${decoded.id}`,
        async () => {
          const doc = await Employer.findById(decoded.id).select('-password').lean();
          if (doc && doc._id) doc.id = String(doc._id);
          return doc || null;
        },
        { ttlSeconds: 120, l1TtlSeconds: 120 }
      );
      if (!req.user) {
        return res.status(401).json({ message: 'Not authorized, employer not found' });
      }
      if (respondIfAccountBlocked(req.user.account, res)) return;
      req.employer = req.user;
      return userApiRateLimiter(req, res, next);
    } catch (error) {
      console.warn("Auth Middleware warning (invalid or expired token):", error.message);
      return res.status(401).json({ message: 'Not authorized, token failed' });
    }
  }

  if (!token) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }
};

module.exports = { protectEmployee, protectEmployer };
