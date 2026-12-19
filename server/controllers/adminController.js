const Employee = require('../employee/models/Employee');
const Employer = require('../employer/models/Employer');
const Job = require('../models/Job');
const Application = require('../models/Application');
const SiteSettings = require('../models/SiteSettings');

const escapeRegex = (value = '') => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const applyAccountStatusFilter = (query, status) => {
  if (status === 'blocked') {
    query['account.status'] = 'blocked';
  } else if (status === 'active') {
    query.$and = [
      ...(query.$and || []),
      { $or: [{ 'account.status': 'active' }, { 'account.status': { $exists: false } }] }
    ];
  }
};

// @desc    Get Admin Dashboard Stats & Activity Overview
// @route   GET /api/admin/stats
// @access  Admin
exports.getDashboardStats = async (req, res) => {
  try {
    const cacheService = require('../services/cacheService');
    const daysRange = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 90);

    const payload = await cacheService.getOrSet(
      `admin:stats:${daysRange}`,
      async () => {
        const existingJobIds = await Job.distinct('_id');
        const verifiedEmployerIds = await Employer.find({
          $or: [
            { 'verification.status': 'verified' },
            { isVerified: true }
          ]
        }).distinct('_id');

        const startDate = new Date();
        startDate.setDate(startDate.getDate() - (daysRange - 1));
        startDate.setHours(0, 0, 0, 0);

        const dateGroupPipeline = [
          { $match: { createdAt: { $gte: startDate } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              count: { $sum: 1 }
            }
          }
        ];

        const [
          totalEmployees,
          totalEmployers,
          totalJobs,
          activeJobs,
          unverifiedJobs,
          closedJobs,
          totalApplications,
          recentEmployees,
          recentEmployers,
          recentJobs,
          recentApplications,
          empTrendRows,
          emprTrendRows,
          appTrendRows
        ] = await Promise.all([
          Employee.countDocuments(),
          Employer.countDocuments(),
          Job.countDocuments(),
          Job.countDocuments({ status: 'Active', employerId: { $in: verifiedEmployerIds } }),
          Job.countDocuments({ status: 'Active', employerId: { $nin: verifiedEmployerIds } }),
          Job.countDocuments({ status: 'Closed' }),
          Application.countDocuments({ jobId: { $in: existingJobIds } }),
          Employee.find()
            .sort({ createdAt: -1 })
            .limit(5)
            .select('name email mobile designation location createdAt lastLogin avatar account')
            .lean(),
          Employer.find()
            .sort({ createdAt: -1 })
            .limit(5)
            .select('fullName email mobile companyName industry location createdAt lastLogin account isConsultant verification isVerified')
            .lean(),
          Job.find()
            .sort({ createdAt: -1 })
            .limit(5)
            .populate('employerId', 'fullName companyName email mobile phone countryCode location isConsultant verification isVerified')
            .lean(),
          Application.find()
            .sort({ createdAt: -1 })
            .limit(5)
            .populate('jobId', 'title company location')
            .populate('employeeId', 'name email mobile')
            .populate('employerId', 'companyName fullName email mobile phone countryCode')
            .lean(),
          Employee.aggregate(dateGroupPipeline),
          Employer.aggregate(dateGroupPipeline),
          Application.aggregate(dateGroupPipeline)
        ]);

        const empMap = Object.fromEntries(empTrendRows.map(r => [r._id, r.count]));
        const emprMap = Object.fromEntries(emprTrendRows.map(r => [r._id, r.count]));
        const appMap = Object.fromEntries(appTrendRows.map(r => [r._id, r.count]));

        const registrationTrends = [];
        let periodCandidates = 0;
        let periodEmployers = 0;
        let periodApplications = 0;
        let maxDayActivity = -1;
        let peakDayLabel = '';

        for (let i = daysRange - 1; i >= 0; i--) {
          const d = new Date();
          d.setDate(d.getDate() - i);
          const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
          const isoKey = [
            dayStart.getFullYear(),
            String(dayStart.getMonth() + 1).padStart(2, '0'),
            String(dayStart.getDate()).padStart(2, '0')
          ].join('-');

          const empCount = empMap[isoKey] || 0;
          const emprCount = emprMap[isoKey] || 0;
          const appCount = appMap[isoKey] || 0;

          periodCandidates += empCount;
          periodEmployers += emprCount;
          periodApplications += appCount;

          const totalDay = empCount + emprCount + appCount;
          if (totalDay > maxDayActivity) {
            maxDayActivity = totalDay;
            peakDayLabel = dayStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          }

          const label = dayStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          const dayOfWeek = dayStart.toLocaleDateString('en-US', { weekday: 'short' });
          const fullDate = dayStart.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

          registrationTrends.push({
            date: label,
            label,
            dayOfWeek,
            fullDate,
            employees: empCount,
            employers: emprCount,
            applications: appCount,
            total: totalDay
          });
        }

        return {
          totals: {
            totalEmployees,
            totalEmployers,
            totalJobs,
            activeJobs,
            unverifiedJobs,
            closedJobs,
            totalApplications
          },
          trendsSummary: {
            daysRange,
            periodCandidates,
            periodEmployers,
            periodApplications,
            peakDay: peakDayLabel,
            peakCount: maxDayActivity,
            avgPerDay: (periodCandidates / daysRange).toFixed(1)
          },
          recentEmployees,
          recentEmployers,
          recentJobs,
          recentApplications,
          registrationTrends
        };
      },
      { ttlSeconds: 60, l1TtlSeconds: 20 }
    );

    res.json({
      success: true,
      data: payload
    });
  } catch (error) {
    console.error('Error fetching admin dashboard stats:', error);
    res.status(500).json({ success: false, message: 'Server error fetching statistics', error: error.message });
  }
};

// @desc    Get all registered employees with profile details & application counts
// @route   GET /api/admin/employees
// @access  Admin
exports.getAllEmployees = async (req, res) => {
  try {
    const cacheService = require('../services/cacheService');
    const { experience, sourceType, jobId, employerId, status } = req.query;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const industry = typeof req.query.industry === 'string' ? req.query.industry : '';
    const utmSource = typeof req.query.utmSource === 'string' ? req.query.utmSource : '';
    const cacheKey = `admin:employees:${JSON.stringify({ experience, sourceType, jobId, employerId, status, search, industry, utmSource })}`;

    const enrichedEmployees = await cacheService.getOrSet(
      cacheKey,
      async () => {
        const query = {};
        if (search) {
          const searchRegex = new RegExp(escapeRegex(search), 'i');
          query.$or = [
            { name: searchRegex },
            { email: searchRegex },
            { mobile: searchRegex },
            { designation: searchRegex },
            { location: searchRegex },
            { preferredLocation: searchRegex },
            { 'acquisition.jobSnapshot.title': searchRegex },
            { 'acquisition.jobSnapshot.companyName': searchRegex },
            { 'acquisition.utmSource': searchRegex }
          ];
        }
        if (experience && experience !== 'All') query.totalExperience = experience;
        if (industry && industry !== 'All') query.industry = new RegExp(escapeRegex(industry), 'i');
        if (sourceType && sourceType !== 'All') query['acquisition.sourceType'] = sourceType;
        if (jobId && jobId !== 'All') query['acquisition.firstTouchJob'] = jobId;
        if (employerId && employerId !== 'All') query['acquisition.firstTouchEmployer'] = employerId;
        if (utmSource && utmSource !== 'All') query['acquisition.utmSource'] = new RegExp(escapeRegex(utmSource), 'i');
        if (['active', 'blocked'].includes(status)) applyAccountStatusFilter(query, status);

        const employees = await Employee.find(query)
          .select('-password')
          .populate('acquisition.firstTouchJob', 'title company location status salary createdAt employerId')
          .populate('acquisition.firstTouchEmployer', 'employerId companyName fullName email mobile location isConsultant')
          .sort({ createdAt: -1 })
          .lean();

        const employeeIds = employees.map(e => e._id);
        const applications = await Application.find({ employeeId: { $in: employeeIds } }).select('employeeId').lean();

        const applicationCountMap = {};
        applications.forEach(app => {
          const idStr = String(app.employeeId);
          applicationCountMap[idStr] = (applicationCountMap[idStr] || 0) + 1;
        });

        return employees.map(emp => {
          const acq = emp.acquisition || {};
          const job = acq.firstTouchJob || null;
          const employer = acq.firstTouchEmployer || null;

          return {
            ...emp,
            account: { ...(emp.account || {}), status: emp.account?.status || 'active' },
            id: emp._id,
            sourceType: acq.sourceType || 'direct',
            utmSource: acq.utmSource || null,
            firstTouchJob: job ? {
              _id: job._id,
              title: job.title,
              status: job.status,
              location: job.location,
              employerId: job.employerId || null
            } : (acq.jobSnapshot?.title ? {
              _id: null,
              title: acq.jobSnapshot.title,
              status: 'Closed',
              isDeleted: true
            } : null),
            firstTouchEmployer: employer ? {
              _id: employer._id,
              employerId: employer.employerId || null,
              companyName: employer.companyName || employer.fullName,
              fullName: employer.fullName,
              email: employer.email,
              mobile: employer.mobile,
              location: employer.location,
              isConsultant: employer.isConsultant || false
            } : (acq.jobSnapshot?.companyName ? {
              _id: null,
              employerId: null,
              companyName: acq.jobSnapshot.companyName,
              isDeleted: true
            } : null),
            applicationsCount: applicationCountMap[String(emp._id)] || 0
          };
        });
      },
      { ttlSeconds: 30, l1TtlSeconds: 10 }
    );

    res.json({
      success: true,
      count: enrichedEmployees.length,
      data: enrichedEmployees
    });
  } catch (error) {
    console.error('Error fetching employees list:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch employees', error: error.message });
  }
};

// @desc    Get single employee by ID with full details, attribution, visits & applications history
// @route   GET /api/admin/employees/:id
// @access  Admin
exports.getEmployeeById = async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id)
      .select('-password')
      .populate('acquisition.firstTouchJob')
      .populate('acquisition.firstTouchEmployer')
      .lean();

    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const applications = await Application.find({ employeeId: employee._id })
      .populate({
        path: 'jobId',
        select: 'title company location salary status details'
      })
      .populate({
        path: 'employerId',
        select: 'companyName fullName email mobile'
      })
      .sort({ createdAt: -1 })
      .lean();

    // Fetch candidate activity timeline (job link visits)
    const attributionService = require('../services/attributionService');
    const visits = await attributionService.getCandidateVisits(employee._id);

    // Format firstTouchJob full details
    let firstTouchJob = null;
    if (employee.acquisition?.firstTouchJob) {
      const job = employee.acquisition.firstTouchJob;
      firstTouchJob = {
        _id: job._id,
        title: job.title || employee.acquisition?.jobSnapshot?.title || 'Job Opening',
        company: job.company || employee.acquisition?.jobSnapshot?.companyName || '',
        employerId: job.employerId || null,
        descriptionSummary: job.details?.aboutRole || job.details?.responsibilities || job.details?.skillsRequired || 'No role summary provided.',
        location: job.location || 'Not specified',
        salaryRange: job.salary || (job.details?.salary ? `${job.details.salary} ${job.details.salaryType || ''}` : 'Not specified'),
        jobType: job.details?.employmentType || 'Full-time',
        status: job.status || 'Active',
        postedDate: job.createdAt || null,
        createdAt: job.createdAt || null,
        publicJobUrl: `/apply-job/${job._id}`,
        applicantsCount: job.applications || 0,
        isDeleted: false
      };
    } else if (employee.acquisition?.sourceType === 'job_link') {
      firstTouchJob = {
        _id: null,
        title: employee.acquisition?.jobSnapshot?.title || 'Job no longer available',
        company: employee.acquisition?.jobSnapshot?.companyName || '',
        employerId: null,
        descriptionSummary: 'This job posting was archived or removed.',
        location: 'N/A',
        salaryRange: 'N/A',
        jobType: 'N/A',
        status: 'Closed',
        postedDate: null,
        createdAt: null,
        publicJobUrl: null,
        applicantsCount: 0,
        isDeleted: true
      };
    }

    // Format employer details
    let employer = null;
    const Employer = require('../employer/models/Employer');
    const emprTargetId = employee.acquisition?.firstTouchEmployer?._id || employee.acquisition?.firstTouchEmployer || employee.acquisition?.firstTouchJob?.employerId;
    let empr = null;
    if (emprTargetId) {
      empr = await Employer.findById(emprTargetId).lean();
    }
    if (empr) {
      const totalJobs = await Job.countDocuments({ employerId: empr._id });
      employer = {
        _id: empr._id,
        employerId: empr.employerId || null,
        isConsultant: empr.isConsultant || false,
        accountType: empr.accountType || (empr.isConsultant ? 'consultant' : 'company'),
        hiringFor: empr.hiringFor || (empr.isConsultant ? 'consultant' : 'employer'),
        fullName: empr.fullName || 'Recruiter',
        companyName: empr.companyName || employee.acquisition?.jobSnapshot?.companyName || empr.fullName || 'Company',
        contactPerson: empr.fullName || 'Recruiter',
        email: empr.email || '',
        phone: empr.mobile || '',
        website: empr.website || '',
        location: empr.location || '',
        totalJobs: totalJobs,
        activeJobs: totalJobs,
        totalJobsPosted: totalJobs,
        isDeleted: false
      };
    } else if (employee.acquisition?.sourceType === 'job_link') {
      employer = {
        _id: null,
        employerId: null,
        isConsultant: false,
        fullName: 'N/A',
        companyName: employee.acquisition?.jobSnapshot?.companyName || 'Employer record no longer available',
        contactPerson: 'N/A',
        email: '',
        phone: '',
        website: '',
        location: '',
        totalJobsPosted: 0,
        isDeleted: true
      };
    }

    res.json({
      success: true,
      data: {
        ...employee,
        account: { ...(employee.account || {}), status: employee.account?.status || 'active' },
        id: employee._id,
        sourceType: employee.acquisition?.sourceType || 'direct',
        utmSource: employee.acquisition?.utmSource || null,
        firstTouchJob,
        employer,
        visits,
        applications
      }
    });
  } catch (error) {
    console.error('Error fetching employee detail:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch employee details', error: error.message });
  }
};

// @desc    Get all registered employers with jobs count and applications received
// @route   GET /api/admin/employers
// @access  Admin
exports.getAllEmployers = async (req, res) => {
  try {
    const cacheService = require('../services/cacheService');
    const { role, status } = req.query;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const industry = typeof req.query.industry === 'string' ? req.query.industry : '';
    const cacheKey = `admin:employers:${JSON.stringify({ role, status, search, industry })}`;

    const enrichedEmployers = await cacheService.getOrSet(
      cacheKey,
      async () => {
        const query = {};
        if (search) {
          const searchRegex = new RegExp(escapeRegex(search), 'i');
          query.$or = [
            { fullName: searchRegex },
            { companyName: searchRegex },
            { email: searchRegex },
            { mobile: searchRegex },
            { location: searchRegex },
            { designation: searchRegex }
          ];
        }
        if (industry && industry !== 'All') query.industry = new RegExp(escapeRegex(industry), 'i');
        if (role === 'consultant') query.isConsultant = true;
        if (role === 'employer') query.isConsultant = { $ne: true };
        if (['active', 'blocked'].includes(status)) applyAccountStatusFilter(query, status);

        const employers = await Employer.find(query)
          .select('-password')
          .sort({ createdAt: -1 })
          .lean();

        const employerIds = employers.map(e => e._id);
        const [jobs, applications] = await Promise.all([
          Job.find({ employerId: { $in: employerIds } }).lean(),
          Application.find({ employerId: { $in: employerIds } }).select('employerId').lean()
        ]);

        const jobStatsMap = {};
        const jobsByEmployerMap = {};
        jobs.forEach(job => {
          const empIdStr = String(job.employerId);
          if (!jobStatsMap[empIdStr]) {
            jobStatsMap[empIdStr] = { totalJobs: 0, activeJobs: 0, closedJobs: 0 };
            jobsByEmployerMap[empIdStr] = [];
          }
          jobStatsMap[empIdStr].totalJobs += 1;
          const statusLower = (job.status || '').toLowerCase();
          if (statusLower === 'active') jobStatsMap[empIdStr].activeJobs += 1;
          if (statusLower === 'closed') jobStatsMap[empIdStr].closedJobs += 1;
          jobsByEmployerMap[empIdStr].push(job);
        });

        const applicationCountMap = {};
        applications.forEach(app => {
          const empIdStr = String(app.employerId);
          applicationCountMap[empIdStr] = (applicationCountMap[empIdStr] || 0) + 1;
        });

        return employers.map(employer => {
          const stats = jobStatsMap[String(employer._id)] || { totalJobs: 0, activeJobs: 0, closedJobs: 0 };
          return {
            ...employer,
            canViewCandidateVideo: Boolean(employer.canViewCandidateVideo),
            account: { ...(employer.account || {}), status: employer.account?.status || 'active' },
            id: employer._id,
            totalJobs: stats.totalJobs,
            activeJobs: stats.activeJobs,
            closedJobs: stats.closedJobs,
            totalApplicationsReceived: applicationCountMap[String(employer._id)] || 0,
            jobs: jobsByEmployerMap[String(employer._id)] || []
          };
        });
      },
      { ttlSeconds: 30, l1TtlSeconds: 10 }
    );

    res.json({
      success: true,
      count: enrichedEmployers.length,
      data: enrichedEmployers
    });
  } catch (error) {
    console.error('Error fetching employers list:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch employers', error: error.message });
  }
};

// @desc    Get single employer by ID with all their posted jobs & candidate counts
// @route   GET /api/admin/employers/:id
// @access  Admin
exports.getEmployerById = async (req, res) => {
  try {
    const employer = await Employer.findById(req.params.id).select('-password').lean();
    if (!employer) {
      return res.status(404).json({ success: false, message: 'Employer not found' });
    }

    const jobs = await Job.find({ employerId: employer._id })
      .populate('employerId', 'fullName companyName email mobile phone countryCode location isConsultant verification isVerified')
      .sort({ createdAt: -1 })
      .lean();

    // Attach application counts
    const jobIds = jobs.map(j => j._id);
    const applications = await Application.find({ jobId: { $in: jobIds } }).lean();
    const appCountMap = {};
    applications.forEach(a => {
      const idStr = String(a.jobId);
      appCountMap[idStr] = (appCountMap[idStr] || 0) + 1;
    });

    const isEmpVerified = Boolean(employer.verification?.status === 'verified' || employer.isVerified === true);

    const enrichedJobs = jobs.map(j => {
      const isJobEmpVerified = (j.employerId && typeof j.employerId === 'object')
        ? Boolean(j.employerId.verification?.status === 'verified' || j.employerId.isVerified === true)
        : isEmpVerified;
      const effectiveStatus = j.status === 'Closed' ? 'Closed' : (isJobEmpVerified ? 'Active' : 'Unverified');

      return {
        ...j,
        id: j._id,
        employerId: (j.employerId && typeof j.employerId === 'object') ? j.employerId : employer,
        isEmployerVerified: isJobEmpVerified,
        effectiveStatus,
        applicationsCount: appCountMap[String(j._id)] || 0
      };
    });

    const activeJobs = enrichedJobs.filter(j => j.effectiveStatus === 'Active').length;
    const unverifiedJobs = enrichedJobs.filter(j => j.effectiveStatus === 'Unverified').length;
    const closedJobs = enrichedJobs.filter(j => (j.status || '').toLowerCase() === 'closed').length;

    res.json({
      success: true,
      data: {
        ...employer,
        account: { ...(employer.account || {}), status: employer.account?.status || 'active' },
        id: employer._id,
        totalJobs: enrichedJobs.length,
        activeJobs,
        unverifiedJobs,
        closedJobs,
        jobs: enrichedJobs
      }
    });
  } catch (error) {
    console.error('Error fetching employer detail:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch employer details', error: error.message });
  }
};

// @desc    Update Job Status (Active/Closed) by Admin
// @route   PUT /api/admin/jobs/:id/status
// @access  Admin
exports.updateJobStatusAdmin = async (req, res) => {
  try {
    const { status } = req.body;
    const job = await Job.findById(req.params.id);

    if (!job) {
      return res.status(404).json({ success: false, message: 'Job not found' });
    }

    job.status = status || (job.status === 'Active' ? 'Closed' : 'Active');
    job.statusColor = job.status === 'Active' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700';

    await job.save();

    try {
      const cacheService = require('../services/cacheService');
      await Promise.all([
        cacheService.del('jobs:public:list', `jobs:public:detail:${job._id}`),
        cacheService.delByPrefix(`employer:jobs:${job.employerId}`),
        cacheService.delByPrefix('admin:'),
        cacheService.delByPrefix('seo:'),
      ]);
    } catch (_) {}

    res.json({
      success: true,
      message: `Job status updated to ${job.status}`,
      data: job
    });
  } catch (error) {
    console.error('Error updating job status:', error);
    res.status(500).json({ success: false, message: 'Failed to update job status', error: error.message });
  }
};

// @desc    Update Employer Display Controls (Hide 'Posted by' card, Hide analytics, Candidate Video Access)
// @route   PUT /api/admin/employers/:id/controls
// @access  Admin
exports.updateEmployerControls = async (req, res) => {
  try {
    const { hidePostedByCard, hideJobAnalytics, canViewCandidateVideo } = req.body;
    const employer = await Employer.findById(req.params.id);

    if (!employer) {
      return res.status(404).json({ success: false, message: 'Employer not found' });
    }

    if (typeof hidePostedByCard !== 'undefined') {
      employer.hidePostedByCard = Boolean(hidePostedByCard);
    }
    if (typeof hideJobAnalytics !== 'undefined') {
      employer.hideJobAnalytics = Boolean(hideJobAnalytics);
    }
    if (typeof canViewCandidateVideo !== 'undefined') {
      employer.canViewCandidateVideo = Boolean(canViewCandidateVideo);
    }

    await employer.save();

    try {
      const cacheService = require('../services/cacheService');
      await Promise.all([
        cacheService.del(`auth:employer:${employer._id}`, `employer:me:${employer._id}`),
        cacheService.delByPrefix('jobs:public:'),
        cacheService.delByPrefix(`employer:apps:${employer._id}`),
        cacheService.delByPrefix(`employer:candidates_dir:${employer._id}`),
        cacheService.delByPrefix('admin:'),
      ]);
    } catch (_) {}

    res.json({
      success: true,
      message: 'Employer controls updated successfully',
      data: {
        id: employer._id,
        hidePostedByCard: employer.hidePostedByCard,
        hideJobAnalytics: employer.hideJobAnalytics,
        canViewCandidateVideo: employer.canViewCandidateVideo
      }
    });
  } catch (error) {
    console.error('Error updating employer controls:', error);
    res.status(500).json({ success: false, message: 'Failed to update employer controls', error: error.message });
  }
};

// @desc    Update candidate video approval status (approve / reject / toggle)
// @route   PUT /api/admin/employees/:id/video-approval
// @access  Admin
exports.updateEmployeeVideoApproval = async (req, res) => {
  try {
    const { id } = req.params;
    const { isVideoApproved, videoApprovalStatus, videoRejectionReason = '' } = req.body;

    const employee = await Employee.findById(id);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }

    const approved = isVideoApproved !== undefined ? Boolean(isVideoApproved) : videoApprovalStatus === 'approved';
    employee.isVideoApproved = approved;
    employee.videoApprovalStatus = approved ? 'approved' : (videoApprovalStatus || 'rejected');
    if (approved) {
      employee.videoApprovedAt = new Date();
      employee.videoRejectionReason = '';
    } else {
      employee.videoApprovedAt = null;
      employee.videoRejectionReason = String(videoRejectionReason || '').trim();
    }

    await employee.save();

    // Trigger live Google Sheet sync for candidate if needed
    try {
      const { triggerLiveCandidateSync } = require('../services/googleSheetService');
      triggerLiveCandidateSync();
    } catch (_) {}

    try {
      const cacheService = require('../services/cacheService');
      await Promise.all([
        cacheService.del(`employee:profile:${employee._id}`, `auth:employee:${employee._id}`),
        cacheService.delByPrefix('employer:candidates_dir:'),
        cacheService.delByPrefix('employer:apps:'),
        cacheService.delByPrefix('admin:'),
      ]);
    } catch (_) {}

    return res.status(200).json({
      success: true,
      message: approved ? 'Candidate video approved & made visible to employers' : 'Candidate video hidden from employers',
      data: {
        _id: employee._id,
        id: employee._id,
        isVideoApproved: employee.isVideoApproved,
        videoApprovalStatus: employee.videoApprovalStatus,
        videoApprovedAt: employee.videoApprovedAt,
        videoRejectionReason: employee.videoRejectionReason
      }
    });
  } catch (error) {
    console.error('Error updating candidate video approval:', error);
    return res.status(500).json({ success: false, message: 'Failed to update video approval', error: error.message });
  }
};

// @desc    Get Global Site Settings
// @route   GET /api/admin/site-settings
// @access  Public / Admin
exports.getSiteSettings = async (req, res) => {
  try {
    const cacheService = require('../services/cacheService');
    const settings = await cacheService.getOrSet(
      'site:settings',
      async () => {
        let doc = await SiteSettings.findOne().lean();
        if (!doc) {
          const created = await SiteSettings.create({ hidePostedByCardGlobally: false });
          doc = created.toObject ? created.toObject() : created;
        }
        return doc;
      },
      { ttlSeconds: 300, l1TtlSeconds: 60 }
    );
    res.json({
      success: true,
      data: settings
    });
  } catch (error) {
    console.error('Error fetching site settings:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch site settings', error: error.message });
  }
};

// @desc    Update Global Site Settings
// @route   PUT /api/admin/site-settings
// @access  Admin
exports.updateSiteSettings = async (req, res) => {
  try {
    const { hidePostedByCardGlobally, dailyJobLimitEnabled, maxJobsPerDay, limitErrorMessage } = req.body;
    let settings = await SiteSettings.findOne();
    if (!settings) {
      settings = new SiteSettings({});
    }

    if (typeof hidePostedByCardGlobally !== 'undefined') {
      settings.hidePostedByCardGlobally = Boolean(hidePostedByCardGlobally);
      // Synchronize all existing employers
      await Employer.updateMany({}, { $set: { hidePostedByCard: Boolean(hidePostedByCardGlobally) } });
    }

    if (typeof dailyJobLimitEnabled !== 'undefined') {
      settings.dailyJobLimitEnabled = Boolean(dailyJobLimitEnabled);
    }

    if (typeof maxJobsPerDay !== 'undefined') {
      const parsedMax = parseInt(maxJobsPerDay, 10);
      if (!isNaN(parsedMax) && parsedMax > 0) {
        settings.maxJobsPerDay = parsedMax;
      }
    }

    if (typeof limitErrorMessage !== 'undefined') {
      settings.limitErrorMessage = String(limitErrorMessage).trim();
    }

    if (typeof req.body.backupEmail !== 'undefined') {
      settings.backupEmail = String(req.body.backupEmail).trim().toLowerCase();
    }

    if (typeof req.body.backupFrequencyDays !== 'undefined') {
      const parsedFreq = parseInt(req.body.backupFrequencyDays, 10);
      if (!isNaN(parsedFreq) && parsedFreq > 0) {
        settings.backupFrequencyDays = parsedFreq;
      }
    }

    if (req.body.seo && typeof req.body.seo === 'object') {
      const existingSeo = settings.seo?.toObject ? settings.seo.toObject() : (settings.seo || {});
      settings.seo = { ...existingSeo, ...req.body.seo };
    }

    await settings.save();

    // Invalidate public SEO, site settings, homepage & job caches
    try {
      const { invalidateSeoCache } = require('../services/seoService');
      invalidateSeoCache();
      const cacheService = require('../services/cacheService');
      await Promise.all([
        cacheService.del('site:settings', 'homepage:config'),
        cacheService.delByPrefix('auth:employer:'),
        cacheService.delByPrefix('employer:quota:'),
        cacheService.delByPrefix('jobs:public:'),
      ]);
    } catch (_) {}

    // Trigger live employer sync
    try {
      const { triggerLiveEmployerSync } = require('../services/googleSheetService');
      triggerLiveEmployerSync();
    } catch (_) {}

    res.json({
      success: true,
      message: `Global Recruiter Card display updated to ${settings.hidePostedByCardGlobally ? 'HIDDEN (OFF)' : 'VISIBLE (ON)'} for all employers across the website`,
      data: settings
    });
  } catch (error) {
    console.error('Error updating site settings:', error);
    res.status(500).json({ success: false, message: 'Failed to update site settings', error: error.message });
  }
};

// @desc    Get Google Sheets sync status for Candidates & Employers
// @route   GET /api/admin/sheets/status
// @access  Admin
exports.getSheetsStatus = async (req, res) => {
  try {
    const { extractSpreadsheetId } = require('../services/googleSheetService');
    let settings = await SiteSettings.findOne();
    if (!settings) {
      settings = await SiteSettings.create({});
    }

    const envCand = process.env.CANDIDATES_SHEET_ID || process.env.EMPLOYEE_SHEET_ID || process.env.CANDIDATE_SHEET_URL || process.env.EMPLOYEE_SHEET_URL || '';
    const candId = settings.candidatesSheetId || (envCand ? extractSpreadsheetId(envCand) : '');
    const candUrl = settings.candidatesSheetUrl || (candId ? `https://docs.google.com/spreadsheets/d/${candId}/edit` : '');

    const envEmpr = process.env.EMPLOYERS_SHEET_ID || process.env.EMPLOYER_SHEET_ID || process.env.EMPLOYERS_SHEET_URL || process.env.EMPLOYER_SHEET_URL || '';
    const emprId = settings.employersSheetId || (envEmpr ? extractSpreadsheetId(envEmpr) : '');
    const emprUrl = settings.employersSheetUrl || (emprId ? `https://docs.google.com/spreadsheets/d/${emprId}/edit` : '');

    res.json({
      success: true,
      data: {
        serviceAccountEmail: process.env.FIREBASE_CLIENT_EMAIL || '',
        candidatesSheetUrl: candUrl,
        candidatesSheetLastSynced: settings.candidatesSheetLastSynced || null,
        employersSheetUrl: emprUrl,
        employersSheetLastSynced: settings.employersSheetLastSynced || null
      }
    });
  } catch (error) {
    console.error('Error fetching sheet status:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch sheet status', error: error.message });
  }
};

// @desc    Manually trigger sync for Candidates Google Sheet
// @route   POST /api/admin/sheets/candidates/sync
// @access  Admin
exports.syncCandidatesSheetAdmin = async (req, res) => {
  try {
    const { syncCandidatesSheet } = require('../services/googleSheetService');
    const { customUrl } = req.body || {};
    const result = await syncCandidatesSheet(customUrl);
    res.json({
      success: true,
      message: `Successfully live synced ${result.count} candidates to Google Sheet!`,
      data: result
    });
  } catch (error) {
    console.error('Error syncing candidates sheet:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to sync candidates sheet' });
  }
};

// @desc    Manually trigger sync for Employers Google Sheet
// @route   POST /api/admin/sheets/employers/sync
// @access  Admin
exports.syncEmployersSheetAdmin = async (req, res) => {
  try {
    const { syncEmployersSheet } = require('../services/googleSheetService');
    const { customUrl } = req.body || {};
    const result = await syncEmployersSheet(customUrl);
    res.json({
      success: true,
      message: `Successfully live synced ${result.count} employers to Google Sheet!`,
      data: result
    });
  } catch (error) {
    console.error('Error syncing employers sheet:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to sync employers sheet' });
  }
};

// @desc    Get all jobs for Admin
// @route   GET /api/admin/jobs
// @access  Admin
exports.getAllJobsAdmin = async (req, res) => {
  try {
    const cacheService = require('../services/cacheService');
    const { status } = req.query;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const cacheKey = `admin:jobs:${JSON.stringify({ status, search })}`;

    const enrichedJobs = await cacheService.getOrSet(
      cacheKey,
      async () => {
        const query = {};
        if (status && status !== 'All') {
          if (status === 'Closed') {
            query.status = 'Closed';
          } else if (status === 'Active' || status === 'Unverified') {
            query.status = 'Active';
          }
        }
        if (search) {
          const searchRegex = new RegExp(escapeRegex(search), 'i');
          query.$or = [
            { title: searchRegex },
            { company: searchRegex },
            { location: searchRegex }
          ];
        }
        const jobs = await Job.find(query)
          .populate('employerId', 'fullName companyName email mobile phone countryCode location isConsultant verification isVerified')
          .sort({ createdAt: -1 })
          .lean();

        const jobIds = jobs.map(j => j._id);
        const applications = await Application.find({ jobId: { $in: jobIds } }).select('jobId sourceLink utmSource').lean();
        const appCountMap = {};
        const linkStatsMap = {};
        applications.forEach(a => {
          const idStr = String(a.jobId);
          appCountMap[idStr] = (appCountMap[idStr] || 0) + 1;

          const src = String(a.sourceLink || a.utmSource || '01').trim();
          if (!linkStatsMap[idStr]) linkStatsMap[idStr] = {};
          linkStatsMap[idStr][src] = (linkStatsMap[idStr][src] || 0) + 1;
        });

        let list = jobs.map(j => {
          const idStr = String(j._id);
          const linkStats = linkStatsMap[idStr] || {};

          const shareLinks = Array.isArray(j.shareLinks) && j.shareLinks.length > 0
            ? j.shareLinks
            : [{ linkId: '01', name: '01', createdAt: j.createdAt || new Date() }];

          const enrichedLinks = shareLinks.map(l => {
            const code = l.name || l.linkId || '01';
            return {
              ...l,
              applicationsCount: linkStats[code] || linkStats[l.linkId] || 0
            };
          });

          const isEmployerVerified = Boolean(
            j.employerId && (
              j.employerId.verification?.status === 'verified' ||
              j.employerId.isVerified === true
            )
          );
          const effectiveStatus = j.status === 'Closed' ? 'Closed' : (isEmployerVerified ? 'Active' : 'Unverified');

          return {
            ...j,
            id: j._id,
            isEmployerVerified,
            effectiveStatus,
            applicationsCount: appCountMap[idStr] || 0,
            shareLinks: enrichedLinks,
            linkStats: linkStats
          };
        });

        if (status === 'Active') {
          list = list.filter(j => j.effectiveStatus === 'Active');
        } else if (status === 'Unverified') {
          list = list.filter(j => j.effectiveStatus === 'Unverified');
        }
        return list;
      },
      { ttlSeconds: 30, l1TtlSeconds: 10 }
    );

    res.json({ success: true, count: enrichedJobs.length, data: enrichedJobs });
  } catch (error) {
    console.error('Error fetching admin jobs:', error);
    res.status(500).json({ success: false, message: 'Server error fetching jobs', error: error.message });
  }
};

// @desc    Get all applications for Admin
// @route   GET /api/admin/applications
// @access  Admin
exports.getAllApplicationsAdmin = async (req, res) => {
  try {
    const cacheService = require('../services/cacheService');
    const { status, search } = req.query;
    const cacheKey = `admin:apps:${JSON.stringify({ status, search })}`;

    const filtered = await cacheService.getOrSet(
      cacheKey,
      async () => {
        const query = {};
        if (status && status !== 'All') {
          query.status = status;
        }
        const applications = await Application.find(query)
          .populate('jobId', 'title company location status salary jobType')
          .populate('employeeId', 'name email mobile designation location totalExperience professionalDetails resumeUrl avatar')
          .populate('employerId', 'companyName fullName email mobile')
          .sort({ createdAt: -1 })
          .lean();

        const validApplications = applications.filter(a => a.jobId && a.jobId._id);

        if (search) {
          const s = search.toLowerCase();
          return applications.filter(a =>
            (a.employeeId?.name && a.employeeId.name.toLowerCase().includes(s)) ||
            (a.employeeId?.email && a.employeeId.email.toLowerCase().includes(s)) ||
            (a.employeeId?.mobile && a.employeeId.mobile.toLowerCase().includes(s)) ||
            (a.jobId?.title && a.jobId.title.toLowerCase().includes(s)) ||
            (a.employerId?.companyName && a.employerId.companyName.toLowerCase().includes(s)) ||
            (a.applicationNumber && String(a.applicationNumber).includes(s))
          );
        }
        return validApplications;
      },
      { ttlSeconds: 30, l1TtlSeconds: 10 }
    );

    res.json({ success: true, count: filtered.length, data: filtered });
  } catch (error) {
    console.error('Error fetching admin applications:', error);
    res.status(500).json({ success: false, message: 'Server error fetching applications', error: error.message });
  }
};

// @desc    Get single job by ID for Admin
// @route   GET /api/admin/jobs/:id
// @access  Admin
exports.getJobByIdAdmin = async (req, res) => {
  try {
    const job = await Job.findById(req.params.id)
      .populate('employerId', 'fullName companyName email mobile phone countryCode location isConsultant verification isVerified')
      .lean();
    if (!job) {
      return res.status(404).json({ success: false, message: 'Job not found' });
    }

    const apps = await Application.find({ jobId: job._id }).lean();
    const liveApps = apps.length;
    const passive = ['new', 'viewed', 'applied'];
    const active = ['shortlisted', 'interview_scheduled', 'hired', 'offered'];
    const passiveCount = apps.filter(a => passive.includes((a.status || '').toLowerCase())).length;
    const activeCount = apps.filter(a => active.includes((a.status || '').toLowerCase())).length;

    // Attach linkStats
    const linkStats = {};
    apps.forEach(a => {
      const src = String(a.sourceLink || a.utmSource || '01').trim();
      linkStats[src] = (linkStats[src] || 0) + 1;
    });

    const isEmployerVerified = Boolean(
      job.employerId && (
        job.employerId.verification?.status === 'verified' ||
        job.employerId.isVerified === true
      )
    );
    const effectiveStatus = job.status === 'Closed' ? 'Closed' : (isEmployerVerified ? 'Active' : 'Unverified');

    res.json({
      success: true,
      data: {
        ...job,
        isEmployerVerified,
        effectiveStatus,
        applications: liveApps,
        applicationsCount: liveApps,
        totalApplicants: liveApps,
        passiveApplicants: passiveCount,
        activeApplicants: activeCount,
        linkStats,
        views: Math.max(job.views || 0, liveApps)
      }
    });
  } catch (err) {
    console.error('getJobByIdAdmin error:', err);
    res.status(500).json({ success: false, message: 'Server error fetching job details', error: err.message });
  }
};
