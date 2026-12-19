const Employee = require('../models/Employee');
const jwt = require('jsonwebtoken');
const { verifyEmailDeliverability } = require('../../utils/emailValidator');
const { verifyIdToken } = require('../../config/firebaseAdmin');
const { sendOtp, verifyOtp, resendOtp } = require('../../utils/email');
const { respondIfAccountBlocked } = require('../../utils/accountStatus');

// Generate JWT
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: '30d'
  });
};

// Helper: generate next sequential Candidate ID starting from 300301
const getNextCandidateId = async () => {
  const lastCand = await Employee.findOne({ candidateId: { $exists: true, $ne: null } }).sort({ candidateId: -1 });
  return (lastCand && lastCand.candidateId) ? lastCand.candidateId + 1 : 300301;
};

// Helper: validate email deliverability (format, non-disposable, DNS MX check)
const validateEmailDomain = async (email) => {
  return await verifyEmailDeliverability(email);
};

// @desc    Send registration OTP to email
// @route   POST /api/employee/auth/send-otp
// @access  Public
const sendRegistrationOtp = async (req, res) => {
  try {
    const { email, mobile } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required', field: 'email' });
    }

    // Validate email format and DNS MX deliverability
    const domainCheck = await verifyEmailDeliverability(email);
    if (!domainCheck.valid) {
      return res.status(400).json({ message: domainCheck.message || 'Please enter a valid email address.', field: 'email' });
    }
    const cleanEmail = domainCheck.cleanEmail;

    const emailExists = await Employee.findOne({ email: cleanEmail });
    if (emailExists) {
      const isGoogle = Boolean(emailExists.googleId || emailExists.authProvider === 'google' || !emailExists.password);
      return res.status(400).json({ 
        message: 'Employee already exists with this email', 
        field: 'email',
        isGoogleAccount: isGoogle,
        accountExists: true
      });
    }

    const result = await sendOtp({ email, name: email.split('@')[0], purpose: 'registration:employee' });
    res.json({
      message: result.message || 'OTP sent successfully to your email',
      cooldownSeconds: result.cooldownSeconds || 30,
      otpLength: result.otpLength || 4
    });
  } catch (error) {
    console.error('Send OTP Error:', error.message);
    res.status(error.status || 400).json({
      success: false,
      message: error.message || 'Failed to send OTP',
      cooldownRemaining: error.cooldownRemaining,
      dailyLimitReached: Boolean(error.dailyLimitReached)
    });
  }
};

// @desc    Resend registration OTP
// @route   POST /api/employee/auth/resend-otp
// @access  Public
const resendRegistrationOtp = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required to resend OTP' });
    }

    const result = await resendOtp({ email, name: email.split('@')[0], purpose: 'registration:employee' });
    return res.json({
      message: result.message || 'OTP resent successfully to your email',
      cooldownSeconds: result.cooldownSeconds || 30,
      otpLength: result.otpLength || 4
    });
  } catch (error) {
    console.error('Resend OTP Error:', error.message);
    res.status(error.status || 400).json({
      success: false,
      message: error.message || 'Failed to resend OTP',
      cooldownRemaining: error.cooldownRemaining,
      dailyLimitReached: Boolean(error.dailyLimitReached)
    });
  }
};

// @desc    Register a new employee (after OTP verification)
// @route   POST /api/employee/auth/register
// @access  Public
const registerEmployee = async (req, res) => {
  try {
    const { name, email, password, mobile, location, otp } = req.body;

    // Check for empty fields
    if (!email || !password) {
      return res.status(400).json({ message: 'Please provide email and password' });
    }

    const deliverability = await verifyEmailDeliverability(email);
    if (!deliverability.valid) {
      return res.status(400).json({ message: deliverability.message || 'Please enter a valid email address.', field: 'email' });
    }
    const cleanEmail = deliverability.cleanEmail;

    if (!otp || String(otp).length < 4) {
      return res.status(400).json({ message: 'Please enter the 4-digit OTP sent to your email' });
    }

    // Verify email OTP before creating account
    try {
      await verifyOtp({ email, otp, purpose: 'registration:employee' });
    } catch (otpError) {
      return res.status(otpError.status || 400).json({
        success: false,
        message: otpError.message || 'Invalid or expired OTP',
        cooldownRemaining: otpError.cooldownRemaining,
        isLocked: Boolean(otpError.isLocked),
        remainingAttempts: otpError.remainingAttempts,
        dailyLimitReached: Boolean(otpError.dailyLimitReached),
      });
    }

    // Check if employee exists
    const employeeExists = await Employee.findOne({ email });

    if (employeeExists) {
      const isGoogle = Boolean(employeeExists.googleId || employeeExists.authProvider === 'google' || !employeeExists.password);
      return res.status(400).json({ 
        message: 'Employee already exists with this email',
        field: 'email',
        isGoogleAccount: isGoogle,
        accountExists: true
      });
    }

    // Create employee
    const candidateId = await getNextCandidateId();
    const employee = await Employee.create({
      candidateId,
      name: name || 'Anonymous User',
      email,
      password,
      mobile: mobile ? mobile.trim() : undefined,
      countryCode: req.body.countryCode || '+91',
      location
    });

    if (employee) {
      // Apply First-Touch Attribution
      try {
        const attributionService = require('../../services/attributionService');
        await attributionService.applyFirstTouchAttribution(employee._id, req.body.attribution);
        if (req.body.attribution?.jobId) {
          await attributionService.recordJobVisit({
            candidateId: employee._id,
            jobId: req.body.attribution.jobId,
            utmSource: req.body.attribution.utmSource,
            event: 'signed_up'
          });
        }
      } catch (attrErr) {
        console.warn('[Auth] Attribution error:', attrErr.message);
      }
      res.status(201).json({
        _id: employee.id,
        name: employee.name,
        email: employee.email,
        mobile: employee.mobile,
        countryCode: employee.countryCode || '+91',
        location: employee.location,
        isNewUser: true,
        isOnboardingCompleted: false,
        onboardingStep: 1,
        hasProfile: false,
        token: generateToken(employee._id)
      });
    } else {
      res.status(400).json({ message: 'Invalid employee data' });
    }
  } catch (error) {
    console.error("Register Backend Error:", error);
    res.status(500).json({ message: 'Server error', error: error.message, stack: error.stack });
  }
};

// @desc    Quick register candidate for direct apply link / simplified auth
// @route   POST /api/employee/auth/quick-register
// @access  Public
const quickRegisterCandidate = async (req, res) => {
  try {
    const { name, email, password, mobile, location } = req.body;

    if (!email || !String(email).trim()) {
      return res.status(400).json({ success: false, message: 'Please enter your email address' });
    }

    if (!password || String(password).length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const deliverability = await verifyEmailDeliverability(email);
    if (!deliverability.valid) {
      return res.status(400).json({ 
        success: false, 
        message: deliverability.message || 'Please enter a valid email address.',
        field: 'email'
      });
    }
    const cleanEmail = deliverability.cleanEmail;
    const existing = await Employee.findOne({ 
      email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } 
    });

    if (existing) {
      return res.status(400).json({ 
        success: false, 
        message: 'An account with this email already exists. Please login to continue.' 
      });
    }

    const candidateId = await getNextCandidateId();
    const employee = await Employee.create({
      candidateId,
      name: (name && String(name).trim()) ? String(name).trim() : cleanEmail.split('@')[0],
      email: cleanEmail,
      password,
      mobile: mobile ? String(mobile).trim() : '',
      countryCode: req.body.countryCode || '+91',
      location: location ? String(location).trim() : ''
    });

    // Apply First-Touch Attribution
    try {
      const attributionService = require('../../services/attributionService');
      await attributionService.applyFirstTouchAttribution(employee._id, req.body.attribution);
      if (req.body.attribution?.jobId) {
        await attributionService.recordJobVisit({
          candidateId: employee._id,
          jobId: req.body.attribution.jobId,
          utmSource: req.body.attribution.utmSource,
          event: 'signed_up'
        });
      }
    } catch (attrErr) {
      console.warn('[Auth] Attribution error:', attrErr.message);
    }

    res.status(201).json({
      success: true,
      _id: employee.id,
      name: employee.name,
      email: employee.email,
      mobile: employee.mobile,
      countryCode: employee.countryCode || '+91',
      location: employee.location,
      isNewUser: true,
      isOnboardingCompleted: false,
      onboardingStep: 1,
      hasProfile: false,
      token: generateToken(employee._id),
      profile: {
        firstName: employee.name ? employee.name.split(' ')[0] : '',
        lastName: employee.name && employee.name.split(' ').length > 1 ? employee.name.split(' ').slice(1).join(' ') : '',
        email: employee.email,
        phone: employee.mobile || '',
        countryCode: employee.countryCode || '+91',
        brief: '',
        avatar: '',
        designation: '',
        totalExperience: '',
        isFresher: true,
        qualifications: [],
        experience: [],
        professionalDetails: { currentLocation: employee.location || '' },
        resume: '',
        coverLetter: '',
        isProfilePrivate: true
      }
    });
  } catch (error) {
    console.error("Quick Register Error:", error);
    res.status(500).json({ success: false, message: error.message || 'Server error' });
  }
};

// @desc    Authenticate an employee
// @route   POST /api/employee/auth/login
// @access  Public
const loginEmployee = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !String(email).trim()) {
      return res.status(400).json({ success: false, field: 'email', message: 'Please enter your email address' });
    }

    if (!password) {
      return res.status(400).json({ success: false, field: 'password', message: 'Please enter your password' });
    }

    const deliverability = await verifyEmailDeliverability(email);
    if (!deliverability.valid) {
      return res.status(400).json({ 
        success: false, 
        field: 'email', 
        message: deliverability.message || 'Please enter a valid email address.' 
      });
    }
    const cleanEmail = deliverability.cleanEmail;

    // Check for user email (case-insensitive)
    const employee = await Employee.findOne({ 
      email: { $regex: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } 
    }).select('+password');

    if (!employee) {
      return res.status(404).json({ 
        success: false, 
        field: 'email', 
        message: "We couldn't find an account with this email. Please register first to continue." 
      });
    }
    if (respondIfAccountBlocked(employee.account, res)) return;

    if (!employee.password) {
      return res.status(400).json({ 
        success: false, 
        field: 'email', 
        message: "This email is linked with Google. Please log in using 'Continue with Google' or 'Use OTP to Login'. After logging in, you can create a password under Profile > Security & Password." 
      });
    }

    // Check if password matches
    const isMatch = await employee.matchPassword(password);

    if (!isMatch) {
      return res.status(401).json({ 
        success: false, 
        field: 'password', 
        message: 'Invalid password. Please check and try again.' 
      });
    }

    await Employee.findByIdAndUpdate(employee._id, { lastLogin: new Date() });

    // Handle Job Link attribution / interaction for candidate
    try {
      const attributionService = require('../../services/attributionService');
      if (req.body.attribution?.jobId) {
        // Existing candidates who login retain their original source (Direct remains Direct).
        // Only record the visit event for activity history without changing acquisition source.
        await attributionService.recordJobVisit({
          candidateId: employee._id,
          jobId: req.body.attribution.jobId,
          utmSource: req.body.attribution.utmSource,
          event: 'logged_in'
        });
      }
    } catch (attrErr) {
      console.warn('[Auth] Login attribution error:', attrErr.message);
    }

    const isCompleted = employee.isOnboardingCompleted !== undefined 
      ? Boolean(employee.isOnboardingCompleted) 
      : Boolean(employee.designation || employee.resume || (employee.qualifications && employee.qualifications.length > 0));
    const currentOnboardingStep = employee.onboardingStep || 1;

    const { scheduleEmployeeWarm } = require('../../services/cacheWarmer');
    scheduleEmployeeWarm(employee);

    res.json({
      success: true,
      _id: employee.id,
      name: employee.name,
      email: employee.email,
      mobile: employee.mobile,
      countryCode: employee.countryCode || '+91',
      location: employee.location,
      isOnboardingCompleted: isCompleted,
      onboardingStep: currentOnboardingStep,
      hasProfile: isCompleted,
      token: generateToken(employee._id),
      profile: {
        firstName: employee.name ? employee.name.split(' ')[0] : '',
        lastName: employee.name && employee.name.split(' ').length > 1 ? employee.name.split(' ').slice(1).join(' ') : '',
        email: employee.email,
        phone: employee.mobile,
        countryCode: employee.countryCode || '+91',
        brief: employee.brief || '',
        avatar: employee.avatar || '',
        designation: employee.designation || '',
        totalExperience: employee.totalExperience || '',
        isFresher: employee.isFresher,
        qualifications: employee.qualifications || [],
        experience: employee.experience || [],
        professionalDetails: employee.professionalDetails || {
          currentLocation: employee.location
        },
        resume: employee.resume || '',
        coverLetter: employee.coverLetter || '',
        isProfilePrivate: employee.isProfilePrivate !== undefined ? Boolean(employee.isProfilePrivate) : true
      }
    });
  } catch (error) {
    console.error("Login Backend Error:", error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Send OTP to email for login
// @route   POST /api/employee/auth/login/send-otp
// @access  Public
const sendLoginOtp = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Please enter your email address.', field: 'email' });
    }

    const deliverability = await verifyEmailDeliverability(email);
    if (!deliverability.valid) {
      return res.status(400).json({ message: deliverability.message || 'Please enter a valid email address.', field: 'email' });
    }
    const cleanEmail = deliverability.cleanEmail;

    const employee = await Employee.findOne({ email: cleanEmail });

    if (!employee) {
      return res.status(404).json({ message: "We couldn't find an account with this email. Please register first to continue.", field: 'email' });
    }
    if (respondIfAccountBlocked(employee.account, res)) return;

    const result = await sendOtp({
      email: employee.email,
      name: employee.name || 'Employee',
      purpose: 'login:employee',
    });

    res.json({
      success: true,
      message: result.message || 'OTP sent successfully to your email.',
      email: employee.email,
      cooldownSeconds: result.cooldownSeconds || 30,
      otpLength: result.otpLength || 4,
    });
  } catch (error) {
    console.error('sendLoginOtp error:', error.message);
    res.status(error.status || 500).json({
      message: error.message || 'Failed to send OTP.',
      cooldownRemaining: error.cooldownRemaining,
    });
  }
};

// @desc    Resend OTP for email login
// @route   POST /api/employee/auth/login/resend-otp
// @access  Public
const resendLoginOtp = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required to resend OTP.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const employee = await Employee.findOne({ email: cleanEmail });

    if (!employee) {
      return res.status(404).json({ message: 'Employee not found with this email.' });
    }
    if (respondIfAccountBlocked(employee.account, res)) return;

    const result = await resendOtp({
      email: employee.email,
      name: employee.name || 'Employee',
      purpose: 'login:employee',
    });

    res.json({
      success: true,
      message: result.message || 'A new OTP has been sent to your email.',
      cooldownSeconds: result.cooldownSeconds || 30,
      otpLength: result.otpLength || 4,
    });
  } catch (error) {
    console.error('resendLoginOtp error:', error.message);
    res.status(error.status || 500).json({
      message: error.message || 'Failed to resend OTP.',
      cooldownRemaining: error.cooldownRemaining,
    });
  }
};

// @desc    Verify OTP and log in employee
// @route   POST /api/employee/auth/login/verify-otp
// @access  Public
const verifyLoginOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({ message: 'Please provide both email and OTP.' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const employee = await Employee.findOne({ email: cleanEmail });

    if (!employee) {
      return res.status(404).json({ message: 'Account not found.' });
    }
    if (respondIfAccountBlocked(employee.account, res)) return;

    // Verify OTP
    try {
      await verifyOtp({
        email: employee.email,
        otp: String(otp).trim(),
        purpose: 'login:employee',
        consume: true,
      });
    } catch (otpErr) {
      return res.status(otpErr.status || 400).json({
        success: false,
        message: otpErr.message || 'Invalid or expired OTP. Please try again.',
        cooldownRemaining: otpErr.cooldownRemaining,
        isLocked: Boolean(otpErr.isLocked),
        remainingAttempts: otpErr.remainingAttempts,
        dailyLimitReached: Boolean(otpErr.dailyLimitReached),
      });
    }

    await Employee.findByIdAndUpdate(employee._id, { lastLogin: new Date() });

    // Handle Job Link attribution / interaction for candidate
    try {
      const attributionService = require('../../services/attributionService');
      if (req.body.attribution?.jobId) {
        // Existing candidates who login retain their original source (Direct remains Direct).
        // Only record the visit event for activity history without changing acquisition source.
        await attributionService.recordJobVisit({
          candidateId: employee._id,
          jobId: req.body.attribution.jobId,
          utmSource: req.body.attribution.utmSource,
          event: 'logged_in'
        });
      }
    } catch (attrErr) {
      console.warn('[Auth] OTP login attribution error:', attrErr.message);
    }

    const isCompleted = employee.isOnboardingCompleted !== undefined 
      ? Boolean(employee.isOnboardingCompleted) 
      : Boolean(employee.designation || employee.resume || (employee.qualifications && employee.qualifications.length > 0));
    const currentOnboardingStep = employee.onboardingStep || 1;

    const { scheduleEmployeeWarm } = require('../../services/cacheWarmer');
    scheduleEmployeeWarm(employee);

    res.json({
      success: true,
      _id: employee.id,
      name: employee.name,
      email: employee.email,
      mobile: employee.mobile,
      location: employee.location,
      isOnboardingCompleted: isCompleted,
      onboardingStep: currentOnboardingStep,
      hasProfile: isCompleted,
      token: generateToken(employee._id),
      profile: {
        firstName: employee.name ? employee.name.split(' ')[0] : '',
        lastName: employee.name && employee.name.split(' ').length > 1 ? employee.name.split(' ').slice(1).join(' ') : '',
        email: employee.email,
        phone: employee.mobile,
        brief: employee.brief || '',
        avatar: employee.avatar || '',
        designation: employee.designation || '',
        totalExperience: employee.totalExperience || '',
        isFresher: employee.isFresher,
        qualifications: employee.qualifications || [],
        experience: employee.experience || [],
        professionalDetails: employee.professionalDetails || {
          currentLocation: employee.location
        },
        resume: employee.resume || '',
        coverLetter: employee.coverLetter || '',
        isProfilePrivate: employee.isProfilePrivate !== undefined ? Boolean(employee.isProfilePrivate) : true
      }
    });
  } catch (error) {
    console.error('verifyLoginOtp error:', error.message);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// @desc    Check if mobile exists and return employee
// @route   POST /api/employee/auth/check-mobile
// @access  Public
const checkMobile = async (req, res) => {
  try {
    const { mobile } = req.body;
    if (!mobile) {
      return res.status(400).json({ message: 'Please provide mobile number' });
    }

    const employee = await Employee.findOne({ mobile });
    if (!employee) {
      return res.status(404).json({ message: 'Mobile number not registered' });
    }

    res.json({ success: true, name: employee.name });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// @desc    Check if email or mobile exists for registration/login
// @route   POST /api/employee/auth/check-existence
// @access  Public
const checkExistence = async (req, res) => {
  try {
    const { email, mobile } = req.body;
    
    if (email) {
      const deliverability = await verifyEmailDeliverability(email);
      if (!deliverability.valid) {
        return res.status(400).json({ 
          message: deliverability.message || 'Please enter a valid email address.', 
          field: 'email' 
        });
      }
      const cleanEmail = deliverability.cleanEmail;
      const emailExists = await Employee.findOne({ email: cleanEmail });
      if (emailExists) {
        const isGoogle = Boolean(emailExists.googleId || emailExists.authProvider === 'google' || !emailExists.password);
        return res.status(400).json({ 
          message: 'Employee already exists with this email', 
          field: 'email',
          isGoogleAccount: isGoogle,
          accountExists: true
        });
      }
    }
    
    res.json({ message: 'No conflicts' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// @desc    Check if mobile is available or belongs to current employee
// @route   POST /api/employee/auth/check-mobile-available
// @access  Public
const checkMobileAvailable = async (req, res) => {
  try {
    // Multiple user accounts are allowed to use the same mobile number
    return res.json({ available: true });
  } catch (error) {
    res.status(500).json({ available: true, error: error.message });
  }
};

// @desc    Request OTP for forgot password
// @route   POST /api/employee/auth/forgot-password/otp
// @access  Public
const forgotPasswordOtp = async (req, res) => {
  try {
    const { identifier } = req.body;
    
    if (!identifier) {
      return res.status(400).json({ message: 'Please provide your registered email address' });
    }

    const deliverability = await verifyEmailDeliverability(identifier);
    if (!deliverability.valid) {
      return res.status(400).json({ message: deliverability.message || 'Please enter a valid email address.' });
    }
    const cleanEmail = deliverability.cleanEmail;
    const employee = await Employee.findOne({ email: cleanEmail }).select('+password');

    if (!employee) {
      return res.status(404).json({ message: 'No account found with this email address' });
    }

    if (!employee.password && employee.authProvider === 'google') {
      return res.status(400).json({ message: 'This account was created with Google. Please log in with Google instead.' });
    }

    const result = await sendOtp({
      email: employee.email,
      name: employee.name,
      purpose: 'forgot_password:employee'
    });

    res.json({
      message: result.message || 'Password reset OTP sent to your registered email',
      email: employee.email,
      cooldownSeconds: result.cooldownSeconds || 30
    });
  } catch (error) {
    console.error('Employee Forgot Password OTP error:', error.message);
    res.status(error.status || 500).json({
      message: error.message || 'Server error',
      cooldownRemaining: error.cooldownRemaining
    });
  }
};

// @desc    Resend OTP for forgot password
// @route   POST /api/employee/auth/forgot-password/resend-otp
// @access  Public
const resendForgotPasswordOtp = async (req, res) => {
  try {
    const { identifier } = req.body;
    
    if (!identifier) {
      return res.status(400).json({ message: 'Please provide your registered email address' });
    }

    const cleanEmail = identifier.toLowerCase().trim();
    const employee = await Employee.findOne({ email: cleanEmail });

    if (!employee) {
      return res.status(404).json({ message: 'No account found with this email address' });
    }

    const result = await resendOtp({
      email: employee.email,
      name: employee.name,
      purpose: 'forgot_password:employee'
    });

    res.json({
      message: result.message || 'OTP resent successfully to your email',
      cooldownSeconds: result.cooldownSeconds || 30
    });
  } catch (error) {
    console.error('Employee Resend Forgot Password OTP error:', error.message);
    res.status(error.status || 400).json({
      message: error.message || 'Failed to resend OTP',
      cooldownRemaining: error.cooldownRemaining
    });
  }
};

// @desc    Verify OTP for forgot password
// @route   POST /api/employee/auth/forgot-password/verify-otp
// @access  Public
const verifyForgotPasswordOtp = async (req, res) => {
  try {
    const { identifier, otp } = req.body;

    if (!identifier || !otp) {
      return res.status(400).json({ message: 'Identifier and OTP are required' });
    }

    const employee = await Employee.findOne({
      $or: [{ email: identifier.toLowerCase().trim() }, { mobile: identifier.trim() }]
    });

    if (!employee) {
      return res.status(404).json({ message: 'User not found' });
    }

    await verifyOtp({
      email: employee.email,
      otp,
      purpose: 'forgot_password:employee',
      consume: false // Do not consume yet so resetPassword can finalize
    });

    res.json({ success: true, message: 'OTP verified successfully' });
  } catch (error) {
    res.status(error.status || 400).json({
      success: false,
      message: error.message || 'Invalid or expired OTP',
      cooldownRemaining: error.cooldownRemaining,
      isLocked: Boolean(error.isLocked),
      remainingAttempts: error.remainingAttempts,
      dailyLimitReached: Boolean(error.dailyLimitReached),
    });
  }
};

// @desc    Reset password
// @route   POST /api/employee/auth/reset-password
// @access  Public
const resetPassword = async (req, res) => {
  try {
    const { identifier, password, otp } = req.body;
    
    if (!identifier || !password) {
      return res.status(400).json({ message: 'Please provide all fields' });
    }

    const employee = await Employee.findOne({
      $or: [{ email: identifier.toLowerCase().trim() }, { mobile: identifier.trim() }]
    });

    if (!employee) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify and consume OTP if provided
    if (otp) {
      await verifyOtp({
        email: employee.email,
        otp,
        purpose: 'forgot_password:employee',
        consume: true
      });
    }

    employee.password = password;
    await employee.save();

    res.json({ message: 'Password reset successful' });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.message || 'Server error' });
  }
};

// @desc    Google Auth (Login/Signup)
// @route   POST /api/employee/auth/google
// @access  Public
const googleAuth = async (req, res) => {
  try {
    const { id_token } = req.body;
    if (!id_token) {
      return res.status(400).json({ message: 'Token missing' });
    }

    const decodedToken = await verifyIdToken(id_token);
    const { email, name, picture, sub, uid } = decodedToken;

    if (!email) {
      return res.status(400).json({ message: 'Email not found in Google account' });
    }

    let isNewUser = false;
    let employee = await Employee.findOne({ email });

    if (employee && respondIfAccountBlocked(employee.account, res)) return;

    if (!employee) {
      // Register
      isNewUser = true;
      const candidateId = await getNextCandidateId();
      employee = await Employee.create({
        candidateId,
        name: name || email.split('@')[0],
        email,
        avatar: picture || '',
        mobile: '',
        location: '',
        googleId: sub || uid || '',
        authProvider: 'google',
        isOnboardingCompleted: false,
        onboardingStep: 1,
      });
    } else if (!employee.googleId) {
      employee.googleId = sub || uid || '';
      if (!employee.authProvider) employee.authProvider = 'google';
      employee.lastLogin = new Date();
      await employee.save();
    } else {
      await employee.save();
    }

    // Handle Job Link attribution / interaction for candidate
    try {
      const attributionService = require('../../services/attributionService');
      if (req.body.attribution) {
        if (isNewUser) {
          await attributionService.applyFirstTouchAttribution(employee._id, req.body.attribution);
          if (req.body.attribution.jobId) {
            await attributionService.recordJobVisit({
              candidateId: employee._id,
              jobId: req.body.attribution.jobId,
              utmSource: req.body.attribution.utmSource,
              event: 'signed_up'
            });
          }
        } else if (req.body.attribution.jobId) {
          // Existing candidate login via Google preserves original acquisition source.
          await attributionService.recordJobVisit({
            candidateId: employee._id,
            jobId: req.body.attribution.jobId,
            utmSource: req.body.attribution.utmSource,
            event: 'logged_in'
          });
        }
      }
    } catch (attrErr) {
      console.warn('[Auth] Google attribution error:', attrErr.message);
    }

    const isCompleted = employee.isOnboardingCompleted !== undefined 
      ? Boolean(employee.isOnboardingCompleted) 
      : Boolean(employee.designation || employee.resume || (employee.qualifications && employee.qualifications.length > 0));
    const currentOnboardingStep = employee.onboardingStep || 1;

    const resolvedFirstName = employee.name ? employee.name.split(' ')[0] : (name ? name.split(' ')[0] : (email ? email.split('@')[0] : ''));
    const resolvedLastName = employee.name && employee.name.split(' ').length > 1 ? employee.name.split(' ').slice(1).join(' ') : (name && name.split(' ').length > 1 ? name.split(' ').slice(1).join(' ') : '');

    const { scheduleEmployeeWarm } = require('../../services/cacheWarmer');
    scheduleEmployeeWarm(employee);

    res.json({
      success: true,
      isNewUser: isNewUser || !isCompleted,
      isGoogleAuth: true,
      isOnboardingCompleted: isCompleted,
      onboardingStep: currentOnboardingStep,
      hasProfile: isCompleted,
      _id: employee._id,
      name: employee.name || name || email.split('@')[0],
      email: employee.email,
      mobile: employee.mobile || '',
      location: employee.location || '',
      token: generateToken(employee._id),
      profile: {
        firstName: resolvedFirstName,
        lastName: resolvedLastName,
        email: employee.email,
        phone: employee.mobile || '',
        brief: employee.brief || '',
        avatar: employee.avatar || picture || '',
        designation: employee.designation || '',
        totalExperience: employee.totalExperience || '',
        isFresher: employee.isFresher,
        qualifications: employee.qualifications || [],
        experience: employee.experience || [],
        professionalDetails: employee.professionalDetails || {
          currentLocation: employee.location
        },
        resume: employee.resume || '',
        coverLetter: employee.coverLetter || '',
        isProfilePrivate: employee.isProfilePrivate !== undefined ? Boolean(employee.isProfilePrivate) : true
      }
    });
  } catch (error) {
    console.error('Google Auth error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// @desc    Get current employee security & authentication status
// @route   GET /api/employee/auth/security
// @access  Private
const getSecurityStatus = async (req, res) => {
  try {
    const cacheService = require('../../services/cacheService');
    const payload = await cacheService.getOrSet(
      `employee:security:${req.employee._id}`,
      async () => {
        const employee = await Employee.findById(req.employee._id).select('+password').lean();
        if (!employee) return null;

        const hasPassword = Boolean(employee.password && employee.password.length > 0);
        const isGoogleConnected = Boolean(employee.googleId || employee.authProvider === 'google' || !employee.password);

        return {
          success: true,
          email: employee.email,
          hasPassword,
          isGoogleConnected,
          authProvider: employee.authProvider || (hasPassword ? 'local' : 'google'),
        };
      },
      { ttlSeconds: 120, l1TtlSeconds: 120 }
    );

    if (!payload) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(payload);
  } catch (error) {
    console.error('getSecurityStatus error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Set password for accounts without a password (e.g. Google-authenticated users)
// @route   POST /api/employee/auth/set-password
// @access  Private
const setPassword = async (req, res) => {
  try {
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters long.' });
    }

    const employee = await Employee.findById(req.employee._id).select('+password');
    if (!employee) {
      return res.status(404).json({ message: 'User not found' });
    }

    employee.password = newPassword;
    await employee.save();

    try {
      const cacheService = require('../../services/cacheService');
      await cacheService.del(`employee:security:${employee._id}`, `auth:employee:${employee._id}`);
    } catch (_) {}

    res.json({
      success: true,
      message: 'Password set successfully. You can now sign in using your email and password or continue with Google.',
      hasPassword: true,
    });
  } catch (error) {
    console.error('setPassword error:', error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
};

// @desc    Send OTP to change account password
// @route   POST /api/employee/auth/change-password/send-otp
// @access  Private
const sendChangePasswordOtp = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword) {
      return res.status(400).json({ message: 'Please provide your current password.' });
    }

    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ message: 'New password must be at least 8 characters long.' });
    }

    const employee = await Employee.findById(req.employee._id).select('+password');
    if (!employee) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (!employee.password) {
      return res.status(400).json({ message: 'No password is set on this account. Please use "Set Password" instead.' });
    }

    const isMatch = await employee.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Incorrect current password. Please try again.' });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ message: 'New password must be different from your current password.' });
    }

    const result = await sendOtp({
      email: employee.email,
      name: employee.name || 'Employee',
      purpose: 'change_password:employee',
    });

    res.json({
      success: true,
      message: result.message || 'OTP sent successfully to your registered email.',
      email: employee.email,
      cooldownSeconds: result.cooldownSeconds || 30,
    });
  } catch (error) {
    console.error('sendChangePasswordOtp error:', error.message);
    res.status(error.status || 500).json({
      message: error.message || 'Failed to send OTP.',
      cooldownRemaining: error.cooldownRemaining,
    });
  }
};

// @desc    Resend OTP for change password
// @route   POST /api/employee/auth/change-password/resend-otp
// @access  Private
const resendChangePasswordOtp = async (req, res) => {
  try {
    const employee = await Employee.findById(req.employee._id);
    if (!employee) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const result = await resendOtp({
      email: employee.email,
      name: employee.name || 'Employee',
      purpose: 'change_password:employee',
    });

    res.json({
      success: true,
      message: result.message || 'A new OTP has been sent to your registered email.',
      cooldownSeconds: result.cooldownSeconds || 30,
    });
  } catch (error) {
    console.error('resendChangePasswordOtp error:', error.message);
    res.status(error.status || 500).json({
      message: error.message || 'Failed to resend OTP.',
      cooldownRemaining: error.cooldownRemaining,
    });
  }
};

// @desc    Change password for accounts that already have a password set (requires OTP)
// @route   POST /api/employee/auth/change-password
// @access  Private
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, otp } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Please provide both your current and new password.' });
    }

    if (!otp) {
      return res.status(400).json({ message: 'Please provide the OTP code sent to your email.' });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ message: 'New password must be at least 8 characters long.' });
    }

    const employee = await Employee.findById(req.employee._id).select('+password');
    if (!employee) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!employee.password) {
      return res.status(400).json({ message: 'No password is set on this account. Please use "Set Password" instead.' });
    }

    const isMatch = await employee.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Incorrect current password. Please try again.' });
    }

    // Verify OTP
    try {
      await verifyOtp({
        email: employee.email,
        otp: String(otp).trim(),
        purpose: 'change_password:employee',
        consume: true,
      });
    } catch (otpErr) {
      return res.status(otpErr.status || 400).json({
        message: otpErr.message || 'Invalid or expired OTP. Please try again.',
      });
    }

    employee.password = newPassword;
    await employee.save();

    try {
      const cacheService = require('../../services/cacheService');
      await cacheService.del(`employee:security:${employee._id}`, `auth:employee:${employee._id}`);
    } catch (_) {}

    res.json({
      success: true,
      message: 'Your password has been updated successfully.',
      hasPassword: true,
    });
  } catch (error) {
    console.error('changePassword error:', error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
};

module.exports = {
  registerEmployee,
  quickRegisterCandidate,
  loginEmployee,
  sendLoginOtp,
  resendLoginOtp,
  verifyLoginOtp,
  googleAuth,
  checkExistence,
  checkMobile,
  checkMobileAvailable,
  sendRegistrationOtp,
  resendRegistrationOtp,
  forgotPasswordOtp,
  resendForgotPasswordOtp,
  verifyForgotPasswordOtp,
  resetPassword,
  getSecurityStatus,
  setPassword,
  sendChangePasswordOtp,
  resendChangePasswordOtp,
  changePassword
};
