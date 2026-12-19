const cacheService = require('./cacheService');

const WARM_COOLDOWN_MS = 25000;
const recentWarms = new Map();

const shouldSkipWarm = (scopeKey) => {
  const now = Date.now();
  const prev = recentWarms.get(scopeKey);
  if (prev && now - prev < WARM_COOLDOWN_MS) {
    return true;
  }
  recentWarms.set(scopeKey, now);
  if (recentWarms.size > 2000) {
    const oldestKey = recentWarms.keys().next().value;
    if (oldestKey) recentWarms.delete(oldestKey);
  }
  return false;
};

const toPlainUser = (doc) => {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  delete plain.password;
  if (plain._id && !plain.id) {
    plain.id = String(plain._id);
  }
  return plain;
};

const invokeWarm = (handler, reqOverrides = {}) => new Promise((resolve) => {
  const req = {
    headers: {},
    query: {},
    params: {},
    body: {},
    ...reqOverrides,
  };
  let settled = false;
  const finish = () => {
    if (!settled) {
      settled = true;
      resolve();
    }
  };
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json() {
      finish();
      return this;
    },
    send() {
      finish();
      return this;
    },
    end() {
      finish();
      return this;
    },
  };
  try {
    Promise.resolve(handler(req, res)).then(finish).catch(finish);
  } catch {
    finish();
  }
});

/**
 * Warm L1 + Redis caches for a logged-in employer/consultant across all portal endpoints.
 * Safe to invoke asynchronously in background; errors are swallowed.
 */
const warmEmployerCaches = async (employerDoc) => {
  const employer = toPlainUser(employerDoc);
  const id = employer?.id || (employer?._id ? String(employer._id) : '');
  if (!id || shouldSkipWarm(`employer:${id}`)) return;

  try {
    await cacheService.set(`auth:employer:${id}`, employer, 120, 120);

    const { getMe, getSecurityStatus } = require('../employer/controllers/authController');
    const { getVerificationStatus } = require('../controllers/verificationController');
    const {
      getEmployerJobs,
      getApplicationsForEmployer,
      getDailyJobQuota,
    } = require('../employer/controllers/jobController');
    const { getAllEmployees } = require('../employer/controllers/employeeController');
    const { getUnreadCount, getConversations } = require('../employer/controllers/messageController');
    const { getMySupportRequests } = require('../controllers/supportController');

    const baseReq = { user: employer, employer };
    const tasks = [
      invokeWarm(getMe, baseReq),
      invokeWarm(getSecurityStatus, baseReq),
      invokeWarm(getVerificationStatus, baseReq),
      invokeWarm(getEmployerJobs, baseReq),
      invokeWarm(getApplicationsForEmployer, baseReq),
      invokeWarm(getDailyJobQuota, baseReq),
      invokeWarm(getUnreadCount, baseReq),
      invokeWarm(getConversations, baseReq),
    ];

    if (employer.verification?.status === 'verified') {
      tasks.push(invokeWarm(getAllEmployees, baseReq));
    }

    if (employer.email) {
      const phone10 = String(employer.mobile || '').replace(/\D/g, '').slice(-10);
      tasks.push(
        invokeWarm(getMySupportRequests, {
          user: employer,
          query: {
            email: String(employer.email).trim().toLowerCase(),
            ...(phone10 ? { phone: phone10 } : {}),
          },
        })
      );
    }

    await Promise.allSettled(tasks);
  } catch {
    // Non-fatal background warm
  }
};

/**
 * Warm L1 + Redis caches for a logged-in employee across all portal endpoints.
 * Safe to invoke asynchronously in background; errors are swallowed.
 */
const warmEmployeeCaches = async (employeeDoc) => {
  const employee = toPlainUser(employeeDoc);
  const id = employee?.id || (employee?._id ? String(employee._id) : '');
  if (!id || shouldSkipWarm(`employee:${id}`)) return;

  try {
    await cacheService.set(`auth:employee:${id}`, employee, 120, 120);

    const { getProfile } = require('../employee/controllers/profileController');
    const { getSecurityStatus } = require('../employee/controllers/authController');
    const { getMyApplications } = require('../employee/controllers/jobController');
    const { getUnreadCount, getConversations } = require('../employee/controllers/messageController');
    const { getMySupportRequests } = require('../controllers/supportController');

    const baseReq = { employee };
    const tasks = [
      invokeWarm(getProfile, baseReq),
      invokeWarm(getSecurityStatus, baseReq),
      invokeWarm(getMyApplications, baseReq),
      invokeWarm(getUnreadCount, baseReq),
      invokeWarm(getConversations, baseReq),
    ];

    if (employee.email) {
      const phone10 = String(employee.mobile || '').replace(/\D/g, '').slice(-10);
      tasks.push(
        invokeWarm(getMySupportRequests, {
          user: employee,
          query: {
            email: String(employee.email).trim().toLowerCase(),
            ...(phone10 ? { phone: phone10 } : {}),
          },
        })
      );
    }

    await Promise.allSettled(tasks);
  } catch {
    // Non-fatal background warm
  }
};

/**
 * Warm recent active public job detail payloads in L1 + Redis.
 */
const warmPublicJobDetails = async (limit = 25) => {
  try {
    const Job = require('../models/Job');
    const { getJobById } = require('../employee/controllers/jobController');
    const jobs = await Job.find({ status: 'Active' })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('_id')
      .lean();

    if (!jobs || jobs.length === 0) return;

    await Promise.allSettled(
      jobs.map((job) =>
        invokeWarm(getJobById, {
          params: { id: String(job._id) },
          query: {},
          headers: {},
        })
      )
    );
  } catch {
    // Non-fatal background warm
  }
};

const scheduleEmployerWarm = (employerDoc) => {
  if (!employerDoc) return;
  setImmediate(() => {
    warmEmployerCaches(employerDoc);
  });
};

const scheduleEmployeeWarm = (employeeDoc) => {
  if (!employeeDoc) return;
  setImmediate(() => {
    warmEmployeeCaches(employeeDoc);
  });
};

module.exports = {
  warmEmployerCaches,
  warmEmployeeCaches,
  warmPublicJobDetails,
  scheduleEmployerWarm,
  scheduleEmployeeWarm,
};
