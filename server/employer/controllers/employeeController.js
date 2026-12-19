const Employee = require('../../employee/models/Employee');
const Application = require('../../models/Application');
const cacheService = require('../../services/cacheService');

// @desc    Get all registered employees
// @route   GET /api/employer/employees
// @access  Private (Employer)
exports.getAllEmployees = async (req, res) => {
  try {
    const employerId = req.employer?._id || req.user?._id;
    const verificationStatus = req.employer?.verification?.status || req.user?.verification?.status || 'unverified';

    if (verificationStatus !== 'verified') {
      return res.status(403).json({
        success: false,
        code: 'EMPLOYER_NOT_VERIFIED',
        verificationStatus,
        message: 'Verify your account to access and view candidates.'
      });
    }

    const canViewCandidateVideo = Boolean(req.user?.canViewCandidateVideo || req.employer?.canViewCandidateVideo);
    const cacheKey = `employer:candidates_dir:${employerId || 'anon'}:${canViewCandidateVideo ? 'v1' : 'v0'}`;

    const sanitizedEmployees = await cacheService.getOrSet(
      cacheKey,
      async () => {
        // Find all candidate IDs who have applied to any job posted by this employer
        let appliedEmployeeIds = new Set();
        if (employerId) {
          const applications = await Application.find({ employerId }).select('employeeId').lean();
          appliedEmployeeIds = new Set(
            applications
              .map(app => (app.employeeId ? app.employeeId.toString() : null))
              .filter(Boolean)
          );
        }

        const employees = await Employee.find().select('-password').sort({ createdAt: -1 }).lean();

        return employees.map(emp => {
          const e = emp.toObject ? emp.toObject() : { ...emp };
          const empIdStr = (e._id || '').toString();
          const hasApplied = appliedEmployeeIds.has(empIdStr);

          // Completely hide candidate row if profile is private/hidden and candidate has NOT applied to this employer
          if ((e.isProfilePrivate || e.isPrivate) && !hasApplied) {
            return null;
          }

          const rawVideo = e.introVideo || e.documents?.introVideo;
          const isVideoApproved = Boolean(e.isVideoApproved);
          // Video is only visible to employers if it exists AND admin has approved it
          const hasVideo = Boolean(rawVideo && isVideoApproved);

          if (e.videoVisibility === 'applied' && !hasApplied) {
            e.introVideo = '';
            if (e.documents) e.documents.introVideo = '';
            e.hasIntroVideo = false;
            e.isVideoLocked = false;
          } else if (hasVideo) {
            e.hasIntroVideo = true;
            if (!canViewCandidateVideo) {
              e.isVideoLocked = true;
              e.introVideo = ''; // Strip video URL if employer has not been granted access by admin
              if (e.documents) e.documents.introVideo = '';
            } else {
              e.isVideoLocked = false;
              e.introVideo = rawVideo;
            }
          } else {
            // Not approved by admin or no video
            e.hasIntroVideo = false;
            e.isVideoLocked = false;
            e.introVideo = '';
            if (e.documents) e.documents.introVideo = '';
          }

          e.isPrivate = false;
          e.appliedToYou = hasApplied;
          return e;
        }).filter(Boolean);
      },
      { ttlSeconds: 120, l1TtlSeconds: 120 }
    );

    res.status(200).json({
      success: true,
      count: sanitizedEmployees.length,
      data: sanitizedEmployees
    });
  } catch (error) {
    console.error("Error in getAllEmployees:", error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

