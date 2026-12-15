import React, { useState, useEffect, useLayoutEffect } from 'react';
import { Routes, Route, useNavigate, Navigate, useLocation } from 'react-router-dom';
import EmployeeHomepage from './components/employee/EmployeeHomepage';
import EmployeeProfile from './components/employee/EmployeeProfile';
import EmployeeLoginModal from './components/employee/EmployeeLoginModal';
import EmployeeRegisterModal from './components/employee/EmployeeRegisterModal';
import EmployeeOnboarding from './components/employee/EmployeeOnboarding';
import GooglePrivacyModal from './components/employee/GooglePrivacyModal';
import EmployerLoginModal from './components/employer/EmployerLoginModal';
import EmployerRegisterModal from './components/employer/EmployerRegisterModal';
import MyJobs from './components/employee/myjobs/MyJobs';
import EmployeeMessages from './components/employee/messages/EmployeeMessages';
import EmployerDashboard from './components/employer/dashboard/EmployerDashboard';
import LocationAutocomplete from './components/common/LocationAutocomplete';
import Footer from './components/common/Footer';
import StaticPage from './components/common/StaticPage';
import BrandLogo from './components/common/BrandLogo';
import DirectJobApply from './components/candidate/DirectJobApply';
import { isLocationMatch } from './data/preferredLocations';
import SEOHead from './components/common/SEOHead';
import { initAnalytics, trackPageView } from './utils/analytics';
import { formatPhoneWithCountryCode } from './data/countryCodes';
import SupportWidget from './components/common/SupportWidget';
import BlockedAccountPage from './components/common/BlockedAccountPage';
import { USE_NEW_HOME_UI } from './config/themeConfig';
import SjHomeView from './components/sj-home/SjHomeView';
import { injectThemeTokens } from './utils/themeInjector';

function App() {
  const [blockedAccount, setBlockedAccount] = useState(null);
  const [isLoggedIn, setIsLoggedIn] = useState(!!localStorage.getItem('employeeToken') || !!localStorage.getItem('employerToken'));
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [userRole, setUserRole] = useState(() => {
    const isEmployerRoute = window.location.pathname.startsWith('/employer');
    if (isEmployerRoute && localStorage.getItem('employerToken')) return 'employer';
    if (!isEmployerRoute && localStorage.getItem('employeeToken')) return 'employee';
    // Fallbacks
    if (localStorage.getItem('employerToken')) return 'employer';
    if (localStorage.getItem('employeeToken')) return 'employee';
    return null;
  });
  const [searchJobTitle, setSearchJobTitle] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchRef = React.useRef(null);
  const [searchLocation, setSearchLocation] = useState('');

  React.useEffect(() => {
    const handleClickOutsideSearch = (event) => {
      if (searchRef.current && !searchRef.current.contains(event.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutsideSearch);
    return () => document.removeEventListener('mousedown', handleClickOutsideSearch);
  }, []);
  const [jobs, setJobs] = useState(() => {
    try {
      const raw = localStorage.getItem('sahijob_jobs_cache');
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  });
  const [homepageJobs, setHomepageJobs] = useState(() => {
    try {
      const raw = localStorage.getItem('sahijob_jobs_cache');
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  });
  const [employerJobs, setEmployerJobs] = useState([]);
  const [candidates, setCandidates] = useState([]);

  const location = useLocation();

  useEffect(() => {
    const previousFetch = window.fetch;
    const callPreviousFetch = previousFetch.bind(window);
    const blockedEventName = 'sahijob:account-blocked';
    const handleBlockedAccount = (event) => {
      localStorage.removeItem('employeeToken');
      localStorage.removeItem('employerToken');
      localStorage.removeItem('employeeUser');
      localStorage.removeItem('employerInfo');
      localStorage.removeItem('userProfile');
      localStorage.removeItem('userRole');
      setIsLoggedIn(false);
      setUserRole(null);
      setBlockedAccount({ reason: event.detail?.reason || '' });
    };
    const wrappedFetch = async (...args) => {
      const response = await callPreviousFetch(...args);
      if (response.status === 403) {
        try {
          const body = await response.clone().json();
          if (body?.code === 'ACCOUNT_BLOCKED') {
            window.dispatchEvent(new CustomEvent(blockedEventName, { detail: { reason: body.reason || '' } }));
          }
        } catch {
          // Non-JSON 403 responses are handled by the existing request flow.
        }
      }
      return response;
    };

    window.addEventListener(blockedEventName, handleBlockedAccount);
    window.fetch = wrappedFetch;
    return () => {
      window.removeEventListener(blockedEventName, handleBlockedAccount);
      if (window.fetch === wrappedFetch) window.fetch = previousFetch;
    };
  }, []);

  const [homepageConfig, setHomepageConfig] = useState(() => {
    try {
      const raw = localStorage.getItem('sahijob_homepage_cache');
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  });
  const [visibleJobsCount, setVisibleJobsCount] = useState(6);

  useLayoutEffect(() => {
    if (!location.state?.tab && !location.hash) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    const isEmployerRoute = location.pathname.startsWith('/employer');
    if (isEmployerRoute && localStorage.getItem('employerToken')) {
      setUserRole('employer');
    } else if (!isEmployerRoute && localStorage.getItem('employeeToken')) {
      setUserRole('employee');
    } else if (!isEmployerRoute && !localStorage.getItem('employeeToken')) {
      setUserRole(null);
    }
  }, [location.pathname, location.state]);

  // Fetch dynamic CMS homepage configuration
  useEffect(() => {
    const fetchHomepageConfig = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api/homepage`);
        const json = await res.json();
        if (json.success && json.data) {
          setHomepageConfig(json.data);
          try {
            localStorage.setItem('sahijob_homepage_cache', JSON.stringify(json.data));
          } catch (_) {}
          if (json.data.typography) {
            try {
              localStorage.setItem('sahijob_typography_cache', JSON.stringify(json.data.typography));
            } catch (_) {}
          }
          if (json.data.jobCards?.initialCount !== undefined && json.data.jobCards?.initialCount !== null) {
            setVisibleJobsCount(json.data.jobCards.initialCount);
          }
        }
      } catch (err) {
        console.error('Failed to load homepage config:', err);
      }
    };
    fetchHomepageConfig();
  }, []);

  // Load all custom fonts from the library into @font-face so they are always available
  useEffect(() => {
    const library = homepageConfig?.customFontsLibrary;
    if (!Array.isArray(library)) return;
    library.forEach(({ family, customUrl }) => {
      if (!family || !customUrl) return;
      const styleId = `custom-font-lib-${family.replace(/\s+/g, '-').toLowerCase()}`;
      if (document.getElementById(styleId)) return; // already injected
      const style = document.createElement('style');
      style.id = styleId;
      style.innerHTML = `
        @font-face {
          font-family: '${family}';
          src: url('${customUrl}');
          font-display: swap;
        }
      `;
      document.head.appendChild(style);
      try {
        if (typeof FontFace !== 'undefined') {
          const fontFace = new FontFace(family, `url('${customUrl}')`);
          fontFace.load().then(loaded => document.fonts.add(loaded)).catch(() => {});
        }
      } catch (_) {}
    });
  }, [homepageConfig?.customFontsLibrary]);

  // Dynamically load & apply typography configured in CMS (Zero-flicker link injection)
  useEffect(() => {
    if (!homepageConfig?.typography) return;
    const { primaryFont, headingFont, secondaryFont } = homepageConfig.typography;

    const pFamily = (primaryFont?.family || 'Inter').trim();
    const hFamily = (headingFont?.family || 'Plus Jakarta Sans').trim();
    const sFamily = (secondaryFont?.family || 'Roboto').trim();

    // Collect Google Fonts that need loading
    const googleFamilies = [];
    if (primaryFont?.source !== 'custom' && pFamily) googleFamilies.push(pFamily);
    if (headingFont?.source !== 'custom' && hFamily && !googleFamilies.includes(hFamily)) googleFamilies.push(hFamily);
    if (secondaryFont?.source !== 'custom' && sFamily && !googleFamilies.includes(sFamily)) googleFamilies.push(sFamily);

    if (googleFamilies.length > 0) {
      const linkId = 'cms-google-fonts';
      let link = document.getElementById(linkId);
      const fontUrl = `https://fonts.googleapis.com/css2?${googleFamilies.map(f => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,700`).join('&')}&display=swap`;
      if (!link) {
        link = document.createElement('link');
        link.id = linkId;
        link.rel = 'stylesheet';
        link.href = fontUrl;
        document.head.appendChild(link);
      } else if (link.href !== fontUrl) {
        link.href = fontUrl;
      }
    }

    // Custom fonts injection
    [primaryFont, headingFont, secondaryFont].forEach(font => {
      if (font?.source === 'custom' && font?.customUrl) {
        const family = font.family?.trim();
        if (!family) return;
        if (font.urlType === 'stylesheet') {
          const linkId = `font-link-${family.replace(/\s+/g, '-').toLowerCase()}`;
          if (!document.getElementById(linkId)) {
            const link = document.createElement('link');
            link.id = linkId;
            link.rel = 'stylesheet';
            link.href = font.customUrl;
            document.head.appendChild(link);
          }
        } else {
          const styleId = `custom-font-${family.replace(/\s+/g, '-').toLowerCase()}`;
          let style = document.getElementById(styleId);
          if (!style) {
            style = document.createElement('style');
            style.id = styleId;
            document.head.appendChild(style);
          }
          style.innerHTML = `
            @font-face {
              font-family: '${family}';
              src: url('${font.customUrl}');
              font-display: swap;
            }
          `;
        }
      }
    });

    // Update CSS variables smoothly on root
    document.documentElement.style.setProperty('--font-primary', `'${pFamily}', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`);
    document.documentElement.style.setProperty('--font-heading', `'${hFamily}', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`);
    document.documentElement.style.setProperty('--font-secondary', `'${sFamily}', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`);
  }, [homepageConfig?.typography]);

  // Dynamically inject modern theme color tokens configured in Admin CMS
  useEffect(() => {
    if (homepageConfig?.themeTokens) {
      injectThemeTokens(homepageConfig.themeTokens);
    }
  }, [homepageConfig?.themeTokens]);

  // 1. Always fetch public active jobs for Homepage & Employee
  useEffect(() => {
    const fetchPublicJobs = async () => {
      try {
        const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
        const res = await fetch(`${apiUrl}/api/employee/jobs`);
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
          const formatted = data.data.map(job => ({ ...job, id: job._id }));
          setHomepageJobs(formatted);
          setJobs(formatted);
          try {
            localStorage.setItem('sahijob_jobs_cache', JSON.stringify(formatted));
          } catch (_) {}
        }
      } catch (err) {
        console.error("Failed to fetch public homepage jobs:", err);
      }
    };
    fetchPublicJobs();
  }, [isLoggedIn]);

  // 2. Fetch employer jobs & applications if employer is logged in
  useEffect(() => {
    const fetchEmployerData = async () => {
      const token = localStorage.getItem('employerToken');
      if (!token) return;
      try {
        const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
        const res = await fetch(`${apiUrl}/api/employer/jobs`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
          setEmployerJobs(data.data.map(job => ({ ...job, id: job._id })));
        }
        
        const appRes = await fetch(`${apiUrl}/api/employer/jobs/applications`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const appData = await appRes.json();
        if (appData.success && Array.isArray(appData.data)) {
          const candidatesMap = {};
          
          appData.data.forEach(app => {
            try {
              const emp = app.employeeId;
              if (!emp || !app.jobId) return;
              if (!candidatesMap[emp._id]) {
                candidatesMap[emp._id] = {
                  id: emp._id,
                  name: emp.name || 'Unknown Candidate',
                  email: emp.email,
                  phone: formatPhoneWithCountryCode(emp.mobile, emp.countryCode),
                  mobile: formatPhoneWithCountryCode(emp.mobile, emp.countryCode),
                  rawMobile: emp.mobile,
                  countryCode: emp.countryCode || '+91',
                  location: emp.location,
                  initials: emp.name ? emp.name.charAt(0).toUpperCase() : 'C',
                  bg: 'bg-green-600',
                  date: new Date(app.createdAt).toLocaleDateString(),
                  createdAt: emp.createdAt || emp.registrationDate || app.createdAt,
                  registeredOn: emp.createdAt || emp.registrationDate || app.createdAt,
                  history: [],
                  brief: emp.brief || '',
                  summary: emp.brief || (emp.professionalDetails && emp.professionalDetails.majorAchievements) || '',
                  avatar: emp.avatar || '',
                  skills: (emp.professionalDetails && emp.professionalDetails.skills) ? emp.professionalDetails.skills.split(',').map(s => s.trim()) : [],
                  experience: emp.experience || [],
                  education: emp.qualifications || [],
                  currentCTC: (emp.professionalDetails && emp.professionalDetails.currentSalary) || 'N/A',
                  expectedCTC: (emp.professionalDetails && emp.professionalDetails.expectedSalary) || 'N/A',
                  salaryType: (emp.professionalDetails && emp.professionalDetails.salaryType) || 'Yearly',
                  industry: emp.industry || 'N/A',
                  designation: emp.designation || (emp.professionalDetails && emp.professionalDetails.designation) || 'N/A',
                  currentCompany: (emp.professionalDetails && emp.professionalDetails.currentCompany) || '',
                  totalExperience: (emp.professionalDetails && emp.professionalDetails.totalExperience) || emp.totalExperience || 'N/A',
                  noticePeriod: emp.noticePeriod || (emp.professionalDetails && emp.professionalDetails.noticePeriod) || 'Immediate / N/A',
                  preferredLocation: emp.preferredLocation || (emp.professionalDetails && emp.professionalDetails.preferredLocation) || 'N/A',
                  resume: emp.resume || emp.documents?.resume || '',
                  coverLetter: emp.coverLetter || emp.documents?.coverLetter || '',
                  hasIntroVideo: Boolean(emp.hasIntroVideo || app.hasIntroVideo || emp.introVideo || app.introVideo),
                  isVideoLocked: Boolean(emp.isVideoLocked || app.isVideoLocked),
                  videoVisibility: emp.videoVisibility || app.videoVisibility || emp.documents?.videoVisibility || 'everyone',
                  introVideo: emp.introVideo || app.introVideo || emp.documents?.introVideo || '',
                  documents: emp.documents || {
                    resume: emp.resume || '',
                    coverLetter: emp.coverLetter || '',
                    introVideo: emp.introVideo || app.introVideo || '',
                  },
                  qualifications: emp.qualifications || [],
                  isFresher: emp.isFresher ?? (emp.totalExperience === '0' || emp.totalExperience === 'Fresher'),
                  professionalDetails: emp.professionalDetails || {},
                };
              }
              
              candidatesMap[emp._id].history.push({
                appId: app._id,
                applicationNumber: app.applicationNumber,
                createdAt: app.createdAt,
                title: app.jobId?.title || 'Unknown Job',
                status: app.status,
                color: app.statusColor,
                isBlocked: app.isBlocked || false,
                blockedBy: app.blockedBy || null,
                blockedAt: app.blockedAt || null,
                date: new Date(app.createdAt).toLocaleDateString(),
                screeningAnswers: app.screeningAnswers || [],
                sourceLink: app.sourceLink || app.utmSource || 'Direct',
                resume: app.resume || emp.resume || emp.documents?.resume || '',
                coverLetter: app.coverLetter || emp.coverLetter || emp.documents?.coverLetter || '',
                hasIntroVideo: Boolean(app.hasIntroVideo || emp.hasIntroVideo || app.introVideo || emp.introVideo),
                isVideoLocked: Boolean(app.isVideoLocked || emp.isVideoLocked),
                videoVisibility: app.videoVisibility || emp.videoVisibility || emp.documents?.videoVisibility || 'everyone',
                introVideo: app.introVideo || emp.introVideo || emp.documents?.introVideo || '',
              });
              
              if (new Date(app.createdAt) > new Date(candidatesMap[emp._id].date)) {
                candidatesMap[emp._id].date = new Date(app.createdAt).toLocaleDateString();
              }
            } catch (err) {
              console.error("Error processing application:", app, err);
            }
          });
          
          setCandidates(Object.values(candidatesMap));
        }
      } catch (e) {
        console.error("Error fetching employer data:", e);
      }
    };
    fetchEmployerData();
  }, [userRole, isLoggedIn, location.pathname]);

  const addJob = (newJob) => {
    const formatted = { ...newJob, id: newJob._id || newJob.id };
    const dedupe = prev => {
      if (prev.some(job => (job.id || job._id) === formatted.id)) return prev;
      return [formatted, ...prev];
    };
    setEmployerJobs(dedupe);
    setHomepageJobs(dedupe);
    setJobs(dedupe);
  };

  const updateJob = (updatedJob) => {
    const formatted = { ...updatedJob, id: updatedJob._id || updatedJob.id };
    setEmployerJobs(prev => prev.map(job =>
      job.id === formatted.id ? formatted : job
    ));
    setHomepageJobs(prev => prev.map(job =>
      job.id === formatted.id ? formatted : job
    ));
    setJobs(prev => prev.map(job =>
      job.id === formatted.id ? formatted : job
    ));
  };

  const toggleJobStatus = async (jobId) => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
      const res = await fetch(`${apiUrl}/api/employer/jobs/${jobId}/status`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${localStorage.getItem('employerToken')}` }
      });
      const data = await res.json();
      if (data.success) {
        const updater = prevJobs => prevJobs.map(job => 
          job.id === jobId ? { ...job, status: data.data.status, statusColor: data.data.statusColor } : job
        );
        setEmployerJobs(updater);
        setHomepageJobs(updater);
        setJobs(updater);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const applyToJob = async (jobId, candidateData) => {
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/employee/jobs/${jobId}/apply`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('employeeToken')}`
        },
        body: JSON.stringify({
          ...candidateData,
          sourceLink: 'Portal'
        })
      });
      const data = await res.json();
      if (data.success) {
        // Optimistically increment application count in jobs
        setJobs(prevJobs => prevJobs.map(job => 
          job.id === jobId ? { ...job, applications: (job.applications || 0) + 1 } : job
        ));
        return { success: true };
      }
      return { success: false, message: data.message || 'Failed to apply' };
    } catch (e) {
      console.error(e);
      return { success: false, message: 'Network error occurred' };
    }
  };

  const updateCandidateStatus = async (appId, newStatus) => {
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/employer/jobs/applications/${appId}/status`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('employerToken')}` 
        },
        body: JSON.stringify({ status: newStatus })
      });
      const data = await res.json();
      
      if (data.success) {
        setCandidates(prev => prev.map(c => {
          const updatedHistory = c.history.map(h => 
            h.appId === appId ? { ...h, status: data.data.status, color: data.data.statusColor } : h
          );
          return { ...c, history: updatedHistory };
        }));
      } else {
        alert(data.message);
      }
    } catch (e) {
      console.error(e);
      alert("Failed to update status.");
    }
  };



  const [isEmployeeLoginOpen, setIsEmployeeLoginOpen] = useState(false);
  const [isEmployeeRegisterOpen, setIsEmployeeRegisterOpen] = useState(false);
  const [googlePrivacyUser, setGooglePrivacyUser] = useState(null);
  const [isEmployerLoginOpen, setIsEmployerLoginOpen] = useState(false);
  // Auto-restore employer register modal if a step-2 draft exists in sessionStorage
  const [isConsultantMode, setIsConsultantMode] = useState(() => {
    try {
      const consultDraft = sessionStorage.getItem('emp_register_draft_consultant');
      if (consultDraft) { const d = JSON.parse(consultDraft); if (d?.step === 2) return true; }
    } catch (_) {}
    return false;
  });
  const [isEmployerRegisterOpen, setIsEmployerRegisterOpen] = useState(() => {
    try {
      const empDraft = sessionStorage.getItem('emp_register_draft_employer');
      const consDraft = sessionStorage.getItem('emp_register_draft_consultant');
      if (empDraft) { const d = JSON.parse(empDraft); if (d?.step === 2) return true; }
      if (consDraft) { const d = JSON.parse(consDraft); if (d?.step === 2) return true; }
    } catch (_) {}
    return false;
  });
  const [employerRegisterInitialData, setEmployerRegisterInitialData] = useState(null);
  const navigate = useNavigate();

  const handleSignOut = () => {
    localStorage.removeItem('employeeToken');
    localStorage.removeItem('employerToken');
    localStorage.removeItem('employeeUser');
    localStorage.removeItem('employerInfo');
    localStorage.removeItem('userProfile');
    localStorage.removeItem('userRole');
    setIsLoggedIn(false);
    setUserRole(null);
    navigate('/');
  };

  // Google Sitelinks Direct Navigation Handler (?auth=candidate, ?auth=employer, ?auth=consultant, ?search=...)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const authType = params.get('auth');
    if (authType === 'candidate' || authType === 'employee' || authType === 'login') {
      setIsEmployeeLoginOpen(true);
    } else if (authType === 'register') {
      setIsEmployeeRegisterOpen(true);
    } else if (authType === 'employer') {
      setIsConsultantMode(false);
      setIsEmployerLoginOpen(true);
    } else if (authType === 'consultant') {
      setIsConsultantMode(true);
      setIsEmployerLoginOpen(true);
    }
  }, [location.search]);

  // Load public SEO config and init GA4
  const [seoConfig, setSeoConfig] = useState(() => {
    try {
      const raw = localStorage.getItem('sahijob_seo_cache');
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  });
  useEffect(() => {
    const fetchSeo = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api/seo/public`);
        const json = await res.json();
        if (json.success && json.data) {
          setSeoConfig(json.data);
          try {
            localStorage.setItem('sahijob_seo_cache', JSON.stringify(json.data));
          } catch (_) {}
          if (json.data.favicon) {
            localStorage.setItem('sahijob_favicon_cache', json.data.favicon);
          }
          if (json.data.gaMeasurementId && json.data.enableAnalytics !== false) {
            initAnalytics({
              measurementId: json.data.gaMeasurementId,
              enableAnalytics: json.data.enableAnalytics !== false,
              excludeAdmin: json.data.excludeAdmin !== false
            });
          }
        }
      } catch (err) {
        console.error('Failed to load SEO config:', err);
      }
    };
    fetchSeo();
  }, []);

  // Track route changes in GA4
  useEffect(() => {
    trackPageView(location.pathname + location.search, document.title);
  }, [location.pathname, location.search]);

  const openRegister = () => {
    setIsEmployeeLoginOpen(false);
    setIsEmployeeRegisterOpen(true);
  };

  const openLogin = () => {
    setIsEmployeeRegisterOpen(false);
    setIsEmployeeLoginOpen(true);
  };

  const openEmployerRegister = (initialData = null) => {
    setIsEmployerLoginOpen(false);
    const consultantFlag = Boolean(initialData?.isConsultant !== undefined ? initialData.isConsultant : isConsultantMode);
    setIsConsultantMode(consultantFlag);
    setEmployerRegisterInitialData(initialData ? { ...initialData, isConsultant: consultantFlag } : (consultantFlag ? { isConsultant: true } : null));
    setIsEmployerRegisterOpen(true);
  };

  const openEmployerLogin = (options = null) => {
    setIsEmployerRegisterOpen(false);
    setEmployerRegisterInitialData(null);
    if (options && options.isConsultant !== undefined) {
      setIsConsultantMode(Boolean(options.isConsultant));
    }
    setIsEmployerLoginOpen(true);
  };

  const handleEmployeeLoginSuccess = (data) => {
    setIsLoggedIn(true);
    setUserRole('employee');
    setIsEmployeeLoginOpen(false);
    setIsEmployeeRegisterOpen(false);

    const isComplete = data?.isOnboardingCompleted === true || (data?.hasProfile === true && !data?.isNewUser);
    if (!isComplete || data?.isNewUser) {
      const stepToNavigate = data?.onboardingStep || localStorage.getItem('onboardingCurrentStep') || 1;
      navigate(`/employee/onboarding?step=${stepToNavigate}`);
    } else {
      const userFirstName = data?.profile?.firstName || (data?.name ? data.name.split(' ')[0] : '');
      navigate('/employee', { state: { loggedIn: true, userName: userFirstName } });
    }
  };

  const handleDirectApplyAuthSuccess = () => {
    setIsLoggedIn(true);
    setUserRole('employee');
    setIsEmployeeLoginOpen(false);
    setIsEmployeeRegisterOpen(false);
    // Stay on the direct job apply page and do NOT redirect to onboarding
  };

  const handleEmployerLoginSuccess = (data = null) => {
    setIsLoggedIn(true);
    setUserRole('employer');
    if (data?.isConsultant !== undefined) {
      setIsConsultantMode(Boolean(data.isConsultant));
    }
    setIsEmployerLoginOpen(false);
    setIsEmployerRegisterOpen(false);
    // Clear any registration draft on successful login/registration
    try {
      sessionStorage.removeItem('emp_register_draft_employer');
      sessionStorage.removeItem('emp_register_draft_consultant');
    } catch (_) {}
    navigate('/employer');
  };

  const jobsToDisplay = homepageJobs.length > 0 ? homepageJobs : jobs;
  const filteredHomepageJobs = jobsToDisplay.filter(job => {
    const matchTitle = !searchJobTitle || job.title.toLowerCase().includes(searchJobTitle.toLowerCase()) || job.company.toLowerCase().includes(searchJobTitle.toLowerCase());
    const matchLocation = isLocationMatch(job.location || job.employerId?.location, searchLocation, job.details?.workLocation, job.workplaceMode || job.details?.workplaceMode, job);
    return matchTitle && matchLocation;
  });

  const searchParams = new URLSearchParams(location.search);
  const isHomeQueryVariant = location.pathname === '/' && (searchParams.has('auth') || searchParams.has('search'));
  const shouldNoindex = isHomeQueryVariant || seoConfig?.allowIndexing === false;

  if (blockedAccount) return <BlockedAccountPage reason={blockedAccount.reason} />;

  return (
    <>
      {/* Dynamic SEO & Google Sitelinks Structured Data */}
      <SEOHead
        title={seoConfig?.tabTitle || seoConfig?.metaTitle || 'SahiJob'}
        ogTitle={seoConfig?.ogTitle || seoConfig?.metaTitle || 'SahiJob'}
        description={seoConfig?.metaDescription || 'Search and apply for top jobs in IT, Sales, Marketing, and Engineering across India on sahijob.com. Connect with verified employers and get hired.'}
        canonicalUrl={seoConfig?.canonicalUrl ? `${seoConfig.canonicalUrl.replace(/\/+$/, '')}${location.pathname}` : ''}
        noindex={shouldNoindex}
        favicon={seoConfig?.favicon || '/favicon.png'}
        googleSiteVerification={seoConfig?.googleSiteVerification}
        schema={[
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            "name": seoConfig?.siteName || "SahiJob",
            "url": seoConfig?.canonicalUrl || "https://sahijob.com",
            "potentialAction": {
              "@type": "SearchAction",
              "target": `${seoConfig?.canonicalUrl || "https://sahijob.com"}/?search={search_term_string}`,
              "query-input": "required name=search_term_string"
            }
          },
          {
            "@context": "https://schema.org",
            "@type": "ItemList",
            "name": "Primary Navigation & Sitelinks",
            "itemListElement": [
              {
                "@type": "SiteNavigationElement",
                "position": 1,
                "name": seoConfig?.sitelinks?.candidateLogin?.title || "Login or Register",
                "description": seoConfig?.sitelinks?.candidateLogin?.description || "Login Now & Get access to Jobs not posted publicly anywhere ...",
                "url": `${seoConfig?.canonicalUrl || "https://sahijob.com"}/?auth=candidate`
              },
              {
                "@type": "SiteNavigationElement",
                "position": 2,
                "name": seoConfig?.sitelinks?.searchJobs?.title || "Search Jobs",
                "description": seoConfig?.sitelinks?.searchJobs?.description || "Search thousands of Jobs across top companies in India ...",
                "url": `${seoConfig?.canonicalUrl || "https://sahijob.com"}/?search=all`
              },
              {
                "@type": "SiteNavigationElement",
                "position": 3,
                "name": seoConfig?.sitelinks?.employerLogin?.title || "Employer Hiring Portal",
                "description": seoConfig?.sitelinks?.employerLogin?.description || "Post jobs, search candidate resumes and hire top talent fast ...",
                "url": `${seoConfig?.canonicalUrl || "https://sahijob.com"}/?auth=employer`
              },
              {
                "@type": "SiteNavigationElement",
                "position": 4,
                "name": seoConfig?.sitelinks?.consultantLogin?.title || "Consultant Login",
                "description": seoConfig?.sitelinks?.consultantLogin?.description || "Recruitment partner and consultant login to manage multiple clients ...",
                "url": `${seoConfig?.canonicalUrl || "https://sahijob.com"}/?auth=consultant`
              }
            ]
          }
        ]}
      />
      <Routes>
        <Route path="/" element={
          USE_NEW_HOME_UI ? (
            <SjHomeView
              isLoggedIn={isLoggedIn}
              userRole={userRole}
              jobs={homepageJobs.length > 0 ? homepageJobs : jobs}
              applyToJob={applyToJob}
              homepageConfig={homepageConfig}
              onOpenEmployeeLogin={() => setIsEmployeeLoginOpen(true)}
              onOpenEmployerLogin={() => { setIsConsultantMode(false); setIsEmployerLoginOpen(true); }}
              onOpenConsultantLogin={() => { setIsConsultantMode(true); setIsEmployerLoginOpen(true); }}
              onSignOut={handleSignOut}
            />
          ) : (
          <div className="min-h-screen bg-white font-sans text-palette-900 flex flex-col selection:bg-palette-200 selection:text-palette-900">
            {/* Navbar */}
      <nav className="w-full px-6 py-4 md:px-12 md:py-5 flex justify-between items-center gap-4 bg-white/80 backdrop-blur-md sticky top-0 z-50 border-b border-palette-100 shadow-sm">
        {/* Brand / Logo */}
        <BrandLogo 
          onClick={() => navigate('/')} 
          customConfig={homepageConfig?.logo}
        />

        {/* Desktop Buttons */}
        <div className="hidden md:flex items-center gap-3">
          <button 
            onClick={() => setIsEmployeeLoginOpen(true)}
            className="px-5 py-2.5 rounded-full font-bold text-palette-900 hover:text-white hover:bg-palette-400 transition-all duration-300 transform hover:-translate-y-0.5 hover:shadow-lg hover:shadow-palette-200 focus:outline-none focus:ring-2 focus:ring-palette-400 focus:ring-offset-2"
          >
            Employee Login
          </button>
          <button 
            onClick={() => { setIsConsultantMode(false); setIsEmployerLoginOpen(true); }}
            className="px-5 py-2.5 rounded-full font-bold text-palette-900 border border-palette-200 hover:border-palette-400 hover:bg-palette-50 transition-all duration-300 transform hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-palette-400 focus:ring-offset-2"
          >
            Employer Login
          </button>
          <button 
            onClick={() => { setIsConsultantMode(true); setIsEmployerLoginOpen(true); }}
            className="px-5 py-2.5 rounded-full font-bold bg-palette-900 text-white hover:bg-palette-400 transition-all duration-300 transform hover:-translate-y-0.5 hover:shadow-lg hover:shadow-palette-200 focus:outline-none focus:ring-2 focus:ring-palette-900 focus:ring-offset-2 flex items-center gap-1.5"
          >
            Consultant Login
          </button>
        </div>

        {/* Mobile Hamburger */}
        <button 
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          className="md:hidden text-palette-900 focus:outline-none"
        >
          <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            {isMobileMenuOpen ? (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            )}
          </svg>
        </button>
        {/* Mobile Menu Dropdown */}
        <div 
          className={`md:hidden bg-white border-b border-palette-100 absolute top-full left-0 w-full z-40 shadow-lg transition-all duration-300 ease-in-out overflow-hidden ${
            isMobileMenuOpen ? 'max-h-80 opacity-100' : 'max-h-0 opacity-0 border-transparent'
          }`}
        >
          <div className="flex flex-col p-6 gap-3">
            <button 
              onClick={() => { setIsMobileMenuOpen(false); setIsEmployeeLoginOpen(true); }}
              className="w-full px-6 py-3 rounded-xl font-bold text-palette-900 bg-palette-100/50 hover:bg-palette-100 transition-colors"
            >
              Employee Login
            </button>
            <button 
              onClick={() => { setIsMobileMenuOpen(false); setIsConsultantMode(false); setIsEmployerLoginOpen(true); }}
              className="w-full px-6 py-3 rounded-xl font-bold text-palette-900 border border-palette-200 bg-white hover:bg-palette-50 transition-colors"
            >
              Employer Login
            </button>
            <button 
              onClick={() => { setIsMobileMenuOpen(false); setIsConsultantMode(true); setIsEmployerLoginOpen(true); }}
              className="w-full px-6 py-3 rounded-xl font-bold bg-palette-900 text-white hover:bg-palette-800 transition-colors"
            >
              Consultant Login
            </button>
          </div>
        </div>
      </nav>

      {/* Main Body */}
      <main className="flex-1 flex flex-col items-center p-6 relative w-full overflow-hidden">
        {/* Background decorative elements */}
        <div className="absolute top-[-10%] left-[-10%] w-96 h-96 bg-palette-100 rounded-full mix-blend-multiply filter blur-3xl opacity-70 animate-blob"></div>
        <div className="absolute top-[20%] right-[-10%] w-96 h-96 bg-palette-200 rounded-full mix-blend-multiply filter blur-3xl opacity-70 animate-blob animation-delay-2000"></div>
        <div className="absolute bottom-[-20%] left-[20%] w-96 h-96 bg-palette-100 rounded-full mix-blend-multiply filter blur-3xl opacity-70 animate-blob animation-delay-4000"></div>

        {/* Hero Section */}
        <div className="w-full max-w-4xl relative z-30 flex flex-col items-center text-center space-y-12 min-h-[45vh] justify-center mb-6 mt-8">
          <div className="space-y-4 px-4">
            <h1 className="text-4xl md:text-7xl font-heading font-black tracking-tight text-palette-900 leading-tight">
              <span>{(homepageConfig?.hero ? (homepageConfig.hero.titlePrefix ?? '') : 'SahiJob').trim()}</span>
              {homepageConfig?.hero?.titleHighlight?.trim() ? (
                <>
                  {homepageConfig.hero.titlePrefix?.trim() ? ' ' : null}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-palette-400 to-palette-900">
                    {homepageConfig.hero.titleHighlight.trim()}
                  </span>
                </>
              ) : null}
            </h1>
            <p className="text-lg md:text-xl text-palette-900/70 font-medium max-w-2xl mx-auto">
              {homepageConfig?.hero ? (homepageConfig.hero.subtitle ?? '') : 'Connecting talent and opportunity.'}
            </p>
          </div>

          <div className="w-full max-w-4xl bg-white p-2 md:p-3 rounded-3xl md:rounded-full shadow-2xl shadow-palette-200/50 flex flex-col md:flex-row items-stretch md:items-center gap-2 md:gap-3 border border-palette-100 transition-all duration-500 z-20 relative">
            <div className="flex-1 w-full flex items-center px-4 md:px-6 py-3 bg-palette-100/30 rounded-2xl md:rounded-full border-b md:border-b-0 md:border-r border-palette-100/50 relative" ref={searchRef}>
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 md:h-6 md:w-6 text-palette-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input 
                type="text" 
                value={searchJobTitle}
                onChange={(e) => {
                  setSearchJobTitle(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                placeholder={homepageConfig?.searchBar?.jobPlaceholder || 'Job title...'} 
                className="w-full bg-transparent border-none outline-none focus:outline-none focus:ring-0 focus:border-transparent px-3 md:px-4 text-palette-900 placeholder-palette-900/40 text-base md:text-lg font-medium shadow-none ring-0"
              />
              {showSuggestions && searchJobTitle && (
                <div className="absolute top-[110%] left-0 w-[120%] bg-white rounded-2xl shadow-xl border border-palette-100 py-2 z-[100] max-h-64 overflow-y-auto text-left">
                  {filteredHomepageJobs.length > 0 ? filteredHomepageJobs.slice(0, 5).map(job => (
                    <div key={job.id} onClick={() => { setSearchJobTitle(job.title); setShowSuggestions(false); }} className="px-5 py-3 hover:bg-palette-50 cursor-pointer flex items-center gap-4 border-b border-palette-50 last:border-0 transition-colors">
                      <div className="w-10 h-10 bg-palette-100 rounded-full flex items-center justify-center font-bold text-palette-900 text-sm shrink-0 overflow-hidden border border-palette-100">
                        {(job.companyLogo || job.employerId?.companyLogo) ? (
                          <img src={job.companyLogo || job.employerId?.companyLogo} alt={job.company} className="w-full h-full object-cover" />
                        ) : (
                          job.companyInitial
                        )}
                      </div>
                      <div>
                        <div className="font-bold text-palette-900 text-base">{job.title}</div>
                        <div className="text-sm text-palette-900/70">{job.company} • {job.location}</div>
                      </div>
                    </div>
                  )) : (
                    <div className="px-5 py-4 text-base text-palette-900/60 text-center font-medium">No jobs found for "{searchJobTitle}"</div>
                  )}
                </div>
              )}
            </div>
            
            <div className="flex-1 w-full flex items-center px-4 md:px-6 py-3 bg-palette-100/30 rounded-2xl md:rounded-full">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 md:h-6 md:w-6 text-palette-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <LocationAutocomplete 
                value={searchLocation}
                onChange={setSearchLocation}
                placeholder={homepageConfig?.searchBar?.locationPlaceholder || 'City, state, or country...'}
                className="w-full bg-transparent border-none outline-none focus:outline-none focus:ring-0 focus:border-transparent px-3 md:px-4 text-palette-900 placeholder-palette-900/40 text-base md:text-lg font-medium shadow-none ring-0"
              />
            </div>
            
            <button 
              onClick={() => {
                document.getElementById('jobs-section')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="w-full md:w-auto px-10 py-3 md:py-4 bg-palette-400 text-white rounded-full font-bold text-base md:text-lg shadow-lg shadow-palette-400/40 hover:bg-palette-900 hover:shadow-xl hover:shadow-palette-900/30 transition-all duration-300 transform hover:-translate-y-1 focus:outline-none focus:ring-2 focus:ring-palette-400 focus:ring-offset-2 flex items-center justify-center gap-2 group cursor-pointer">
              <span>{homepageConfig?.searchBar?.buttonText || 'Search Jobs'}</span>
              {(homepageConfig?.searchBar?.showArrow ?? true) && (
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 group-hover:translate-x-1 transition-transform" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M10.293 3.293a1 1 0 011.414 0l6 6a1 1 0 010 1.414l-6 6a1 1 0 01-1.414-1.414L14.586 11H3a1 1 0 110-2h11.586l-4.293-4.293a1 1 0 010-1.414z" clipRule="evenodd" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Jobs List Section */}
        <div id="jobs-section" className="w-full max-w-6xl relative z-10 flex flex-col space-y-6 pb-12 mt-2">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-6 gap-4">
            <div>
              <h2 className="text-2xl md:text-3xl font-bold text-green-900 flex items-center gap-2">
                <span>{homepageConfig?.jobCards?.heading || 'Latest Opportunities'}</span>
                {(homepageConfig?.jobCards?.showSparkleIcon ?? true) && (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 text-green-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" />
                  </svg>
                )}
              </h2>
              <p className="text-gray-500 mt-2 font-medium">
                {filteredHomepageJobs.length > 0 
                  ? (homepageConfig?.jobCards?.subtextTemplate || 'Showing {count} jobs').replace('{count}', Math.min(visibleJobsCount, filteredHomepageJobs.length))
                  : "No jobs found matching your criteria."}
              </p>
            </div>
            {filteredHomepageJobs.length > visibleJobsCount ? (
              <button 
                onClick={() => setVisibleJobsCount(prev => prev + (homepageConfig?.jobCards?.showMoreCount || 6))}
                className="border border-green-200 text-green-800 rounded-full px-5 py-2.5 text-sm font-semibold hover:bg-green-50 transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
              >
                {homepageConfig?.jobCards?.viewAllButtonText || 'View All Jobs'} &rarr;
              </button>
            ) : filteredHomepageJobs.length > (homepageConfig?.jobCards?.initialCount ?? 6) ? (
              <button 
                onClick={() => setVisibleJobsCount(homepageConfig?.jobCards?.initialCount ?? 6)}
                className="border border-gray-200 text-gray-600 rounded-full px-5 py-2.5 text-sm font-semibold hover:bg-gray-50 transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
              >
                Show Less &uarr;
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredHomepageJobs.slice(0, visibleJobsCount).map(job => (
              <div key={job.id} className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow flex flex-col">
                <div className="flex items-start gap-4 mb-5">
                  <div className="w-14 h-14 bg-green-50 rounded-full flex items-center justify-center font-bold text-green-800 text-2xl flex-shrink-0 overflow-hidden border border-gray-100">
                    {(job.companyLogo || job.employerId?.companyLogo) ? (
                      <img src={job.companyLogo || job.employerId?.companyLogo} alt={job.company} className="w-full h-full object-cover" />
                    ) : (
                      job.companyInitial || job.company.charAt(0)
                    )}
                  </div>
                  <div className="flex flex-col flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-gray-900">{job.company}</span>
                    </div>
                    <div className="flex items-center text-gray-500 text-sm mt-1 gap-1.5">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                      </svg>
                      {job.details?.industry || job.industry || 'Company'}
                    </div>
                  </div>
                  <button 
                    type="button"
                    onClick={() => setIsEmployeeLoginOpen(true)}
                    className="text-gray-400 hover:text-green-700 transition-colors cursor-pointer p-1 rounded-full hover:bg-green-50"
                    title="Save Job"
                    aria-label="Save Job"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                    </svg>
                  </button>
                </div>
                
                <h3 className="font-bold text-gray-900 text-lg mb-4 leading-snug">{job.title}</h3>
                
                <div className="flex flex-wrap gap-3 mb-6">
                  <span className="flex items-center gap-1.5 px-3 py-1.5 bg-green-50 text-green-700 text-xs font-bold rounded-full">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    {job.location}
                  </span>
                  <span className="flex items-center gap-1.5 px-3 py-1.5 bg-green-50 text-green-700 text-xs font-bold rounded-full">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                    {job.details?.employmentType || 'Full-Time'}
                  </span>
                </div>
                
                <hr className="mt-auto border-gray-100 mb-4" />
                
                <div className="flex items-center justify-between">
                  <div className="flex items-start gap-3">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-green-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                    <div>
                      <span className="text-gray-500 text-[11px] uppercase tracking-wider font-semibold block mb-0.5">Salary</span>
                      <span className="font-bold text-gray-900 text-sm">
                        {job.salary 
                          ? job.salary
                              .replace(/lacs\s*pa/gi, 'PA')
                              .replace(/lac\s*pa/gi, 'PA')
                              .replace(/lpa/gi, 'PA')
                              .replace(/per\s*month/gi, 'PM')
                              .replace(/per\s*hour/gi, 'PH')
                              .trim()
                          : 'Not specified'}
                      </span>
                    </div>
                  </div>
                  <button onClick={() => setIsEmployeeLoginOpen(true)} className="text-sm font-bold text-green-700 hover:text-green-800 transition-colors flex items-center gap-1 cursor-pointer">
                    Apply Now &rarr;
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Show More Pagination Button at bottom if more jobs exist */}
          {filteredHomepageJobs.length > visibleJobsCount && (
            <div className="flex justify-center pt-6">
              <button
                onClick={() => setVisibleJobsCount(prev => prev + (homepageConfig?.jobCards?.showMoreCount || 6))}
                className="px-8 py-3 bg-white border border-green-600/30 text-green-800 font-bold text-sm rounded-full shadow-sm hover:bg-green-50 hover:border-green-600 transition-all flex items-center gap-2 cursor-pointer"
              >
                <span>Show More Jobs ({filteredHomepageJobs.length - visibleJobsCount} remaining)</span>
                <span>&darr;</span>
              </button>
            </div>
          )}
        </div>
      </main>

      <Footer />
          </div>
          )
        } />
        
        <Route 
          path="/page/*" 
          element={<StaticPage />} 
        />

        {/* Direct Candidate Job Apply Routes (Shareable Link) */}
        <Route 
          path="/apply-job/:jobId" 
          element={<DirectJobApply onAuthSuccess={handleDirectApplyAuthSuccess} />} 
        />
        <Route 
          path="/apply/:jobId" 
          element={<DirectJobApply onAuthSuccess={handleDirectApplyAuthSuccess} />} 
        />
        <Route 
          path="/jobs/:jobId" 
          element={<DirectJobApply onAuthSuccess={handleDirectApplyAuthSuccess} />} 
        />
        <Route 
          path="/job/:jobId" 
          element={<DirectJobApply onAuthSuccess={handleDirectApplyAuthSuccess} />} 
        />
        
        <Route 
          path="/employee" 
          element={
            isLoggedIn && userRole === 'employee' ? (
              USE_NEW_HOME_UI ? (
                <SjHomeView
                  isLoggedIn={isLoggedIn}
                  userRole={userRole}
                  jobs={homepageJobs.length > 0 ? homepageJobs : jobs}
                  applyToJob={applyToJob}
                  homepageConfig={homepageConfig}
                  onOpenEmployeeLogin={() => setIsEmployeeLoginOpen(true)}
                  onOpenEmployerLogin={() => { setIsConsultantMode(false); setIsEmployerLoginOpen(true); }}
                  onOpenConsultantLogin={() => { setIsConsultantMode(true); setIsEmployerLoginOpen(true); }}
                  onSignOut={handleSignOut}
                />
              ) : (
                <EmployeeHomepage jobs={homepageJobs.length > 0 ? homepageJobs : jobs} applyToJob={applyToJob} />
              )
            ) : (
              <Navigate to="/" />
            )
          } 
        />

        <Route 
          path="/employee/onboarding" 
          element={isLoggedIn && userRole === 'employee' ? <EmployeeOnboarding /> : <Navigate to="/" />} 
        />

        <Route 
          path="/profile" 
          element={isLoggedIn && userRole === 'employee' ? <EmployeeProfile /> : <Navigate to="/" />} 
        />
        <Route 
          path="/employee/profile" 
          element={isLoggedIn && userRole === 'employee' ? <EmployeeProfile /> : <Navigate to="/" />} 
        />

        <Route 
          path="/my-jobs" 
          element={<MyJobs jobs={jobs} />} 
        />
        <Route 
          path="/employee/myjobs" 
          element={<MyJobs jobs={jobs} />} 
        />
        <Route 
          path="/employee/my-jobs" 
          element={<MyJobs jobs={jobs} />} 
        />

        <Route 
          path="/employee/messages" 
          element={isLoggedIn && userRole === 'employee' ? <EmployeeMessages /> : <Navigate to="/" />} 
        />

        {/* Employer Routes */}
        <Route 
          path="/employer/*" 
          element={
            isLoggedIn && userRole === 'employer' ? (
              <EmployerDashboard 
                jobs={employerJobs} 
                addJob={addJob}
                updateJob={updateJob}
                candidates={candidates}
                updateCandidateStatus={updateCandidateStatus}
                toggleJobStatus={toggleJobStatus}
              />
            ) : <Navigate to="/" />
          } 
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      <div className={USE_NEW_HOME_UI ? 'sj-theme sj-auth-modals' : ''}>
        <EmployeeLoginModal 
          isOpen={isEmployeeLoginOpen} 
          onClose={() => setIsEmployeeLoginOpen(false)} 
          onRegisterClick={openRegister}
          onLoginSuccess={handleEmployeeLoginSuccess}
        />
        <EmployeeRegisterModal 
          isOpen={isEmployeeRegisterOpen}
          onClose={() => setIsEmployeeRegisterOpen(false)}
          onLoginClick={openLogin}
          onLoginSuccess={handleEmployeeLoginSuccess}
        />
        <EmployerLoginModal 
          isOpen={isEmployerLoginOpen} 
          isConsultant={isConsultantMode}
          onClose={() => { setIsEmployerLoginOpen(false); setIsConsultantMode(false); }} 
          onRegisterClick={openEmployerRegister}
          onLoginSuccess={handleEmployerLoginSuccess}
          onSwitchMode={openEmployerLogin}
        />
        <EmployerRegisterModal 
          isOpen={isEmployerRegisterOpen}
          isConsultant={employerRegisterInitialData?.isConsultant !== undefined ? employerRegisterInitialData.isConsultant : isConsultantMode}
          initialData={employerRegisterInitialData}
          onClose={() => { 
            setIsEmployerRegisterOpen(false); 
            setEmployerRegisterInitialData(null); 
            setIsConsultantMode(false);
            // Clear any saved draft when user manually closes modal
            try { 
              sessionStorage.removeItem('emp_register_draft_employer');
              sessionStorage.removeItem('emp_register_draft_consultant');
            } catch (_) {}
          }}
          onLoginClick={openEmployerLogin}
          onLoginSuccess={handleEmployerLoginSuccess}
        />
      </div>
      {googlePrivacyUser && (
        <GooglePrivacyModal 
          isOpen={Boolean(googlePrivacyUser)} 
          user={googlePrivacyUser}
          onComplete={(chosenPrivacy) => {
            const userFirstName = googlePrivacyUser?.profile?.firstName || (googlePrivacyUser?.name ? googlePrivacyUser.name.split(' ')[0] : '');
            setGooglePrivacyUser(null);
            navigate('/employee', { state: { loggedIn: true, userName: userFirstName } });
          }}
        />
      )}
      <SupportWidget />
    </>
  )
}

export default App
