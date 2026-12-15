import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import SjLoggedInHeader from '../sj-home/SjLoggedInHeader';
import SjGuestHeader from '../sj-home/SjGuestHeader';
import SjFooter from '../sj-home/SjFooter';
import ImageCropperModal from '../common/ImageCropperModal';
import VideoPlayer from '../common/VideoPlayer';
import AccountSecuritySection from './AccountSecuritySection';
import PrivacySettingsSection from './PrivacySettingsSection';

import ProfileHero from './ProfileHero';
import ProfileSidebar from './ProfileSidebar';
import BasicDetailsModal from './BasicDetailsModal';
import EducationModal from './EducationModal';
import ExperienceModal from './ExperienceModal';
import SkillsModal from './SkillsModal';

import {
  IconPin,
  IconBag,
  IconPhone,
  IconMail,
  IconVerified,
  IconPen,
  IconPlus,
  IconClose,
  IconUpload,
  IconBack,
  IconTrash
} from './ProfileIcons';

import { uploadFileToStorage } from '../../utils/firebaseStorage';
import { uploadVideoToMux } from '../../utils/muxUpload';
import { compressFileIfNeeded, formatFileSize, calculateSavedPercent } from '../../utils/fileCompressor';
import FileCompressorModal from '../common/FileCompressorModal';
import DocumentPreviewModal from '../common/DocumentPreviewModal';
import { socket } from '../../utils/socket';
import {
  sortQualifications,
  sortExperience
} from './EmployeeOnboarding';

import './EmployeeProfile.css';

const formatMonthYear = (dateStr) => {
  if (!dateStr) return '';
  const [year, month] = dateStr.split('-');
  if (!year || !month) return dateStr;
  const monthsList = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mIdx = parseInt(month, 10) - 1;
  return `${monthsList[mIdx] || month} ${year}`;
};

const getCurrencySymbol = (currencyCode) => {
  const symbols = {
    INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'د.إ',
    CAD: '$', AUD: '$', SGD: '$', SAR: '﷼', QAR: '﷼',
    OMR: '﷼', KWD: 'د.ك', BHD: '.د.ب', JPY: '¥', CNY: '¥',
    CHF: 'Fr', HKD: '$', NZD: '$', MYR: 'RM', ZAR: 'R',
    THB: '฿', PHP: '₱', IDR: 'Rp', VND: '₫', BRL: 'R$',
    RUB: '₽', KRW: '₩', TRY: '₺', MXN: '$', EGP: 'E£',
    LKR: 'Rs', PKR: 'Rs', BDT: '৳', NPR: 'Rs'
  };
  return symbols[currencyCode || 'INR'] || '₹';
};

const calculateCompanyDuration = (co) => {
  if (!co || !co.roles || co.roles.length === 0) return '';
  const parseYearMonth = (str) => {
    if (!str) return null;
    const parts = str.split('-');
    if (parts.length < 2) return null;
    return parseInt(parts[0], 10) * 12 + parseInt(parts[1], 10) - 1;
  };

  let earliest = Infinity;
  let latest = -Infinity;
  const now = new Date();
  const currentMonthIdx = now.getFullYear() * 12 + now.getMonth();

  co.roles.forEach(r => {
    const j = parseYearMonth(r.joiningDate);
    if (j !== null && j < earliest) earliest = j;

    if (r.currentCompany) {
      if (currentMonthIdx > latest) latest = currentMonthIdx;
    } else {
      const l = parseYearMonth(r.leavingDate);
      if (l !== null && l > latest) latest = l;
    }
  });

  if (earliest === Infinity || latest === -Infinity || latest < earliest) return '';
  const totalMonths = Math.max(1, latest - earliest + 1);
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;

  let res = '';
  if (years > 0) res += `${years} yr${years > 1 ? 's' : ''}`;
  if (years > 0 && months > 0) res += ' ';
  if (months > 0) res += `${months} month${months > 1 ? 's' : ''}`;
  return res || '1 month';
};

const calculateRoleDuration = (joiningDate, leavingDate, isCurrent) => {
  if (!joiningDate) return '';
  const parseYearMonth = (str) => {
    if (!str) return null;
    const parts = str.split('-');
    if (parts.length < 2) return null;
    return parseInt(parts[0], 10) * 12 + parseInt(parts[1], 10) - 1;
  };
  const j = parseYearMonth(joiningDate);
  if (j === null) return '';
  const now = new Date();
  const currentMonthIdx = now.getFullYear() * 12 + now.getMonth();
  const l = isCurrent ? currentMonthIdx : parseYearMonth(leavingDate);
  if (l === null || l < j) return '';
  const totalMonths = Math.max(1, l - j + 1);
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  let res = '';
  if (years > 0) res += `${years} yr${years > 1 ? 's' : ''}`;
  if (years > 0 && months > 0) res += ' ';
  if (months > 0) res += `${months} month${months > 1 ? 's' : ''}`;
  return res || '1 month';
};

const EmployeeProfile = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const isProgrammaticScrollRef = useRef(false);
  const scrollTimeoutRef = useRef(null);
  const resumeFileRef = useRef(null);
  const coverLetterFileRef = useRef(null);

  // Active navigation tab
  const [activeTab, setActiveTab] = useState(() => {
    if (location.state?.tab === 'security' || location.search.includes('tab=security') || location.hash === '#security') {
      return 'security';
    }
    if (location.state?.tab === 'privacy' || location.search.includes('tab=privacy') || location.hash === '#privacy') {
      return 'privacy';
    }
    return location.state?.tab || 'basic';
  });

  // Modal states
  const [isBasicModalOpen, setIsBasicModalOpen] = useState(false);
  const [isEduModalOpen, setIsEduModalOpen] = useState(false);
  const [editingEduIdx, setEditingEduIdx] = useState(-1);
  const [isExpModalOpen, setIsExpModalOpen] = useState(false);
  const [editingExpIdx, setEditingExpIdx] = useState(-1);
  const [isSkillsModalOpen, setIsSkillsModalOpen] = useState(false);
  const [isAvatarModalOpen, setIsAvatarModalOpen] = useState(false);
  const [cropFile, setCropFile] = useState(null);
  const [isMissingDetailsModalOpen, setIsMissingDetailsModalOpen] = useState(false);
  const [modalMissingItems, setModalMissingItems] = useState([]);
  const [toastMessage, setToastMessage] = useState('');

  // Uploading and file states
  const [isUploading, setIsUploading] = useState(false);
  const [uploadingType, setUploadingType] = useState(null);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [videoProfileMode, setVideoProfileMode] = useState('upload');
  const [videoProfileLink, setVideoProfileLink] = useState('');
  const [docError, setDocError] = useState({ resume: '', coverLetter: '', introVideo: '' });
  const [isCompressorModalOpen, setIsCompressorModalOpen] = useState(false);
  const [compressorTargetField, setCompressorTargetField] = useState('resume');
  const [isCompressingDoc, setIsCompressingDoc] = useState(false);
  const [compressionBadge, setCompressionBadge] = useState({ resume: null, coverLetter: null });
  const [previewDocData, setPreviewDocData] = useState(null);

  // Main Form Data State
  const [formData, setFormData] = useState({
    firstName: 'Yash',
    lastName: 'Raj Singh',
    countryCode: '+91',
    phone: '',
    email: '',
    brief: '',
    avatar: '',
    qualifications: [],
    isFresher: false,
    experience: [],
    location: '',
    preferredLocation: '',
    industry: '',
    designation: '',
    totalExperience: '',
    isProfilePrivate: true,
    documents: {
      resume: '',
      coverLetter: '',
      introVideo: '',
      videoVisibility: 'everyone'
    },
    isVideoApproved: false,
    videoApprovalStatus: 'none',
    documentsMeta: {},
    professionalDetails: {
      currentSalary: '',
      expectedSalary: '',
      linkedinUrl: '',
      majorAchievements: '',
      skills: '',
      salaryType: 'Yearly',
      currency: 'INR'
    }
  });

  const [isLoaded, setIsLoaded] = useState(false);
  const [cmsConfig, setCmsConfig] = useState(null);

  // Profile and login state for header matching Homepage, MyJobs and Messages
  const [isLoggedIn, setIsLoggedIn] = useState(
    () => Boolean(localStorage.getItem('employeeToken') || localStorage.getItem('token'))
  );
  const [homepageConfig, setHomepageConfig] = useState(null);
  const [effectiveJobs, setEffectiveJobs] = useState([]);
  const [savedJobsCount, setSavedJobsCount] = useState(0);
  const [hasUnreadMessages, setHasUnreadMessages] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  // Header search state (navigates to /employee on search)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLocation, setSearchLocation] = useState('');
  const [searchExperience, setSearchExperience] = useState('All');
  const [searchPostingDate, setSearchPostingDate] = useState('Any time');

  const handleHeaderSearch = (q, loc, exp, date) => {
    navigate('/employee', {
      state: {
        searchFilters: {
          keyword: q !== undefined ? q : searchQuery,
          location: loc !== undefined ? loc : searchLocation,
          experience: exp !== undefined ? exp : searchExperience,
          postingDate: date !== undefined ? date : searchPostingDate,
        }
      }
    });
  };

  const handleSignOut = () => {
    localStorage.removeItem('employeeToken');
    localStorage.removeItem('token');
    localStorage.removeItem('employeeUser');
    localStorage.removeItem('userProfile');
    localStorage.removeItem('userRole');
    setIsLoggedIn(false);
    navigate('/employee');
  };

  const showToast = (text) => {
    setToastMessage(text);
    setTimeout(() => {
      setToastMessage('');
    }, 2400);
  };

  // Tab click handler with smooth scroll
  const handleTabClick = (tabId) => {
    isProgrammaticScrollRef.current = true;
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    setActiveTab(tabId);

    if (tabId === 'security' || tabId === 'privacy') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setTimeout(() => {
        const el = document.getElementById(tabId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 40);
    }

    scrollTimeoutRef.current = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 850);
  };

  // Sync route query / hash / state
  useEffect(() => {
    if (location.state?.tab === 'security' || location.search.includes('tab=security') || location.hash === '#security') {
      setActiveTab('security');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (location.state?.tab === 'privacy' || location.search.includes('tab=privacy') || location.hash === '#privacy') {
      setActiveTab('privacy');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (location.state?.tab && location.state.tab !== 'security' && location.state.tab !== 'privacy') {
      setActiveTab(location.state.tab);
    }
  }, [location.state, location.search, location.hash]);

  // Fetch CMS config and navbar data
  useEffect(() => {
    const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
    const fetchCms = async () => {
      try {
        const res = await fetch(`${apiUrl}/api/homepage`);
        const data = await res.json();
        if (data.success && data.data) {
          setHomepageConfig(data.data);
          if (data.data.employeeOnboarding) {
            setCmsConfig(data.data.employeeOnboarding);
          }
        } else if (data?.employeeOnboarding) {
          setCmsConfig(data.employeeOnboarding);
        }
      } catch (err) {
        console.error("Failed to fetch CMS config in EmployeeProfile:", err);
      }
    };
    fetchCms();

    // Saved jobs count
    try {
      const saved = JSON.parse(localStorage.getItem('savedJobs') || '[]');
      if (Array.isArray(saved)) setSavedJobsCount(saved.length);
    } catch (_) {}

    // Jobs for autocomplete
    fetch(`${apiUrl}/api/employee/jobs`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const rawList = Array.isArray(json?.data) ? json.data : (Array.isArray(json) ? json : json?.jobs || []);
        const jList = rawList.map(j => ({
          ...j,
          id: j._id || j.id,
          company: j.company || j.employerId?.companyName || j.companyName || 'SahiJob',
          companyInitial: (j.company || j.employerId?.companyName || j.companyName || j.title || 'S').trim().charAt(0).toUpperCase(),
          location: j.location || j.details?.workLocation || 'Anywhere in India'
        }));
        setEffectiveJobs(jList);
      })
      .catch(() => {});

    // Unread messages count
    const token = localStorage.getItem('employeeToken');
    if (token) {
      fetch(`${apiUrl}/api/employee/messages/unread-count`, {
        headers: { Authorization: `Bearer ${token}` }
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          const cnt = json?.count ?? json?.unreadCount ?? 0;
          setUnreadCount(cnt);
          if (cnt > 0) {
            setHasUnreadMessages(true);
          }
        })
        .catch(() => {});
    }
  }, []);

  // Profile edit controls use the same config as onboarding. Update an open
  // profile instantly when an admin saves a new configuration.
  useEffect(() => {
    const handleCmsUpdate = ({ employeeOnboarding }) => {
      if (employeeOnboarding && typeof employeeOnboarding === 'object') {
        setCmsConfig(employeeOnboarding);
      }
    };
    socket.on('employee_onboarding_config_updated', handleCmsUpdate);
    return () => socket.off('employee_onboarding_config_updated', handleCmsUpdate);
  }, []);

  const sessionTokenRef = useRef(localStorage.getItem('employeeToken'));
  const loadedEmailRef = useRef('');
  const skipFirstAutosaveRef = useRef(true);

  // Fetch initial profile strictly from authoritative API (never merge stale cross-account localStorage)
  useEffect(() => {
    const fetchLatestProfile = async () => {
      const token = localStorage.getItem('employeeToken');
      sessionTokenRef.current = token;

      if (token) {
        try {
          const res = await fetch(`${import.meta.env.VITE_API_URL}/api/employee/profile`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          const data = await res.json();
          if (res.ok && data && data.email) {
            loadedEmailRef.current = String(data.email).trim().toLowerCase();
            const freshProfile = {
              _id: data._id || '',
              firstName: data.firstName || '',
              lastName: data.lastName || '',
              countryCode: data.countryCode || '+91',
              phone: data.phone || '',
              email: data.email || '',
              avatar: data.avatar || '',
              brief: data.brief || '',
              designation: data.designation || '',
              industry: data.industry || '',
              totalExperience: data.totalExperience || '',
              noticePeriod: data.noticePeriod || data.professionalDetails?.noticePeriod || '',
              location: data.location || '',
              preferredLocation: data.preferredLocation || '',
              isFresher: Boolean(data.isFresher),
              qualifications: sortQualifications(
                (Array.isArray(data.qualifications) ? data.qualifications : []).filter(q => q && (q.educationType || q.course || q.board || q.university))
              ),
              experience: sortExperience(
                (Array.isArray(data.experience) ? data.experience : []).filter(e => e && (e.companyName || e.roles?.some(r => r.jobTitle || r.employmentType)))
              ),
              professionalDetails: {
                currentDesignation: '',
                salaryType: 'Yearly',
                currency: 'INR',
                currentSalary: '',
                expectedSalary: '',
                noticePeriod: '',
                linkedinUrl: '',
                skills: '',
                ...(data.professionalDetails || {})
              },
              documents: {
                resume: data.resume || '',
                coverLetter: data.coverLetter || '',
                introVideo: data.introVideo || '',
                videoVisibility: data.videoVisibility || 'everyone'
              },
              resume: data.resume || '',
              coverLetter: data.coverLetter || '',
              introVideo: data.introVideo || '',
              isVideoApproved: Boolean(data.isVideoApproved),
              videoApprovalStatus: data.videoApprovalStatus || 'none',
              videoUploadedAt: data.videoUploadedAt || null,
              videoApprovedAt: data.videoApprovedAt || null,
              videoRejectionReason: data.videoRejectionReason || '',
              videoVisibility: data.videoVisibility || 'everyone',
              isProfilePrivate: data.isProfilePrivate !== undefined ? Boolean(data.isProfilePrivate) : true,
              isOnboardingCompleted: Boolean(data.isOnboardingCompleted),
              onboardingStep: data.onboardingStep || 1
            };
            skipFirstAutosaveRef.current = true;
            setFormData(freshProfile);
            localStorage.setItem('userProfile', JSON.stringify(freshProfile));
            setIsLoaded(true);
            return;
          }
        } catch (err) {
          console.error("Failed to fetch latest profile:", err);
        }
      }

      // Fallback to localStorage only if unauthenticated or API unreachable (do NOT mark dirty for autosave)
      const saved = localStorage.getItem('userProfile');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.qualifications && Array.isArray(parsed.qualifications)) {
            parsed.qualifications = sortQualifications(
              parsed.qualifications.filter(q => q && (q.educationType || q.course || q.board || q.university))
            );
          }
          if (parsed.experience && Array.isArray(parsed.experience)) {
            parsed.experience = sortExperience(
              parsed.experience.filter(e => e && (e.companyName || e.roles?.some(r => r.jobTitle || r.employmentType)))
            );
          }
          setFormData(prev => ({
            ...prev,
            ...parsed,
            documents: { ...(prev.documents || {}), ...(parsed.documents || {}) }
          }));
        } catch (e) {
          console.error("Failed to parse local profile data");
        }
      }
    };

    fetchLatestProfile();
  }, []);

  // Autosave to API debounced (only after authoritative load & actual user edit, with cross-account guard)
  useEffect(() => {
    if (!isLoaded) return;
    if (skipFirstAutosaveRef.current) {
      skipFirstAutosaveRef.current = false;
      return;
    }

    const token = localStorage.getItem('employeeToken');
    if (!token || (sessionTokenRef.current && token !== sessionTokenRef.current)) {
      console.warn('[EmployeeProfile] Session switched in another tab; skipping autosave.');
      return;
    }
    if (
      !loadedEmailRef.current ||
      !formData?.email ||
      String(formData.email).trim().toLowerCase() !== loadedEmailRef.current
    ) {
      console.warn('[EmployeeProfile] Email mismatch; skipping autosave.');
      return;
    }

    localStorage.setItem('userProfile', JSON.stringify(formData));
    localStorage.setItem('hasProfile', 'true');

    const timer = setTimeout(async () => {
      try {
        const latestToken = localStorage.getItem('employeeToken');
        if (!latestToken || (sessionTokenRef.current && latestToken !== sessionTokenRef.current)) {
          return;
        }
        await fetch(`${import.meta.env.VITE_API_URL}/api/employee/profile`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${latestToken}`
          },
          body: JSON.stringify(formData)
        });
      } catch (err) {
        console.error("Profile autosave error:", err);
      }
    }, 1500);

    return () => clearTimeout(timer);
  }, [formData, isLoaded]);

  // Intersection observer for sidebar highlight
  useEffect(() => {
    if (activeTab === 'security' || activeTab === 'privacy') return;

    const tabsList = ['basic', 'edu', 'work', 'skills', 'documents'];
    const observer = new IntersectionObserver(
      (entries) => {
        if (isProgrammaticScrollRef.current) return;
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveTab(entry.target.id);
          }
        });
      },
      { rootMargin: '-20% 0px -70% 0px' }
    );

    tabsList.forEach(id => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [activeTab]);

  // Profile completion calculation
  const calculateProfileCompletion = () => {
    let score = 0;
    const missing = [];

    if (formData.firstName && formData.lastName) score += 10;
    else missing.push({ label: 'Add Full Name', points: 10, target: 'basic' });

    if (formData.phone) score += 10;
    else missing.push({ label: 'Add Phone Number', points: 10, target: 'basic' });

    if (!formData.isFresher) {
      if (formData.designation && formData.professionalDetails?.currentSalary) {
        score += 10;
      } else {
        missing.push({ label: 'Professional Overview', points: 10, target: 'skills' });
      }
    } else {
      if (formData.professionalDetails?.expectedSalary) {
        score += 10;
      } else {
        missing.push({ label: 'Professional Overview', points: 10, target: 'skills' });
      }
    }

    if (formData.brief) {
      score += 10;
    } else {
      missing.push({ label: 'Add Brief about yourself', target: 'basic', points: 10 });
    }

    if (formData.avatar) {
      score += 5;
    } else {
      missing.push({ label: 'Add Profile Picture', target: 'basic', points: 5 });
    }

    if (formData.qualifications && formData.qualifications.length > 0) score += 15;
    else missing.push({ label: 'Add Education', points: 15, target: 'edu' });

    if (formData.isFresher || (formData.experience && formData.experience.length > 0)) score += 15;
    else missing.push({ label: 'Add Work Experience', points: 15, target: 'work' });

    if (formData.professionalDetails?.skills) score += 10;
    else missing.push({ label: 'Add Skills', points: 10, target: 'skills' });

    if (formData.documents?.resume) {
      score += 15;
    } else {
      missing.push({ label: 'Upload Resume', target: 'documents', points: 15 });
    }

    return { score, missing };
  };

  const { score, missing } = calculateProfileCompletion();

  // Document Helpers
  const docs = formData.documents || {};
  const docsMeta = formData.documentsMeta || {};

  const setDoc = (field, val, file = null) => {
    const updatedDocs = { ...(formData.documents || {}), [field]: val };
    const updatedMeta = { ...(formData.documentsMeta || {}) };
    if (val && file) {
      const origSize = file.originalSize || file.size;
      const compSize = file.size;
      const wasCompressed = file.wasCompressed || origSize > compSize;
      const savedPct = file.savedPercent || calculateSavedPercent(origSize, compSize);
      updatedMeta[field] = {
        name: file.name,
        size: formatFileSize(compSize),
        rawSize: compSize,
        wasCompressed,
        originalSize: formatFileSize(origSize),
        compressedSize: formatFileSize(compSize),
        savedPercent: savedPct
      };
    } else if (!val) {
      delete updatedMeta[field];
    }
    const extraVideoFields = field === 'introVideo'
      ? (val
          ? { isVideoApproved: false, videoApprovalStatus: 'pending', videoUploadedAt: new Date().toISOString() }
          : { isVideoApproved: false, videoApprovalStatus: 'none', videoUploadedAt: null, videoApprovedAt: null })
      : {};

    const nextState = {
      ...formData,
      [field]: val || '',
      ...extraVideoFields,
      documents: updatedDocs,
      documentsMeta: updatedMeta
    };

    setFormData(nextState);
    localStorage.setItem('userProfile', JSON.stringify(nextState));

    // When candidate updates, replaces or removes introVideo, immediately persist to backend
    // so video access is turned OFF right away without waiting for debounced autosave!
    if (field === 'introVideo') {
      const token = localStorage.getItem('employeeToken');
      if (token) {
        fetch(`${import.meta.env.VITE_API_URL}/api/employee/profile`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            introVideo: val || '',
            documents: {
              ...(formData.documents || {}),
              introVideo: val || ''
            },
            isVideoApproved: false,
            videoApprovalStatus: val ? 'pending' : 'none',
            videoUploadedAt: val ? new Date().toISOString() : null,
            videoApprovedAt: null,
            videoRejectionReason: ''
          })
        }).catch(err => console.error("Immediate video update save error:", err));
      }
    }
  };

  const handleOpenPreview = (type) => {
    const url = docs[type];
    if (!url) return;
    const meta = docsMeta[type];
    const name = meta?.name || (type === 'resume' ? 'Resume Document' : 'Cover Letter Document');
    setPreviewDocData({
      url,
      name,
      meta
    });
  };

  const handleVisibilityChange = async (visibility) => {
    setFormData(prev => ({
      ...prev,
      videoVisibility: visibility,
      documents: { ...(prev.documents || {}), videoVisibility: visibility }
    }));

    try {
      const token = localStorage.getItem('employeeToken');
      if (token) {
        await fetch(`${import.meta.env.VITE_API_URL}/api/employee/profile`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            videoVisibility: visibility,
            documents: { videoVisibility: visibility }
          })
        });
      }
    } catch (err) {
      console.error("Direct visibility save error:", err);
    }
  };

  const getStepField = (stepKey, fieldKey, defaultLabel, defaultPlaceholder, defaultRequired = true) => {
    const field = cmsConfig?.[stepKey]?.fields?.[fieldKey];
    let ph = field?.placeholder;
    if (stepKey === 'step5' && (fieldKey === 'resume' || fieldKey === 'coverLetter')) {
      if (!ph || ph.includes('5MB') || ph.includes('5mb') || ph === 'Upload Cover Letter (PDF/DOCX)' || ph === 'Upload PDF or DOCX (Max 5MB)' || ph.toLowerCase().includes('pdf or docx') || ph.toLowerCase().includes('cover letter (pdf/docx)')) {
        ph = defaultPlaceholder || 'Supported Formats: doc, docx, pdf, upto 300KB';
      }
    }
    return {
      label: field?.label || defaultLabel,
      placeholder: ph || defaultPlaceholder,
      isRequired: field?.isRequired !== undefined ? field.isRequired : defaultRequired
    };
  };

  const getFileName = (url, fallback = 'Uploaded Document') => {
    if (!url) return '';
    if (!url.startsWith('http')) return url;
    return fallback;
  };

  const handleAttachVideoLink = (e) => {
    e?.preventDefault();
    if (!videoProfileLink.trim()) {
      setDocError(prev => ({ ...prev, introVideo: 'Please enter a valid video link (YouTube, Loom, Vimeo, Drive, or video URL)' }));
      return;
    }
    setDocError(prev => ({ ...prev, introVideo: '' }));
    setDoc('introVideo', videoProfileLink.trim());
    showToast('Video link attached');
  };

  const handleFileUpload = async (e, type, directFile = null) => {
    const file = directFile || e?.target?.files?.[0];
    if (!file) return;

    setDocError(prev => ({ ...prev, [type]: '' }));
    setIsUploading(true);
    setUploadingType(type);
    if (type === 'introVideo') setVideoUploadProgress(0);

    try {
      if (type === 'introVideo') {
        const MAX_VIDEO_SIZE = 200 * 1024 * 1024; // 200MB
        if (file.size > MAX_VIDEO_SIZE) {
          const fileSizeMB = (file.size / (1024 * 1024)).toFixed(1);
          setDocError(prev => ({
            ...prev,
            introVideo: `Video file size (${fileSizeMB}MB) exceeds the 200MB limit. Please choose a smaller video.`
          }));
          showToast(`Video size exceeds 200MB limit`, 'error');
          if (e?.target) e.target.value = '';
          setIsUploading(false);
          setUploadingType(null);
          return;
        }

        // Check video duration (Max 3 minutes / 180 seconds)
        const duration = await new Promise((resolve) => {
          try {
            const video = document.createElement('video');
            video.preload = 'metadata';
            const url = URL.createObjectURL(file);
            video.src = url;

            let resolved = false;
            const done = (dur) => {
              if (!resolved) {
                resolved = true;
                URL.revokeObjectURL(url);
                resolve(dur || 0);
              }
            };

            video.onloadedmetadata = () => done(video.duration);
            video.ondurationchange = () => {
              if (video.duration && !resolved) done(video.duration);
            };
            video.onerror = () => done(0);
            setTimeout(() => done(0), 4000);
          } catch {
            resolve(0);
          }
        });

        const MAX_VIDEO_DURATION = 180; // 3 minutes in seconds
        if (duration > MAX_VIDEO_DURATION) {
          const mins = Math.floor(duration / 60);
          const secs = Math.round(duration % 60);
          const durationText = `${mins} min${mins > 1 ? 's' : ''}${secs > 0 ? ` ${secs} sec` : ''}`;
          setDocError(prev => ({
            ...prev,
            introVideo: `Video length (${durationText}) exceeds the 3-minute limit. Please upload a video under 3 minutes.`
          }));
          showToast(`Video duration (${durationText}) exceeds 3-minute limit`, 'error');
          if (e?.target) e.target.value = '';
          setIsUploading(false);
          setUploadingType(null);
          return;
        }

        const muxRes = await uploadVideoToMux(file, (p) => setVideoUploadProgress(p));
        const finalUrl = muxRes?.playbackId ? muxRes.playbackId : (muxRes?.streamUrl || '');
        if (finalUrl) {
          setDoc('introVideo', finalUrl, file);
        } else {
          const downloadURL = await uploadFileToStorage(file, 'employee_videos');
          setDoc('introVideo', downloadURL, file);
        }
        showToast('Video uploaded successfully');
      } else {
        // Resume or Cover letter: max 300KB
        setIsCompressingDoc(true);
        const originalFileSize = file.size;
        let compressed = file;
        try {
          compressed = await compressFileIfNeeded(file);
          if (compressed && compressed.size < originalFileSize) {
            setCompressionBadge(prev => ({
              ...prev,
              [type]: {
                original: formatFileSize(originalFileSize),
                compressed: formatFileSize(compressed.size),
                size: formatFileSize(compressed.size),
                saved: calculateSavedPercent(originalFileSize, compressed.size),
                wasCompressed: true
              }
            }));
          } else {
            setCompressionBadge(prev => ({
              ...prev,
              [type]: {
                original: formatFileSize(originalFileSize),
                compressed: formatFileSize(compressed.size),
                size: formatFileSize(compressed.size),
                saved: 0,
                wasCompressed: false
              }
            }));
          }
        } finally {
          setIsCompressingDoc(false);
        }

        const MAX_DOC_SIZE = 300 * 1024;
        if (compressed.size > MAX_DOC_SIZE) {
          setDocError(prev => ({
            ...prev,
            [type]: `File size exceeds 300KB limit (${Math.round(compressed.size / 1024)}KB) even after compression. Please upload a smaller document.`
          }));
          return;
        }

        const downloadURL = await uploadFileToStorage(compressed, `employee_${type}`);
        setDoc(type, downloadURL, compressed);
        showToast(`${type === 'resume' ? 'Resume' : 'Cover letter'} uploaded`);
      }
    } catch (error) {
      console.error(`Upload error for ${type}:`, error);
      setDocError(prev => ({
        ...prev,
        [type]: 'Upload failed. Please try again.'
      }));
    } finally {
      setIsUploading(false);
      setUploadingType(null);
      if (e?.target) e.target.value = '';
    }
  };

  // Basic Details Modal Save
  const handleSaveBasicDetails = (updated) => {
    setFormData(prev => ({
      ...prev,
      firstName: updated.firstName,
      lastName: updated.lastName,
      countryCode: updated.countryCode,
      phone: updated.phone,
      location: updated.location,
      brief: updated.brief
    }));
    showToast('Basic details saved');
  };

  // Education Modal Handlers
  const handleOpenEducationModal = (idx = -1) => {
    setEditingEduIdx(idx);
    setIsEduModalOpen(true);
  };

  const formatEducationScore = (qual) => {
    if (!qual) return '';
    const raw = qual.percentage ?? qual.cgpa ?? qual.score ?? qual.grade;
    if (raw === undefined || raw === null || raw === '') return '';
    
    const scoreStr = String(raw).trim();
    if (!scoreStr) return '';

    const system = (qual.gradingSystem || '').toLowerCase();

    // If already formatted with %, CGPA, or Grade
    if (scoreStr.includes('%') || scoreStr.toLowerCase().includes('cgpa') || scoreStr.toLowerCase().includes('grade')) {
      return scoreStr;
    }

    // Explicit grading system check
    if (system.includes('percent')) {
      return `${scoreStr}%`;
    }
    if (system.includes('4')) {
      return `${scoreStr} / 4 CGPA`;
    }
    if (system.includes('10') || system.includes('cgpa')) {
      return `${scoreStr} CGPA`;
    }
    if (system.includes('grade')) {
      return `Grade ${scoreStr}`;
    }

    // Automatic heuristic when gradingSystem is not explicitly set
    const num = parseFloat(scoreStr);
    if (!isNaN(num)) {
      if (num > 10) {
        return `${scoreStr}%`;
      } else {
        return `${scoreStr} CGPA`;
      }
    }

    // Letter grades (e.g. A, A+, B, Distinction)
    if (/^[A-DFa-df][+-]?$/.test(scoreStr)) {
      return `Grade ${scoreStr}`;
    }

    return scoreStr;
  };

  const handleSaveEducation = (updatedEdu, idx) => {
    setFormData(prev => {
      let quals = [...(prev.qualifications || [])];
      if (idx >= 0 && idx < quals.length) {
        quals[idx] = updatedEdu;
      } else {
        quals.push(updatedEdu);
      }

      if (updatedEdu.isPrimary) {
        quals = quals.map((q, i) => ({
          ...q,
          isPrimary: idx >= 0 ? i === idx : i === quals.length - 1
        }));
      } else if (!quals.some(q => q.isPrimary) && quals.length > 0) {
        quals[0].isPrimary = true;
      }

      const sorted = sortQualifications(quals);
      localStorage.setItem('userProfile', JSON.stringify({ ...prev, qualifications: sorted }));
      return { ...prev, qualifications: sorted };
    });
    showToast(idx >= 0 ? 'Education updated' : 'Education added');
  };

  const handleDeleteEducation = (idx) => {
    setFormData(prev => {
      let quals = [...(prev.qualifications || [])].filter((_, i) => i !== idx);
      if (quals.length > 0 && !quals.some(q => q.isPrimary)) {
        quals[0].isPrimary = true;
      }
      localStorage.setItem('userProfile', JSON.stringify({ ...prev, qualifications: quals }));
      return { ...prev, qualifications: quals };
    });
    showToast('Education removed');
  };

  // Experience Modal Handlers
  const handleOpenExperienceModal = (idx = -1) => {
    setEditingExpIdx(idx);
    setIsExpModalOpen(true);
  };

  const handleSaveExperience = (updatedExp, idx) => {
    setFormData(prev => {
      let exps = [...(prev.experience || [])];
      // An employee can have only one active employer. When the edited/new
      // company contains a current role, close the current flag on every
      // other company before persisting the profile.
      const hasCurrentRole = (updatedExp.roles || []).some(role => role?.currentCompany === true);
      if (hasCurrentRole) {
        exps = exps.map((experience, experienceIndex) => {
          if (experienceIndex === idx) return experience;
          return {
            ...experience,
            noticePeriod: '',
            roles: (experience.roles || []).map(role => ({
              ...role,
              currentCompany: false,
              leavingDate: role.leavingDate || new Date().toISOString().slice(0, 7)
            }))
          };
        });
      } else {
        updatedExp = { ...updatedExp, noticePeriod: '' };
      }
      if (idx >= 0 && idx < exps.length) {
        exps[idx] = updatedExp;
      } else {
        exps.push(updatedExp);
      }
      const sorted = sortExperience(exps);
      const activeNotice = hasCurrentRole ? (updatedExp.noticePeriod || '') : (sorted.find(e => e.roles?.some(r => r.currentCompany))?.noticePeriod || '');
      const updatedState = {
        ...prev,
        experience: sorted,
        noticePeriod: activeNotice || prev.noticePeriod,
        professionalDetails: {
          ...(prev.professionalDetails || {}),
          noticePeriod: activeNotice || prev.professionalDetails?.noticePeriod
        }
      };
      localStorage.setItem('userProfile', JSON.stringify(updatedState));
      return updatedState;
    });
    showToast(idx >= 0 ? 'Experience updated' : 'Experience added');
  };

  const handleDeleteExperience = (idx) => {
    setFormData(prev => {
      const exps = [...(prev.experience || [])].filter((_, i) => i !== idx);
      localStorage.setItem('userProfile', JSON.stringify({ ...prev, experience: exps }));
      return { ...prev, experience: exps };
    });
    showToast('Experience removed');
  };

  // Skills Modal Handlers
  const handleSaveSkills = (updated) => {
    let nextState;
    setFormData(prev => {
      const updatedProf = {
        ...(prev.professionalDetails || {}),
        designation: updated.designation,
        function: updated.function,
        preferredLocation: updated.preferredLocation,
        totalExperience: updated.totalExperience,
        linkedinUrl: updated.linkedinUrl,
        salaryType: updated.salaryType,
        currency: updated.currency,
        currentSalary: updated.currentSalary,
        expectedSalary: updated.expectedSalary,
        skills: updated.skillsString
      };
      const next = {
        ...prev,
        designation: updated.designation,
        industry: updated.function,
        preferredLocation: updated.preferredLocation,
        totalExperience: updated.totalExperience,
        professionalDetails: updatedProf
      };
      nextState = next;
      localStorage.setItem('userProfile', JSON.stringify(next));
      return next;
    });

    try {
      const token = localStorage.getItem('employeeToken');
      if (token && nextState) {
        fetch(`${import.meta.env.VITE_API_URL}/api/employee/profile`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(nextState)
        }).catch(err => console.error("Direct save preferences error:", err));
      }
    } catch (e) {
      console.error("Direct API save trigger error:", e);
    }

    showToast('Preferences saved');
  };

  const p = formData.professionalDetails || {};
  const currentSkills = p.skills
    ? (Array.isArray(p.skills) ? p.skills : String(p.skills).split(','))
        .map(s => (typeof s === 'string' ? s.trim() : (s?.name || s?.label || String(s || ''))))
        .filter(Boolean)
    : [];

  return (
    <div className="min-h-screen sj-profile sj-theme flex flex-col bg-[#f8fafc] text-[var(--sj-ink)] font-sjsans selection:bg-[var(--sj-accS)] selection:text-[var(--sj-ink)]">
      {/* Modern Navbar matching Homepage, MyJobs and Messages */}
      {isLoggedIn ? (
        <SjLoggedInHeader
          logoConfig={homepageConfig?.logo}
          searchTerm={searchQuery}
          onSearchTermChange={(val) => setSearchQuery(val)}
          searchLocation={searchLocation}
          onSearchLocationChange={(val) => setSearchLocation(val)}
          experience={searchExperience}
          onExperienceChange={(val) => setSearchExperience(val)}
          postingDate={searchPostingDate}
          onPostingDateChange={(val) => setSearchPostingDate(val)}
          onSubmitSearch={(q) => handleHeaderSearch(q, searchLocation, searchExperience, searchPostingDate)}
          onSelectSuggestion={(job) => handleHeaderSearch(job.title || job.t, searchLocation, searchExperience, searchPostingDate)}
          jobs={effectiveJobs}
          hideSearchOnMobile={true}
          userProfile={formData}
          savedCount={savedJobsCount}
          hasUnreadMessages={hasUnreadMessages}
          unreadCount={unreadCount}
          onNavigateHome={() => navigate('/employee')}
          onNavigateSaved={() => navigate('/employee/myjobs?tab=saved')}
          onNavigateApplied={() => navigate('/employee/myjobs?tab=applied')}
          onNavigateMessages={() => navigate('/employee/messages')}
          onNavigateProfile={() => {
            setActiveTab('basic');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onNavigateSecurity={() => handleTabClick('security')}
          onSignOut={handleSignOut}
          onLogoClick={() => navigate('/employee')}
        />
      ) : (
        <SjGuestHeader
          logoConfig={homepageConfig?.logo}
          onOpenEmployeeLogin={() => navigate('/employee')}
          onOpenEmployerLogin={() => navigate('/employer')}
          onLogoClick={() => navigate('/employee')}
        />
      )}

      {/* Main Wrap Container */}
      <main className="max-w-[1180px] w-full mx-auto px-4 sm:px-6 pt-6 pb-16 flex-1">

        {/* Back to Home Pill Button */}
        <div className="mb-5">
          <button
            type="button"
            onClick={() => navigate('/employee')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-slate-900 bg-white text-slate-900 text-[13.5px] font-bold hover:bg-slate-50 transition-all cursor-pointer shadow-2xs"
          >
            <svg className="w-4 h-4 text-slate-900" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
            </svg>
            <span>Back to Home</span>
          </button>
        </div>

        {/* Hero Banner Component (Circular Avatar as requested) */}
        <ProfileHero
          formData={formData}
          score={score}
          missing={missing}
          onOpenAvatarModal={() => setIsAvatarModalOpen(true)}
          onOpenMissingModal={() => {
            setModalMissingItems(missing);
            setIsMissingDetailsModalOpen(true);
          }}
        />

        {/* 2-Column Responsive Layout */}
        <div className="sj-lay">
          {/* Left Navigation Sidebar */}
          <ProfileSidebar
            activeTab={activeTab}
            onTabClick={handleTabClick}
            missing={missing}
            formData={formData}
            docs={docs}
          />

          {/* Right Main Content Sections */}
          <div className="min-w-0">
            {activeTab === 'security' ? (
              <AccountSecuritySection userEmail={formData.email} />
            ) : activeTab === 'privacy' ? (
              <PrivacySettingsSection userEmail={formData.email} />
            ) : (
              <div className="space-y-5" id="vProfile">
                {/* 1. Basic Details Card */}
                <section className="card sec sj-card sj-sec" id="basic">
                  <div className="sh sj-sh">
                    <div>
                      <h2>{cmsConfig?.step1?.title || 'Basic Details'}</h2>
                      <p>Your name, contact and location</p>
                    </div>
                    <button
                      type="button"
                      className="sb2 sj-sb2"
                      onClick={() => setIsBasicModalOpen(true)}
                    >
                      <IconPen className="w-4 h-4" />
                      <span>Edit</span>
                    </button>
                  </div>

                  <div className="kv sj-kv" id="bBody">
                    <div>
                      <span>First name</span>
                      <b>{formData.firstName || '—'}</b>
                    </div>
                    <div>
                      <span>Last name</span>
                      <b>{formData.lastName || '—'}</b>
                    </div>
                    <div>
                      <span>Current location</span>
                      <b>{formData.location || '—'}</b>
                    </div>
                    <div>
                      <span>Phone</span>
                      <b>{formData.countryCode ? `${formData.countryCode} ` : ''}{formData.phone || '—'}</b>
                    </div>
                    <div className="w2 sj-w2">
                      <span>Email</span>
                      <b>{formData.email || '—'}</b>
                    </div>
                    <div className="full sj-full">
                      <span>Brief about yourself</span>
                      <b>
                        {formData.brief || (
                          <em style={{ color: 'var(--mut)', fontWeight: 500 }}>
                            Add a short introduction recruiters will see first.
                          </em>
                        )}
                      </b>
                    </div>
                  </div>
                </section>

                {/* 2. Education Card */}
                <section className="card sec sj-card sj-sec" id="edu">
                  <div className="sh sj-sh">
                    <div>
                      <h2>{cmsConfig?.step2?.title || 'Education'}</h2>
                      <p>Course, university and more help recruiters understand your background</p>
                    </div>
                    <button
                      type="button"
                      className="sb2 sj-sb2"
                      onClick={() => handleOpenEducationModal(-1)}
                    >
                      <IconPlus className="w-4 h-4" />
                      <span>Add</span>
                    </button>
                  </div>

                  <div id="eBody">
                    {formData.qualifications && formData.qualifications.length > 0 ? (
                      <div className="tl edl sj-tl sj-edl">
                        {formData.qualifications.map((edu, idx) => (
                          <div key={idx} className={`r ${edu.isPrimary ? 'cur' : ''} sj-r ${edu.isPrimary ? 'sj-cur' : ''}`}>
                            <div className="rt2 sj-rt2">
                              <b>{edu.course || edu.educationType}</b>
                              {edu.isPrimary && <span className="tag sj-tag">PRIMARY</span>}
                              <button
                                type="button"
                                className="ib sj-ib ml-auto"
                                onClick={() => handleOpenEducationModal(idx)}
                                aria-label={`Edit ${edu.course || edu.educationType}`}
                              >
                                <IconPen className="w-4 h-4" />
                              </button>
                            </div>
                            <small>{edu.university || edu.board || 'Institution not specified'}</small>
                            <small>
                              {edu.educationType}
                              {edu.courseType ? ` · ${edu.courseType}` : ''}
                              {edu.startYear ? ` · ${edu.startYear} – ${edu.endYear}` : (edu.endYear ? ` · Passing: ${edu.endYear}` : '')}
                              {formatEducationScore(edu) ? ` · ${formatEducationScore(edu)}` : ''}
                            </small>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="empty sj-empty">
                        <b>No education added yet</b>
                        <span>Add your highest qualification first.</span>
                      </div>
                    )}

                    <button
                      type="button"
                      className="add sj-add"
                      style={{ marginTop: (formData.qualifications && formData.qualifications.length > 0) ? '4px' : '14px' }}
                      onClick={() => handleOpenEducationModal(-1)}
                    >
                      <IconPlus className="w-4 h-4" />
                      <span>
                        {(formData.qualifications && formData.qualifications.length > 0)
                          ? (cmsConfig?.step2?.addAnotherBtnText || 'Add another education')
                          : (cmsConfig?.step2?.addBtnText?.replace(/\s*\+\s*$/, '') || 'Add education')}
                      </span>
                    </button>
                  </div>
                </section>

                {/* 3. Work Experience Card */}
                <section className="card sec sj-card sj-sec" id="work">
                  <div className="sh sj-sh">
                    <div>
                      <h2>{cmsConfig?.step3?.title || 'Work Experience'}</h2>
                      <p>Add details of your previous and current employment</p>
                    </div>
                    <div
                      className="seg sj-seg inline-flex items-center rounded-full border border-slate-200 bg-white p-[3px] shrink-0"
                      id="xseg"
                      style={{ width: 'fit-content', maxWidth: 'fit-content', marginRight: 0 }}
                    >
                      <button
                        type="button"
                        className={`rounded-full px-4 py-1.5 text-[13px] font-semibold transition-all ${
                          formData.isFresher
                            ? 'on sj-on bg-slate-900 text-white font-bold shadow-sm'
                            : 'text-slate-600 hover:text-slate-900 bg-transparent'
                        }`}
                        onClick={() => setFormData(prev => ({ ...prev, isFresher: true }))}
                      >
                        Fresher
                      </button>
                      <button
                        type="button"
                        className={`rounded-full px-4 py-1.5 text-[13px] font-semibold transition-all ${
                          !formData.isFresher
                            ? 'on sj-on bg-slate-900 text-white font-bold shadow-sm'
                            : 'text-slate-600 hover:text-slate-900 bg-transparent'
                        }`}
                        onClick={() => setFormData(prev => ({ ...prev, isFresher: false }))}
                      >
                        Experienced
                      </button>
                    </div>
                  </div>

                  <div id="wBody">
                    {formData.isFresher ? (
                      <div className="empty sj-empty">
                        <b>You’re listed as a fresher</b>
                        <span>No problem. Switch to “Experienced” whenever you add a job.</span>
                      </div>
                    ) : (
                      <>
                        {formData.experience && formData.experience.length > 0 ? (
                          <div className="space-y-3">
                            {formData.experience.map((co, cIdx) => {
                              const isCurrent = co.roles?.some(r => r.currentCompany);
                              return (
                                <div key={cIdx} className={`co ${isCurrent ? 'now' : ''} sj-co ${isCurrent ? 'sj-now' : ''}`}>
                                  <div className="ch2 sj-co-head">
                                    <span className="ic sj-ic">
                                      {(co.companyName?.[0] || '?').toUpperCase()}
                                    </span>
                                    <div className="cn sj-cn">
                                      <h3>
                                        {co.companyName}
                                        {isCurrent && (
                                          <span className="live sj-live">
                                            <i></i>Current company
                                          </span>
                                        )}
                                      </h3>
                                      <p>
                                        {calculateCompanyDuration(co)} · {co.roles?.length || 1} role{co.roles?.length > 1 ? 's' : ''}
                                        {isCurrent && co.noticePeriod ? ` · ${co.noticePeriod}` : ''}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      className="ib sj-ib"
                                      onClick={() => handleOpenExperienceModal(cIdx)}
                                      aria-label={`Edit ${co.companyName}`}
                                    >
                                      <IconPen className="w-4 h-4" />
                                    </button>
                                  </div>

                                  <div className="tl sj-tl">
                                    {co.roles?.map((role, rIdx) => (
                                      <div key={rIdx} className={`r ${role.currentCompany ? 'cur' : ''} sj-r ${role.currentCompany ? 'sj-cur' : ''}`}>
                                        <div className="rt2 sj-rt2">
                                          <b>{role.jobTitle || 'Role'}</b>
                                          {role.currentCompany && <span className="tag sj-tag">CURRENT</span>}
                                        </div>
                                        <small>
                                          {role.employmentType || 'Full-time'}
                                          {role.joiningDate ? ` · ${formatMonthYear(role.joiningDate)} – ${role.currentCompany ? 'Present' : formatMonthYear(role.leavingDate)}` : ''}
                                          {calculateRoleDuration(role.joiningDate, role.leavingDate, role.currentCompany) ? ` · ${calculateRoleDuration(role.joiningDate, role.leavingDate, role.currentCompany)}` : ''}
                                        </small>
                                        {role.roleDescription && <p>{role.roleDescription}</p>}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="empty sj-empty">
                            <b>No experience added yet</b>
                            <span>Add companies and the roles you held.</span>
                          </div>
                        )}

                        <button
                          type="button"
                          className="add sj-add"
                          style={{ marginTop: (formData.experience && formData.experience.length > 0) ? '4px' : '14px' }}
                          onClick={() => handleOpenExperienceModal(-1)}
                        >
                          <IconPlus className="w-4 h-4" />
                          <span>
                            {(formData.experience && formData.experience.length > 0)
                              ? (cmsConfig?.step3?.addAnotherBtnText || 'Add another experience')
                              : (cmsConfig?.step3?.addBtnText?.replace(/\s*\+\s*$/, '') || 'Add experience')}
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                </section>

                {/* 4. Key Skills & Preferences Card */}
                <section className="card sec sj-card sj-sec" id="skills">
                  <div className="sh sj-sh">
                    <div>
                      <h2>{cmsConfig?.step4?.title || 'Key Skills & Preferences'}</h2>
                      <p>Highlight your skills and preferences to find matching jobs</p>
                    </div>
                    <button
                      type="button"
                      className="sb2 sj-sb2"
                      onClick={() => setIsSkillsModalOpen(true)}
                    >
                      <IconPen className="w-4 h-4" />
                      <span>Edit</span>
                    </button>
                  </div>

                  <div id="kBody">
                    <div className="kv sj-kv">
                      <div>
                        <span>Designation / Role</span>
                        <b>{formData.designation || p.designation || '—'}</b>
                      </div>
                      <div>
                        <span>Function</span>
                        <b>{p.function || formData.industry || '—'}</b>
                      </div>
                      <div>
                        <span>Preferred location</span>
                        <b>{formData.preferredLocation || p.preferredLocation || '—'}</b>
                      </div>
                      <div>
                        <span>Total experience</span>
                        <b>{p.totalExperience || formData.totalExperience || (formData.isFresher ? 'Fresher' : '—')}</b>
                      </div>
                      <div>
                        <span>Current CTC</span>
                        <b>
                          {p.currentSalary
                            ? `${getCurrencySymbol(p.currency)} ${p.currentSalary} (${p.salaryType || 'Yearly'})`
                            : '—'}
                        </b>
                      </div>
                      <div>
                        <span>Expected CTC</span>
                        <b>
                          {p.expectedSalary
                            ? `${getCurrencySymbol(p.currency)} ${p.expectedSalary} (${p.salaryType || 'Yearly'})`
                            : '—'}
                        </b>
                      </div>
                      <div className="full sj-full">
                        <span>LinkedIn</span>
                        <b>
                          {p.linkedinUrl ? (
                            <a
                              href={p.linkedinUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--p)', textDecoration: 'none' }}
                              className="hover:underline"
                            >
                              {p.linkedinUrl}
                            </a>
                          ) : (
                            '—'
                          )}
                        </b>
                      </div>
                    </div>

                    <div style={{ marginTop: '20px' }}>
                      <span className="lb" style={{ color: 'var(--mut)', fontSize: '12.5px', fontWeight: 600, display: 'block', marginBottom: '8px' }}>
                        Key skills
                      </span>
                      <div className="sk sj-sk">
                        {currentSkills.length > 0 ? (
                          currentSkills.map((s, idx) => (
                            <span key={idx} className="pill sj-pill">
                              {s}
                            </span>
                          ))
                        ) : (
                          <em style={{ color: 'var(--mut)' }}>No skills added</em>
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                {/* 5. Documents & Media Card */}
                <section className="card sec sj-card sj-sec" id="documents">
                  <div className="sh sj-sh">
                    <div>
                      <h2>{cmsConfig?.step5?.title || 'Documents & Media'}</h2>
                      <p>{cmsConfig?.step5?.subtitle || 'Upload your resume, cover letter, and introductory video'}</p>
                    </div>
                  </div>
                  {(() => {
                    const vCfg = cmsConfig?.step5?.videoConfig || {};
                    const fIntro = getStepField('step5', 'introVideo', 'Introductory Video', 'Upload MP4/MOV or attach video link', false);
                    const videoSectionTitle = vCfg.sectionTitle || fIntro.label || 'Introductory Video';
                    const videoSectionSubtitle = vCfg.sectionSubtitle || fIntro.placeholder || 'Upload MP4/MOV (Max 3 mins, 200MB) or attach video link';
                    const uploadTabLabel = vCfg.uploadTabLabel || 'Upload File';
                    const linkTabLabel = vCfg.linkTabLabel || 'Paste Link';
                    const uploadDropzoneTitle = vCfg.uploadDropzoneTitle || 'Click or drag video to upload';
                    const uploadDropzoneSubtitle = vCfg.uploadDropzoneSubtitle || 'MP4, MOV, WebM up to 200MB (Max 3 mins)';
                    const linkInputPlaceholder = vCfg.linkInputPlaceholder || 'e.g. YouTube, Loom, Vimeo, Drive, or Mux stream link';
                    const linkAttachButtonText = vCfg.linkAttachButtonText || 'Attach';
                    const linkHelpText = vCfg.linkHelpText || 'Supported: YouTube, Loom, Vimeo, Google Drive, Mux Stream URLs, and MP4 links.';

                    return (
                      <div className="space-y-6">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          {/* Resume Upload */}
                          <div className="p-5 border border-gray-200 rounded-2xl bg-white shadow-xs space-y-3">
                            <label className="block text-sm font-bold text-gray-900">
                              {getStepField('step5', 'resume', 'Resume (PDF/DOCX)', 'Supported Formats: doc, docx, pdf, upto 300KB', true).label}
                              {getStepField('step5', 'resume', '', '', true).isRequired && <span className="text-red-500 ml-0.5">*</span>}
                            </label>

                            {!docs.resume && (
                              <>
                                <div>
                                  <input 
                                    ref={resumeFileRef}
                                    type="file" 
                                    disabled={isUploading} 
                                    accept=".pdf,.doc,.docx" 
                                    className="w-full text-xs text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100 cursor-pointer disabled:opacity-50 transition-all"
                                    onChange={e => handleFileUpload(e, 'resume')} 
                                  />
                                </div>
                                <p className="text-xs text-gray-500 font-medium">
                                  {getStepField('step5', 'resume', 'Upload Resume', 'Supported Formats: doc, docx, pdf, upto 300KB', true).placeholder || 'Supported Formats: doc, docx, pdf, upto 300KB'}
                                </p>
                              </>
                            )}

                            {docs.resume && (
                              <input 
                                ref={resumeFileRef}
                                type="file" 
                                disabled={isUploading} 
                                accept=".pdf,.doc,.docx" 
                                className="hidden"
                                onChange={e => handleFileUpload(e, 'resume')} 
                              />
                            )}

                            {isCompressingDoc && (
                              <div className="flex items-center gap-2.5 p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs font-semibold text-blue-800 animate-pulse">
                                <svg className="animate-spin w-4 h-4 text-blue-600 shrink-0" fill="none" viewBox="0 0 24 24">
                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                                </svg>
                                <span>⚡ Compressing & optimizing to fit under 300KB...</span>
                              </div>
                            )}

                            {isUploading && uploadingType === 'resume' && (
                              <div className="flex items-center gap-2.5 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-800 animate-pulse mt-2">
                                <span className="relative flex h-3 w-3">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-600"></span>
                                </span>
                                <span>Uploading {getStepField('step5', 'resume', 'Upload Resume', 'Supported Formats: doc, docx, pdf, upto 300KB', true).label || 'Resume'}...</span>
                              </div>
                            )}
                            {docError.resume && <p className="text-xs text-red-500 mt-2 font-medium">{docError.resume}</p>}
                            {docs.resume && (
                              <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 shadow-xs space-y-3">
                                {/* File info row */}
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="flex items-center gap-3 min-w-0 flex-1">
                                    <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-black text-xs shrink-0 border border-emerald-200 shadow-xs">
                                      {(docsMeta?.resume?.name || '').toLowerCase().endsWith('.pdf') ? 'PDF' : 'DOC'}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-sm font-bold text-gray-900 truncate" title={docsMeta?.resume?.name || getFileName(docs.resume)}>
                                        {docsMeta?.resume?.name || getFileName(docs.resume)}
                                      </p>
                                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-bold whitespace-nowrap">
                                          ✓ Attached &amp; Ready
                                        </span>
                                        {(() => {
                                          const meta = docsMeta?.resume;
                                          const badge = compressionBadge.resume;
                                          const isComp = meta?.wasCompressed || badge?.wasCompressed || (meta?.savedPercent && meta.savedPercent > 0) || (badge?.saved && badge.saved > 0);
                                          const sizeStr = meta?.compressedSize || badge?.compressed || meta?.size || badge?.size || (meta?.rawSize ? formatFileSize(meta.rawSize) : null);
                                          const savedStr = meta?.savedPercent || badge?.saved;

                                          return (
                                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-800 bg-emerald-100/90 px-1.5 py-0.5 rounded border border-emerald-300 whitespace-nowrap">
                                              ⚡ {sizeStr || '300 KB'} {isComp && savedStr ? `(${savedStr}% saved)` : ''}
                                            </span>
                                          );
                                        })()}
                                      </div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setDoc('resume', '')}
                                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                    title="Remove resume"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                </div>

                                {/* Action buttons */}
                                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-emerald-100/90">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPreview('resume')}
                                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 text-xs font-bold text-emerald-800 bg-white rounded-xl border border-emerald-300 hover:bg-emerald-50 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-emerald-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                    <span>View File</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => resumeFileRef.current?.click()}
                                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 text-xs font-bold text-gray-700 bg-white rounded-xl border border-gray-200 hover:bg-gray-50 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-gray-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                    </svg>
                                    <span>Replace</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setDoc('resume', '')}
                                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 text-xs font-bold text-red-600 bg-white rounded-xl border border-red-200 hover:bg-red-50 hover:border-red-300 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-red-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                    <span>Remove</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Cover Letter Upload */}
                          <div className="p-5 border border-gray-200 rounded-2xl bg-white shadow-xs space-y-3">
                            <label className="flex items-center text-sm font-bold text-gray-900">
                              <span>{getStepField('step5', 'coverLetter', 'Cover Letter', 'Supported Formats: doc, docx, pdf, upto 300KB').label}</span>
                              {getStepField('step5', 'coverLetter', '', '', false).isRequired && (
                                <span className="text-red-500 font-bold ml-0.5">*</span>
                              )}
                            </label>

                            {!docs.coverLetter && (
                              <>
                                <div>
                                  <input 
                                    ref={coverLetterFileRef}
                                    type="file" 
                                    disabled={isUploading} 
                                    accept=".pdf,.doc,.docx" 
                                    className="w-full text-xs text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100 cursor-pointer disabled:opacity-50 transition-all"
                                    onChange={e => handleFileUpload(e, 'coverLetter')} 
                                  />
                                </div>
                                <p className="text-xs text-gray-500 font-medium">
                                  {getStepField('step5', 'coverLetter', 'Upload Cover Letter', 'Supported Formats: doc, docx, pdf, upto 300KB').placeholder || 'Supported Formats: doc, docx, pdf, upto 300KB'}
                                </p>
                              </>
                            )}

                            {docs.coverLetter && (
                              <input 
                                ref={coverLetterFileRef}
                                type="file" 
                                disabled={isUploading} 
                                accept=".pdf,.doc,.docx" 
                                className="hidden"
                                onChange={e => handleFileUpload(e, 'coverLetter')} 
                              />
                            )}

                            {isUploading && uploadingType === 'coverLetter' && (
                              <div className="flex items-center gap-2.5 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-800 animate-pulse mt-2">
                                <span className="relative flex h-3 w-3">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-600"></span>
                                </span>
                                <span>Uploading {getStepField('step5', 'coverLetter', 'Upload Cover Letter', 'Supported Formats: doc, docx, pdf, upto 300KB').label || 'Cover Letter'}...</span>
                              </div>
                            )}
                            {docError.coverLetter && <p className="text-xs text-red-500 mt-2 font-medium">{docError.coverLetter}</p>}
                            {docs.coverLetter && (
                              <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 shadow-xs space-y-3">
                                {/* File info row */}
                                <div className="flex items-center justify-between gap-2.5">
                                  <div className="flex items-center gap-3 min-w-0 flex-1">
                                    <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-black text-xs shrink-0 border border-emerald-200 shadow-xs">
                                      {(docsMeta?.coverLetter?.name || '').toLowerCase().endsWith('.pdf') ? 'PDF' : 'DOC'}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-sm font-bold text-gray-900 truncate" title={docsMeta?.coverLetter?.name || getFileName(docs.coverLetter)}>
                                        {docsMeta?.coverLetter?.name || getFileName(docs.coverLetter)}
                                      </p>
                                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-bold whitespace-nowrap">
                                          ✓ Attached &amp; Ready
                                        </span>
                                        {(() => {
                                          const meta = docsMeta?.coverLetter;
                                          const badge = compressionBadge.coverLetter;
                                          const isComp = meta?.wasCompressed || badge?.wasCompressed || (meta?.savedPercent && meta.savedPercent > 0) || (badge?.saved && badge.saved > 0);
                                          const sizeStr = meta?.compressedSize || badge?.compressed || meta?.size || badge?.size || (meta?.rawSize ? formatFileSize(meta.rawSize) : null);
                                          const savedStr = meta?.savedPercent || badge?.saved;

                                          return (
                                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-800 bg-emerald-100/90 px-1.5 py-0.5 rounded border border-emerald-300 whitespace-nowrap">
                                              ⚡ {sizeStr || '< 300 KB'} {isComp && savedStr ? `(${savedStr}% saved)` : ''}
                                            </span>
                                          );
                                        })()}
                                      </div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setDoc('coverLetter', '')}
                                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                    title="Remove cover letter"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  </button>
                                </div>

                                {/* Action buttons */}
                                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-emerald-100/90">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPreview('coverLetter')}
                                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 text-xs font-bold text-emerald-800 bg-white rounded-xl border border-emerald-300 hover:bg-emerald-50 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-emerald-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                    <span>View File</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => coverLetterFileRef.current?.click()}
                                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 text-xs font-bold text-gray-700 bg-white rounded-xl border border-gray-200 hover:bg-gray-50 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-gray-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                    </svg>
                                    <span>Replace</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setDoc('coverLetter', '')}
                                    className="inline-flex items-center justify-center gap-1 px-1.5 py-2 text-xs font-bold text-red-600 bg-white rounded-xl border border-red-200 hover:bg-red-50 hover:border-red-300 transition-all shadow-xs cursor-pointer whitespace-nowrap"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-red-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                    <span>Remove</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Introductory Video Card in Profile */}
                          <div className="col-span-1 md:col-span-2 p-3.5 sm:p-6 border border-emerald-100 rounded-2xl bg-white shadow-xs space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
                              <div>
                                <label className="block text-base font-bold text-gray-900 flex items-center gap-2">
                                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block"></span>
                                  {videoSectionTitle}
                                  {fIntro.isRequired && (
                                    <span className="text-red-500 font-bold ml-0.5">*</span>
                                  )}
                                </label>
                                <p className="text-xs text-gray-500 mt-0.5">
                                  {videoSectionSubtitle}
                                </p>
                              </div>
                              {!docs.introVideo && (
                                <div className="flex bg-gray-100 p-1 rounded-xl text-xs font-semibold self-start sm:self-auto border border-gray-200 w-full sm:w-auto">
                                  <button
                                    type="button"
                                    onClick={() => setVideoProfileMode('upload')}
                                    className={`flex-1 sm:flex-initial text-center px-4 py-2 sm:py-1.5 rounded-lg transition-all cursor-pointer ${videoProfileMode === 'upload' ? 'bg-white text-gray-900 shadow-xs font-bold' : 'text-gray-600 hover:text-gray-900'}`}
                                  >
                                    {uploadTabLabel}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setVideoProfileMode('link')}
                                    className={`flex-1 sm:flex-initial text-center px-4 py-2 sm:py-1.5 rounded-lg transition-all cursor-pointer ${videoProfileMode === 'link' ? 'bg-white text-gray-900 shadow-xs font-bold' : 'text-gray-600 hover:text-gray-900'}`}
                                  >
                                    {linkTabLabel}
                                  </button>
                                </div>
                              )}
                            </div>

                            {videoProfileMode === 'upload' && !docs.introVideo && (
                              <div className="p-8 border-2 border-dashed border-gray-300 rounded-2xl bg-gray-50/50 text-center hover:border-emerald-500 hover:bg-emerald-50/20 transition-all relative">
                                <input
                                  type="file"
                                  disabled={isUploading}
                                  accept="video/mp4,video/webm,video/ogg,video/quicktime,.mp4,.mov,.webm,.mkv,.m4v"
                                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                  onChange={e => handleFileUpload(e, 'introVideo')}
                                />
                                <div className="mx-auto w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3 border border-emerald-100">
                                  {isUploading && uploadingType === 'introVideo' ? (
                                    <svg className="animate-spin w-6 h-6 text-emerald-600" fill="none" viewBox="0 0 24 24">
                                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                                    </svg>
                                  ) : (
                                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                    </svg>
                                  )}
                                </div>

                                {isUploading && uploadingType === 'introVideo' ? (
                                  <div className="max-w-xs mx-auto space-y-2 mt-1">
                                    <div className="flex items-center justify-between text-xs font-bold text-emerald-700">
                                      <span>Uploading video...</span>
                                      <span>{videoUploadProgress}%</span>
                                    </div>
                                    <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden border border-gray-200">
                                      <div 
                                        className="h-full bg-gradient-to-r from-emerald-500 to-green-600 rounded-full transition-all duration-300 ease-out" 
                                        style={{ width: `${Math.max(videoUploadProgress, 5)}%` }}
                                      />
                                    </div>
                                    <p className="text-[11px] text-gray-400">Processing video stream, please wait...</p>
                                  </div>
                                ) : (
                                  <>
                                    <span className="text-sm font-bold text-emerald-700 hover:underline">
                                      {uploadDropzoneTitle}
                                    </span>
                                    <p className="text-xs text-gray-500 mt-1">{uploadDropzoneSubtitle}</p>
                                  </>
                                )}
                              </div>
                            )}

                            {videoProfileMode === 'link' && !docs.introVideo && (
                              <div className="space-y-2">
                                <div className="flex gap-2">
                                  <input
                                    type="url"
                                    placeholder={linkInputPlaceholder}
                                    value={videoProfileLink}
                                    onChange={e => setVideoProfileLink(e.target.value)}
                                    className="flex-1 px-4 py-2.5 bg-white border border-gray-300 rounded-xl text-sm focus:outline-none focus:border-emerald-600"
                                  />
                                  <button
                                    type="button"
                                    onClick={handleAttachVideoLink}
                                    className="px-5 py-2.5 bg-emerald-700 text-white text-sm font-bold rounded-xl hover:bg-emerald-800 cursor-pointer transition-colors"
                                  >
                                    {linkAttachButtonText}
                                  </button>
                                </div>
                                <p className="text-[11px] text-gray-400">{linkHelpText}</p>
                              </div>
                            )}

                            {docError.introVideo && (
                              <div className="flex items-start gap-2.5 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs shadow-xs">
                                <svg className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                </svg>
                                <div className="flex-1">
                                  <span className="font-bold block text-red-800">Cannot upload video:</span>
                                  <p className="mt-0.5 leading-relaxed">{docError.introVideo}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setDocError(prev => ({ ...prev, introVideo: '' }))}
                                  className="text-red-400 hover:text-red-700 p-0.5 rounded transition-colors"
                                  title="Dismiss"
                                >
                                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                                </button>
                              </div>
                            )}

                            {docs.introVideo && (
                              <div className="space-y-4 pt-1">
                                <div className="flex items-center justify-between gap-2.5 pb-0.5">
                                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 shadow-xs shrink-0">
                                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                                      <span>Video Attached</span>
                                    </span>
                                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border shadow-xs shrink-0 ${
                                      (formData.videoVisibility || formData.documents?.videoVisibility || 'everyone') === 'everyone'
                                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                                        : 'bg-amber-50 text-amber-700 border-amber-200'
                                    }`}>
                                      {(formData.videoVisibility || formData.documents?.videoVisibility || 'everyone') === 'everyone' ? (
                                        <>
                                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                          <span>Visible to All Employers</span>
                                        </>
                                      ) : (
                                        <>
                                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                                          <span>Applied Job Only</span>
                                        </>
                                      )}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setDoc('introVideo', '')}
                                    className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100/90 px-2.5 py-1 rounded-lg border border-red-200 transition-colors cursor-pointer shrink-0"
                                    title="Remove attached video"
                                  >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                    <span>Remove</span>
                                  </button>
                                </div>

                                <div className="w-full rounded-2xl overflow-hidden shadow-xs border border-gray-100 bg-black">
                                  <VideoPlayer url={docs.introVideo} />
                                </div>

                                {/* Visibility / Sharing Options */}
                                <div className="pt-3 border-t border-gray-100 space-y-2">
                                  <label className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                                    <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                    </svg>
                                    Who can see this video?
                                  </label>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    {/* Option 1: Share to everyone */}
                                    <button
                                      type="button"
                                      onClick={() => handleVisibilityChange('everyone')}
                                      className={`w-full text-left p-3 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-2.5 ${
                                        (formData.videoVisibility || formData.documents?.videoVisibility || 'everyone') === 'everyone'
                                          ? 'border-emerald-500 bg-emerald-50/50 shadow-xs'
                                          : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/50'
                                      }`}
                                    >
                                      <div className={`w-4 h-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                                        (formData.videoVisibility || formData.documents?.videoVisibility || 'everyone') === 'everyone'
                                          ? 'border-emerald-600 bg-emerald-600'
                                          : 'border-gray-300 bg-white'
                                      }`}>
                                        {(formData.videoVisibility || formData.documents?.videoVisibility || 'everyone') === 'everyone' && (
                                          <div className="w-1.5 h-1.5 rounded-full bg-white"></div>
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-gray-900">Share to everyone</p>
                                        <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">
                                          All employers can view your introductory video in the all employee list.
                                        </p>
                                      </div>
                                    </button>

                                    {/* Option 2: Share to applied jobs */}
                                    <button
                                      type="button"
                                      onClick={() => handleVisibilityChange('applied')}
                                      className={`w-full text-left p-3 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-2.5 ${
                                        (formData.videoVisibility || formData.documents?.videoVisibility) === 'applied'
                                          ? 'border-emerald-500 bg-emerald-50/50 shadow-xs'
                                          : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/50'
                                      }`}
                                    >
                                      <div className={`w-4 h-4 rounded-full border flex items-center justify-center mt-0.5 shrink-0 ${
                                        (formData.videoVisibility || formData.documents?.videoVisibility) === 'applied'
                                          ? 'border-emerald-600 bg-emerald-600'
                                          : 'border-gray-300 bg-white'
                                      }`}>
                                        {(formData.videoVisibility || formData.documents?.videoVisibility) === 'applied' && (
                                          <div className="w-1.5 h-1.5 rounded-full bg-white"></div>
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-gray-900">Share to applied jobs</p>
                                        <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">
                                          Only employers of jobs you specifically apply to can watch your video.
                                        </p>
                                      </div>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </section>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Modals */}
      <FileCompressorModal
        isOpen={isCompressorModalOpen}
        onClose={() => setIsCompressorModalOpen(false)}
        targetField={compressorTargetField}
        onApplyCompressedFile={(compressedFile, type) => {
          handleFileUpload(null, type, compressedFile);
        }}
      />

      <DocumentPreviewModal
        isOpen={!!previewDocData}
        onClose={() => setPreviewDocData(null)}
        docUrl={previewDocData?.url}
        docName={previewDocData?.name}
        docMeta={previewDocData?.meta}
      />

      <BasicDetailsModal
        isOpen={isBasicModalOpen}
        onClose={() => setIsBasicModalOpen(false)}
        formData={formData}
        onSave={handleSaveBasicDetails}
        cmsConfig={cmsConfig}
      />

      <EducationModal
        isOpen={isEduModalOpen}
        onClose={() => setIsEduModalOpen(false)}
        initialData={editingEduIdx >= 0 ? formData.qualifications?.[editingEduIdx] : null}
        editIndex={editingEduIdx}
        onSave={handleSaveEducation}
        onDelete={handleDeleteEducation}
        cmsConfig={cmsConfig}
      />

      <ExperienceModal
        isOpen={isExpModalOpen}
        onClose={() => setIsExpModalOpen(false)}
        initialData={editingExpIdx >= 0 ? formData.experience?.[editingExpIdx] : null}
        editIndex={editingExpIdx}
        onSave={handleSaveExperience}
        onDelete={handleDeleteExperience}
        cmsConfig={cmsConfig}
      />

      <SkillsModal
        isOpen={isSkillsModalOpen}
        onClose={() => setIsSkillsModalOpen(false)}
        formData={formData}
        onSave={handleSaveSkills}
        cmsConfig={cmsConfig}
      />

      {/* Avatar Image Cropper Modal */}
      <ImageCropperModal
        isOpen={!!cropFile}
        onClose={() => setCropFile(null)}
        imageFile={cropFile}
        onSave={async (croppedUrl) => {
          try {
            setIsUploading(true);
            const res = await fetch(croppedUrl);
            const blob = await res.blob();
            const file = new File([blob], `avatar_${Date.now()}.jpg`, { type: 'image/jpeg' });
            const downloadURL = await uploadFileToStorage(file, 'avatars');
            setFormData(prev => ({ ...prev, avatar: downloadURL }));
            showToast('Profile photo updated');
          } catch (error) {
            console.error("Avatar upload error:", error);
            alert("Failed to upload profile picture. Please try again.");
          } finally {
            setIsUploading(false);
            setCropFile(null);
          }
        }}
        onChangePhoto={() => {
          setCropFile(null);
          setIsAvatarModalOpen(true);
        }}
      />

      {/* Avatar Simple Selection Modal */}
      {isAvatarModalOpen && (
        <div className="sj-modal-backdrop" onClick={() => setIsAvatarModalOpen(false)}>
          <div className="sj-modal" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="sj-mh">
              <h3>Profile Photo</h3>
              <button
                type="button"
                className="sj-ib"
                onClick={() => setIsAvatarModalOpen(false)}
                aria-label="Close"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 flex flex-col items-center text-center">
              <div className="w-28 h-28 rounded-full border-4 border-white shadow-md overflow-hidden bg-gray-100 flex items-center justify-center mb-4">
                {formData.avatar ? (
                  <img src={formData.avatar} alt="Profile" className="w-full h-full object-cover rounded-full" />
                ) : (
                  <span className="text-4xl font-bold text-gray-400">
                    {(formData.firstName?.[0] || 'U').toUpperCase()}
                  </span>
                )}
              </div>
              <p className="text-sm text-gray-500 mb-6">
                Profiles with photos have 40% higher recruiter engagement
              </p>
              <div className="w-full space-y-2">
                <label className="sj-btn sj-btn-p sj-btn-w cursor-pointer">
                  <IconUpload className="w-4 h-4" />
                  <span>{formData.avatar ? 'Replace Photo' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files[0]) {
                        setCropFile(e.target.files[0]);
                        setIsAvatarModalOpen(false);
                      }
                    }}
                  />
                </label>
                {formData.avatar && (
                  <button
                    type="button"
                    className="sj-btn sj-btn-d sj-btn-w"
                    onClick={() => {
                      setFormData(prev => ({ ...prev, avatar: '' }));
                      setIsAvatarModalOpen(false);
                      showToast('Photo removed');
                    }}
                  >
                    <IconTrash className="w-4 h-4 text-red-500" />
                    <span>Remove current photo</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Missing Details Modal */}
      {isMissingDetailsModalOpen && (
        <div className="sj-modal-backdrop" onClick={() => setIsMissingDetailsModalOpen(false)}>
          <div className="sj-modal" onClick={(e) => e.stopPropagation()}>
            <div className="sj-mh">
              <div>
                <h3>Complete Your Profile</h3>
                <p>Fill in the details below to reach 100%</p>
              </div>
              <button
                type="button"
                className="sj-ib"
                onClick={() => setIsMissingDetailsModalOpen(false)}
                aria-label="Close"
              >
                <IconClose className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3 max-h-[60vh] overflow-y-auto">
              {modalMissingItems.map((item, idx) => {
                const completed = !missing.some(m => m.label === item.label);
                return (
                  <div
                    key={idx}
                    className={`p-4 border rounded-xl flex items-center justify-between transition-all ${
                      completed ? 'bg-emerald-50 border-emerald-200' : 'bg-gray-50 border-gray-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs ${
                        completed ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-700'
                      }`}>
                        {completed ? '✓' : idx + 1}
                      </span>
                      <span className="font-semibold text-gray-800 text-sm">
                        {item.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-emerald-700 bg-emerald-100 font-bold px-2 py-0.5 rounded text-xs">
                        +{item.points}%
                      </span>
                      <button
                        type="button"
                        className="sj-btn sj-btn-sm sj-btn-o text-xs"
                        onClick={() => {
                          setIsMissingDetailsModalOpen(false);
                          if (item.target === 'basic') setIsBasicModalOpen(true);
                          else if (item.target === 'education') handleOpenEducationModal(-1);
                          else if (item.target === 'experience') handleOpenExperienceModal(-1);
                          else if (item.target === 'professional') setIsSkillsModalOpen(true);
                          else if (item.target === 'documents') {
                            document.getElementById('documents')?.scrollIntoView({ behavior: 'smooth' });
                          }
                        }}
                      >
                        Add &rarr;
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="sj-mf">
              <button
                type="button"
                className="sj-btn sj-btn-p"
                onClick={() => setIsMissingDetailsModalOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      <div className={`sj-toast ${toastMessage ? 'sj-show' : ''}`} role="status">
        {toastMessage}
      </div>

      <SjFooter />
    </div>
  );
};

export default EmployeeProfile;
