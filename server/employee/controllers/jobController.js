const Job = require('../../models/Job');
const Application = require('../../models/Application');
const Employee = require('../models/Employee');
const Employer = require('../../employer/models/Employer');
const googleSheetService = require('../../services/googleSheetService');
const cacheService = require('../../services/cacheService');

// @desc    Get all active jobs
// @route   GET /api/employee/jobs
// @access  Public or Private (Let's make it private if needed, but usually jobs can be public)
exports.getAllJobs = async (req, res) => {
  try {
    const enriched = await cacheService.getOrSet(
      'jobs:public:list',
      async () => {
        // Only return jobs from verified employers to candidates
        const verifiedEmployers = await Employer.find({ 'verification.status': 'verified' }).select('_id').lean();
        const verifiedEmployerIds = verifiedEmployers.map(e => e._id);

        const jobs = await Job.find({ status: 'Active', employerId: { $in: verifiedEmployerIds } })
          .populate('employerId', 'fullName designation companyName hiringFor employees industry location aboutCompany website hidePostedByCard hideJobAnalytics isConsultant companyLogo verification')
          .sort({ createdAt: -1 })
          .lean();

        const jobIds = jobs.map(j => j._id);
        const appStats = jobIds.length > 0
          ? await Application.aggregate([
              { $match: { jobId: { $in: jobIds } } },
              {
                $group: {
                  _id: '$jobId',
                  count: { $sum: 1 },
                  actions: {
                    $sum: {
                      $cond: [
                        {
                          $in: [
                            { $toLower: { $trim: { input: { $ifNull: ['$status', ''] } } } },
                            ['new', 'viewed', 'applied', '']
                          ]
                        },
                        0,
                        1
                      ]
                    }
                  }
                }
              }
            ])
          : [];

        const appsByJob = {};
        const actionsByJob = {};
        appStats.forEach(stat => {
          const jId = String(stat._id);
          appsByJob[jId] = stat.count || 0;
          actionsByJob[jId] = stat.actions || 0;
        });

        return jobs.map(j => {
          const jId = String(j._id);
          const liveApps = appsByJob[jId] !== undefined ? appsByJob[jId] : 0;
          const liveActions = actionsByJob[jId] !== undefined ? actionsByJob[jId] : 0;
          const liveViews = Math.max(j.views || 0, Array.isArray(j.viewedBy) ? j.viewedBy.length : 0, liveApps);
          return {
            ...j,
            applications: liveApps,
            views: liveViews,
            recruiterActions: Math.min(liveActions, liveApps)
          };
        });
      },
      { ttlSeconds: 120, l1TtlSeconds: 120 }
    );

    res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get single job by ID
// @route   GET /api/employee/jobs/:id
// @access  Public
exports.getJobById = async (req, res) => {
  try {
    // Admin / internal preview can always view job details regardless of verification status
    const isAdmin = req.headers['x-admin-auth'] === 'true' || Boolean(req.admin);

    const buildJobPayload = async () => {
      const job = await Job.findById(req.params.id)
        .populate('employerId', 'fullName designation companyName hiringFor employees industry location aboutCompany website hidePostedByCard hideJobAnalytics isConsultant companyLogo verification')
        .lean();
      if (!job) {
        return { status: 404, body: { success: false, message: 'Job not found' } };
      }

      if (!isAdmin && (!job.employerId || job.employerId.verification?.status !== 'verified')) {
        return { status: 404, body: { success: false, code: 'JOB_UNAVAILABLE', message: 'This job is currently unavailable' } };
      }

      const apps = await Application.find({ jobId: job._id }).select('status').lean();
      const liveApps = apps.length;
      const passive = ['new', 'viewed', 'applied'];
      const liveActions = apps.filter(a => {
        const s = a.status ? String(a.status).toLowerCase().trim() : '';
        return s && !passive.includes(s);
      }).length;

      const liveViews = Math.max(job.views || 0, Array.isArray(job.viewedBy) ? job.viewedBy.length : 0, liveApps);

      return {
        status: 200,
        body: {
          success: true,
          data: {
            ...job,
            applications: liveApps,
            views: liveViews,
            recruiterActions: Math.min(liveActions, liveApps)
          }
        }
      };
    };

    const result = isAdmin
      ? await buildJobPayload()
      : await cacheService.getOrSet(
          `jobs:public:detail:${req.params.id}`,
          buildJobPayload,
          {
            ttlSeconds: 120,
            l1TtlSeconds: 120,
            shouldCache: (val) => Boolean(val && val.status === 200)
          }
        );

    res.status(result.status).json(result.body);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Increment job views
// @route   POST /api/employee/jobs/:id/view
// @access  Public
exports.incrementJobViews = async (req, res) => {
  try {
    const jobId = req.params.id;
    const { viewerId } = req.body;
    const finalViewerId = viewerId || req.ip || `visitor_${Date.now()}`;
    const viewDedupeKey = `jobs:viewed:${jobId}:${finalViewerId}`;

    const cachedViews = await cacheService.get(viewDedupeKey, { l1TtlSeconds: 60 });
    if (cachedViews !== null) {
      return res.status(200).json({ success: true, data: { views: cachedViews } });
    }

    // Use $addToSet to guarantee uniqueness at the DB level
    const updatedJob = await Job.findByIdAndUpdate(
      jobId,
      { $addToSet: { viewedBy: finalViewerId } },
      { new: true }
    ).select('viewedBy applications views').lean();

    if (!updatedJob) {
      return res.status(404).json({ success: false, message: 'Job not found' });
    }

    const totalViews = Math.max(
      Array.isArray(updatedJob.viewedBy) ? updatedJob.viewedBy.length : 0,
      updatedJob.applications || 0,
      updatedJob.views || 0
    );
    if (updatedJob.views !== totalViews) {
      await Job.updateOne({ _id: jobId }, { $set: { views: totalViews } });
    }

    await cacheService.set(viewDedupeKey, totalViews, 300, 60);
    res.status(200).json({ success: true, data: { views: totalViews } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Apply for a job
// @route   POST /api/employee/jobs/:id/apply
// @access  Private
exports.applyForJob = async (req, res) => {
  try {
    const jobId = req.params.id;
    const employeeId = req.employee.id;

    // Check if job exists
    const job = await Job.findById(jobId);
    if (!job) {
      return res.status(404).json({ success: false, message: 'Job not found' });
    }

    const employer = await Employer.findById(job.employerId).select('verification').lean();
    if (!employer || employer.verification?.status !== 'verified') {
      return res.status(403).json({ success: false, code: 'EMPLOYER_NOT_VERIFIED', message: 'This job is currently unavailable for applications.' });
    }

    if (job.status === 'Closed') {
      return res.status(400).json({ success: false, message: 'This job is closed' });
    }

    const screeningAnswers = Array.isArray(req.body.screeningAnswers) ? req.body.screeningAnswers : [];
    for (let index = 0; index < (job.screeningQuestions || []).length; index += 1) {
      const question = job.screeningQuestions[index];
      const answer = String(screeningAnswers[index]?.answer ?? '').trim();
      if (!answer && question.required !== false) {
        return res.status(400).json({
          success: false,
          message: `Please answer screening question ${index + 1}.`,
          questionIndex: index
        });
      }
      if (!answer) continue;
      if (question.type === 'Number' && !Number.isFinite(Number(answer))) {
        return res.status(400).json({
          success: false,
          message: `Enter a valid number for screening question ${index + 1}.`,
          questionIndex: index
        });
      }
      if (question.type === 'Number') {
        const configuredMaxDigits = Number(question.maxDigits);
        const maxDigits = Number.isInteger(configuredMaxDigits)
          && configuredMaxDigits >= 1
          && configuredMaxDigits <= 100
          ? configuredMaxDigits
          : 16;
        if (answer.replace(/\D/g, '').length > maxDigits) {
          return res.status(400).json({
            success: false,
            message: `Enter no more than ${maxDigits} digits for screening question ${index + 1}.`,
            questionIndex: index
          });
        }
      }
      if (question.type === 'Short Text') {
        const configuredMaxLength = Number(question.maxLength);
        const maxLength = Number.isInteger(configuredMaxLength)
          && configuredMaxLength >= 1
          && configuredMaxLength <= 500
          ? configuredMaxLength
          : 16;
        if (answer.length > maxLength) {
          return res.status(400).json({
            success: false,
            message: `Keep your answer to ${maxLength} characters or fewer for screening question ${index + 1}.`,
            questionIndex: index
          });
        }
      }
      if (question.type === 'Yes/No' && !['Yes', 'No'].includes(answer)) {
        return res.status(400).json({
          success: false,
          message: `Select Yes or No for screening question ${index + 1}.`,
          questionIndex: index
        });
      }
      if (question.type === 'Dropdown' && !(question.options || []).includes(answer)) {
        return res.status(400).json({
          success: false,
          message: `Choose a listed option for screening question ${index + 1}.`,
          questionIndex: index
        });
      }
    }

    // Check if already applied
    const existingApplication = await Application.findOne({ jobId, employeeId });
    if (existingApplication) {
      return res.status(400).json({ success: false, message: 'You have already applied for this job' });
    }

    // Update candidate CV / Resume / mobile in DB if provided
    if (req.body.resume || req.body.mobile || req.body.name) {
      const updateFields = {};
      if (req.body.resume) updateFields.resume = req.body.resume;
      if (req.body.mobile) updateFields.mobile = req.body.mobile;
      if (req.body.name) updateFields.name = req.body.name;
      await Employee.findByIdAndUpdate(employeeId, updateFields);
    }

    // Calculate sequential applicationNumber starting from 500101
    const lastApp = await Application.findOne({ applicationNumber: { $exists: true } }).sort({ applicationNumber: -1 });
    const applicationNumber = (lastApp && lastApp.applicationNumber) ? lastApp.applicationNumber + 1 : 500101;

    const application = await Application.create({
      applicationNumber,
      jobId,
      employeeId,
      employerId: job.employerId,
      screeningAnswers: (job.screeningQuestions || []).map((question, index) => ({
        question: question.question,
        answer: String(screeningAnswers[index]?.answer ?? '').trim()
      })).filter((item) => item.answer),
      sourceLink: req.body.sourceLink || req.body.utmSource || 'Portal',
      utmSource: req.body.utmSource || null
    });

    // Record 'applied' event in JobLinkVisits
    try {
      const attributionService = require('../../services/attributionService');
      attributionService.recordJobVisit({
        candidateId: employeeId,
        jobId: job._id,
        utmSource: req.body.utmSource || null,
        event: 'applied'
      });
    } catch (_) {}

    // Ensure applicant is also counted as a viewer of the job
    const candidateEmployee = await Employee.findById(employeeId).select('email').lean();
    const viewerIdentifier = candidateEmployee?.email || String(employeeId);

    if (!Array.isArray(job.viewedBy)) job.viewedBy = [];
    if (!job.viewedBy.includes(viewerIdentifier)) {
      job.viewedBy.push(viewerIdentifier);
    }

    // Increment applications count and ensure views >= applications
    job.applications = (job.applications || 0) + 1;
    job.views = Math.max(job.views || 0, job.viewedBy.length, job.applications);
    await job.save();

    await cacheService.del(
      'jobs:public:list',
      `jobs:public:detail:${jobId}`,
      `employee:apps:${employeeId}`,
      `employee:check_applied:${employeeId}:${jobId}`,
      `employee:profile:${employeeId}`,
      `employer:jobs:${job.employerId}`,
      `employer:apps:${job.employerId}`,
      `employer:candidates_dir:${job.employerId}`
    );

    // Background Auto-Sync to Employer's Google Sheet (Real-time without blocking response)
    (async () => {
      try {
        const employer = await Employer.findById(job.employerId).select('googleSheetId autoSyncGoogleSheet');
        if (employer && employer.googleSheetId && employer.autoSyncGoogleSheet !== false) {
          const candidate = await Employee.findById(employeeId).select('-password');
          const populatedApp = { ...application.toObject(), jobId: job };
          await googleSheetService.appendApplicationToSpreadsheet(employer.googleSheetId, populatedApp, candidate);
        }
        // Trigger live candidates & employers sheet update
        googleSheetService.triggerLiveCandidateSync();
        googleSheetService.triggerLiveEmployerSync();
      } catch (sheetSyncErr) {
        console.error('[GoogleSheet] Background auto-sync error:', sheetSyncErr.message);
      }
    })();

    res.status(201).json({ success: true, data: application });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get my applications
// @route   GET /api/employee/jobs/my-applications
// @access  Private
exports.getMyApplications = async (req, res) => {
  try {
    const applications = await cacheService.getOrSet(
      `employee:apps:${req.employee.id}`,
      async () => Application.find({ employeeId: req.employee.id })
        .populate('jobId')
        .sort({ createdAt: -1 })
        .lean(),
      { ttlSeconds: 120, l1TtlSeconds: 120 }
    );
    res.status(200).json({ success: true, data: applications });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Record job link interaction event (landed, started_application, etc.)
// @route   POST /api/employee/jobs/:id/visit
// @access  Public
exports.recordJobVisitAction = async (req, res) => {
  try {
    const jobId = req.params.id;
    const { event, utmSource } = req.body;
    let candidateId = req.body.candidateId || null;

    if (!candidateId && req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      try {
        const jwt = require('jsonwebtoken');
        const token = req.headers.authorization.split(' ')[1];
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded && decoded.id) {
          candidateId = decoded.id;
        }
      } catch (_) {}
    }

    const attributionService = require('../../services/attributionService');
    const visit = await attributionService.recordJobVisit({
      candidateId,
      jobId,
      utmSource,
      event: event || 'landed'
    });

    res.status(200).json({ success: true, visitId: visit?._id || null });
  } catch (error) {
    res.status(200).json({ success: true, error: error.message });
  }
};

// @desc    Check if current employee already applied to a job
// @route   GET /api/employee/jobs/:id/check-applied
// @access  Private (Employee)
exports.checkIfApplied = async (req, res) => {
  try {
    const jobId = req.params.id;
    const employeeId = req.employee.id;

    const existingApplication = await cacheService.getOrSet(
      `employee:check_applied:${employeeId}:${jobId}`,
      async () => Application.findOne({ jobId, employeeId })
        .select('_id status createdAt applicationNumber')
        .lean(),
      { ttlSeconds: 120, l1TtlSeconds: 120, cacheNull: true }
    );

    return res.status(200).json({
      success: true,
      hasApplied: Boolean(existingApplication),
      application: existingApplication || null
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
