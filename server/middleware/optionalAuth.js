const jwt = require('jsonwebtoken');
const Employee = require('../employee/models/Employee');
const Employer = require('../employer/models/Employer');
const cacheService = require('../services/cacheService');

/**
 * Optional Auth Middleware
 * If a valid token is present in Authorization header:
 * - Decodes token
 * - Looks up user in L1/Redis auth cache first, then Employee or Employer collection
 * - Attaches req.user and req.userType ('employee' | 'employer' | 'consultant')
 * If no token or token is invalid/expired:
 * - Leaves req.user = null and sets req.userType = 'guest'
 * Never blocks the request with 401.
 */
const optionalAuth = async (req, res, next) => {
  let token = null;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token || token === 'undefined' || token === 'null') {
    req.user = null;
    req.userType = 'guest';
    return next();
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret123');
    if (!decoded || !decoded.id) {
      req.user = null;
      req.userType = 'guest';
      return next();
    }

    // Reuse already-warmed auth caches first (0ms L1 hit during normal navigation)
    const cachedEmp = await cacheService.get(`auth:employee:${decoded.id}`, { l1TtlSeconds: 120 });
    if (cachedEmp) {
      req.user = cachedEmp;
      req.userType = 'employee';
      return next();
    }

    const cachedEmpr = await cacheService.get(`auth:employer:${decoded.id}`, { l1TtlSeconds: 120 });
    if (cachedEmpr) {
      req.user = cachedEmpr;
      req.userType = cachedEmpr.isConsultant ? 'consultant' : 'employer';
      return next();
    }

    const resolved = await cacheService.getOrSet(
      `auth:optional:${decoded.id}`,
      async () => {
        const employee = await Employee.findById(decoded.id).select('name email mobile').lean();
        if (employee) {
          employee.id = String(employee._id);
          return { user: employee, userType: 'employee' };
        }
        const employer = await Employer.findById(decoded.id).select('fullName email mobile isConsultant').lean();
        if (employer) {
          employer.id = String(employer._id);
          return { user: employer, userType: employer.isConsultant ? 'consultant' : 'employer' };
        }
        return null;
      },
      { ttlSeconds: 120, l1TtlSeconds: 120, cacheNull: true }
    );

    if (resolved && resolved.user) {
      req.user = resolved.user;
      req.userType = resolved.userType;
      return next();
    }

    // 3. User not found in either collection
    req.user = null;
    req.userType = 'guest';
    return next();
  } catch (error) {
    // Expired or invalid token - proceed gracefully as guest
    req.user = null;
    req.userType = 'guest';
    return next();
  }
};

module.exports = optionalAuth;
