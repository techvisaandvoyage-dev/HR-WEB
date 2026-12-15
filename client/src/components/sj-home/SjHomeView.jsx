import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import './guestAndFooter.css';
import './jobFeed.css';

// Primitives & Headers
import SjGuestHeader from './SjGuestHeader';
import SjLoggedInHeader from './SjLoggedInHeader';

// Guest Components
import SjGuestHero from './SjGuestHero';
import SjGuestGrid from './SjGuestGrid';
import SjFooter from './SjFooter';

// Feed, Search, Drawer, Toast
import SjJobFilterBar from './SjJobFilterBar';
import SjJobList from './SjJobList';
import SjSearchModal from './SjSearchModal';
import SjJobDetailsDrawer from './SjJobDetailsDrawer';
import SjToast from './SjToast';

// Existing Job Application Modal for full screening workflow
import JobApplicationModal from '../employee/JobApplicationModal';

// Storage & theme utilities
import { getEmployeeStoredValue, setEmployeeStoredValue } from '../../utils/employeeStorage';
import { injectThemeTokens } from '../../utils/themeInjector';
import { isExperienceMatch } from '../../utils/experienceMatcher';
import { isLocationMatch } from '../../data/preferredLocations';

/**
 * Helper to parse candidate profile from localStorage.
 */
function getCandidateProfile() {
  try {
    let profile = null;
    const raw = localStorage.getItem('userProfile');
    if (raw) {
      try {
        profile = JSON.parse(raw);
      } catch (_) {}
    }

    if (!profile) {
      const empRaw = localStorage.getItem('employeeUser');
      if (empRaw) {
        try {
          const empParsed = JSON.parse(empRaw);
          profile = empParsed?.profile || empParsed;
          if (profile && empParsed?.name && !profile.name) profile.name = empParsed.name;
          if (profile && empParsed?.email && !profile.email) profile.email = empParsed.email;
          if (profile && empParsed?.avatar && !profile.avatar) profile.avatar = empParsed.avatar;
        } catch (_) {}
      }
    }

    if (!profile) return null;

    const designation = (
      profile.designation ||
      profile.currentDesignation ||
      profile.professionalDetails?.currentDesignation ||
      profile.professionalDetails?.designation ||
      profile.role ||
      profile.jobTitle ||
      ''
    ).trim();
    const skills = Array.isArray(profile.skills)
      ? profile.skills.map((s) => (typeof s === 'string' ? s : s.name || '')).filter(Boolean)
      : [];
    const location = (
      profile.preferredLocation ||
      profile.location ||
      profile.city ||
      ''
    ).trim();
    const email = profile.email || localStorage.getItem('employeeEmail') || '';
    const fullName =
      [profile.firstName, profile.lastName].filter(Boolean).join(' ') ||
      profile.name ||
      profile.fullName ||
      (email ? email.split('@')[0] : '') ||
      'Candidate';

    const avatar = profile.avatar || profile.photoURL || '';

    return {
      fullName,
      email,
      avatar,
      designation: designation || 'Accountant',
      skills,
      location,
      exists: Boolean(designation || email),
    };
  } catch (e) {
    return null;
  }
}

/**
 * Main Home Orchestrator for SahiJob modern UI.
 * Handles both Guest landing and Logged-in candidate job feed,
 * search modal, filter bar, drawer navigation, and support panel.
 */
export default function SjHomeView({
  isLoggedIn = false,
  userRole = '',
  jobs = [],
  applyToJob,
  homepageConfig: propHomepageConfig,
  onOpenEmployeeLogin,
  onOpenEmployerLogin,
  onOpenConsultantLogin,
  onSignOut,
}) {
  const navigate = useNavigate();
  const location = useLocation();

  // ---------------- State: Dynamic Homepage CMS ----------------
  const [homepageConfig, setHomepageConfig] = useState(() => {
    if (propHomepageConfig) return propHomepageConfig;
    try {
      const raw = localStorage.getItem('sahijob_homepage_cache');
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  });

  useEffect(() => {
    if (propHomepageConfig) {
      setHomepageConfig(propHomepageConfig);
    } else {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
      fetch(`${apiUrl}/api/homepage`)
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          if (json?.success && json?.data) {
            setHomepageConfig(json.data);
            try {
              localStorage.setItem('sahijob_homepage_cache', JSON.stringify(json.data));
            } catch (_) {}
          }
        })
        .catch(() => {});
    }
  }, [propHomepageConfig]);

  useEffect(() => {
    if (homepageConfig?.themeTokens) {
      injectThemeTokens(homepageConfig.themeTokens);
    }
  }, [homepageConfig?.themeTokens]);

  const initialJobCount = homepageConfig?.jobCards?.initialCount || 6;
  const showMoreJobCount = homepageConfig?.jobCards?.showMoreCount || 6;
  const [visibleJobsCount, setVisibleJobsCount] = useState(initialJobCount);

  useEffect(() => {
    if (homepageConfig?.jobCards?.initialCount) {
      setVisibleJobsCount(homepageConfig.jobCards.initialCount);
    }
  }, [homepageConfig?.jobCards?.initialCount]);

  // ---------------- State: Profile & Authentication ----------------
  const [candidateProfile, setCandidateProfile] = useState(() => getCandidateProfile());
  const [savedJobs, setSavedJobs] = useState(() => getEmployeeStoredValue('savedJobs', []));
  const [appliedJobs, setAppliedJobs] = useState(() => getEmployeeStoredValue('appliedJobs', []));

  // ---------------- State: Search & Filters ----------------
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLocation, setSearchLocation] = useState('');
  const [searchExperience, setSearchExperience] = useState('All');
  const [searchPostingDate, setSearchPostingDate] = useState('Any time');
  const [activeFilters, setActiveFilters] = useState([]);

  // ---------------- State: Modals, Drawer & UI ----------------
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [selectedDrawerJob, setSelectedDrawerJob] = useState(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [isApplicationModalOpen, setIsApplicationModalOpen] = useState(false);
  const [applicationTargetJob, setApplicationTargetJob] = useState(null);

  // ---------------- State: Toast ----------------
  const [toast, setToast] = useState({ show: false, message: '', isError: false });

  const showToast = useCallback((message, isError = false) => {
    setToast({ show: true, message, isError });
  }, []);

  const hideToast = useCallback(() => {
    setToast((prev) => ({ ...prev, show: false }));
  }, []);

  // Update candidate profile when logged in state changes
  useEffect(() => {
    if (isLoggedIn) {
      setCandidateProfile(getCandidateProfile());
    }
  }, [isLoggedIn]);

  // Fetch applied jobs from API if logged in
  const fetchAppliedJobs = useCallback(async () => {
    if (!isLoggedIn || userRole !== 'employee') return;
    try {
      const token = localStorage.getItem('employeeToken') || localStorage.getItem('token');
      if (!token) return;
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/employee/jobs/my-applications`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        const list = data.data.map((app) => {
          const jId = app.jobId?._id || app.jobId?.id || app.jobId;
          return String(jId);
        });
        setAppliedJobs(list);
        setEmployeeStoredValue('appliedJobs', list);
      }
    } catch (err) {
      console.warn('Could not fetch candidate applied jobs:', err);
    }
  }, [isLoggedIn, userRole]);

  useEffect(() => {
    fetchAppliedJobs();
  }, [fetchAppliedJobs]);

  // Check if job is applied
  const isJobApplied = useCallback(
    (jobTarget) => {
      if (!jobTarget) return false;
      const targetId = typeof jobTarget === 'object'
        ? String(jobTarget._id || jobTarget.id || '')
        : String(jobTarget);
      if (!targetId) return false;
      return appliedJobs.some((a) => {
        const aid = typeof a === 'object' ? String(a.id || a._id || '') : String(a);
        return aid === targetId;
      });
    },
    [appliedJobs]
  );

  // Check if job is saved
  const isJobSaved = useCallback(
    (jobTarget) => {
      if (!jobTarget) return false;
      const targetId = typeof jobTarget === 'object'
        ? String(jobTarget._id || jobTarget.id || '')
        : String(jobTarget);
      return savedJobs.map(String).includes(targetId);
    },
    [savedJobs]
  );

  // Toggle Bookmark
  const handleToggleSave = useCallback(
    (jobTarget) => {
      if (!isLoggedIn) {
        if (onOpenEmployeeLogin) onOpenEmployeeLogin();
        return;
      }
      const targetId = typeof jobTarget === 'object'
        ? String(jobTarget._id || jobTarget.id || '')
        : String(jobTarget);
      if (!targetId) return;

      setSavedJobs((prev) => {
        const prevStrings = prev.map(String);
        const isSaved = prevStrings.includes(targetId);
        const next = isSaved
          ? prevStrings.filter((id) => id !== targetId)
          : [...prevStrings, targetId];
        setEmployeeStoredValue('savedJobs', next);
        showToast(isSaved ? 'Job removed from saved' : 'Job saved to bookmarks');
        return next;
      });
    },
    [isLoggedIn, onOpenEmployeeLogin, showToast]
  );

  // Candidate Role (defaults to Accountant if unassigned to match current feed jobs)
  const candidateRole =
    (candidateProfile?.designation ||
      candidateProfile?.role ||
      candidateProfile?.function ||
      candidateProfile?.industry ||
      '').trim() || 'Accountant';
  const matchedFilterLabel = `Matched for ${candidateRole}`;

  // Filter Bar Options
  const filterOptions = useMemo(
    () => ['Remote', matchedFilterLabel, 'Not applied yet'],
    [matchedFilterLabel]
  );

  const handleToggleFilter = (filter) => {
    setActiveFilters((prev) =>
      prev.includes(filter) ? prev.filter((f) => f !== filter) : [...prev, filter]
    );
  };

  // ---------------- Job Matching & Filtering ----------------
  const checkJobRoleMatch = useCallback(
    (job) => {
      if (!candidateRole) return false;
      const title = (job.title || job.t || '').toLowerCase();
      const role = candidateRole.toLowerCase().trim();
      const cat = (job.jobCategory || job.details?.jobCategory || '').toLowerCase();
      const dept = (job.department || job.details?.department || '').toLowerCase();

      // 1. Direct substring match
      if (title.includes(role) || role.includes(title) || cat.includes(role) || dept.includes(role)) {
        return true;
      }

      // 2. Token-based word match (e.g. "Accounts" in "Corporate Accounts & Finance Executive")
      const roleTokens = role.split(/\s+/).filter((t) => t.length > 2);
      if (roleTokens.some((t) => title.includes(t) || cat.includes(t) || dept.includes(t))) {
        return true;
      }

      // 3. Industry / Synonym groups
      const synonymGroups = [
        ['accountant', 'account', 'accounts', 'accounting', 'finance', 'financial analyst', 'tax', 'auditor', 'cfo'],
        ['hr', 'human resources', 'recruiter', 'recruitment', 'talent acquisition', 'consultant'],
        ['developer', 'engineer', 'software', 'programmer', 'full stack', 'frontend', 'backend', 'tech'],
        ['marketing', 'digital marketing', 'seo', 'social media', 'growth'],
        ['sales', 'business development', 'bde', 'account manager'],
      ];

      for (const group of synonymGroups) {
        const hasRole = group.some((term) => role.includes(term) || term.includes(role));
        const hasJob = group.some((term) => title.includes(term) || cat.includes(term) || dept.includes(term));
        if (hasRole && hasJob) return true;
      }

      return false;
    },
    [candidateRole]
  );

  // Filtered Jobs
  const filteredJobs = useMemo(() => {
    return jobs.filter((job) => {
      // 1. Text Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const t = (job.title || job.t || '').toLowerCase();
        const c = (job.company || job.companyName || job.c || '').toLowerCase();
        const s = Array.isArray(job.skills) ? job.skills.join(' ').toLowerCase() : '';
        if (!t.includes(q) && !c.includes(q) && !s.includes(q)) return false;
      }

      // 2. Location Query (supports single string, array, or comma-separated locations)
      const locList = Array.isArray(searchLocation)
        ? searchLocation.filter(Boolean)
        : (typeof searchLocation === 'string' && searchLocation.trim()
            ? searchLocation.split(',').map((s) => s.trim()).filter(Boolean)
            : []);

      if (locList.length > 0 && !locList.includes('All')) {
        try {
          const matchesAnyLoc = locList.some((singleLoc) =>
            isLocationMatch(
              job.location || job.employerId?.location,
              singleLoc,
              job.details?.workLocation,
              job.workplaceMode || job.details?.workplaceMode,
              job
            )
          );
          if (!matchesAnyLoc) return false;
        } catch (err) {
          console.warn('Location filter check error:', err);
        }
      }

      // 3. Experience Filter (supports single or multiple selected experience ranges)
      if (searchExperience && searchExperience !== 'All') {
        try {
          const jobExp = job.details?.experience || job.experience || '';
          if (!isExperienceMatch(jobExp, searchExperience)) {
            return false;
          }
        } catch (err) {
          console.warn('Experience filter check error:', err);
        }
      }

      // 3b. Posting Date Filter (supports single or multiple selected dates)
      const dateList = Array.isArray(searchPostingDate)
        ? searchPostingDate.filter(Boolean)
        : (typeof searchPostingDate === 'string' && searchPostingDate.trim() && searchPostingDate !== 'Any time'
            ? searchPostingDate.split(',').map((s) => s.trim()).filter(Boolean)
            : []);

      if (dateList.length > 0 && !dateList.includes('Any time')) {
        try {
          const rawDate = job.createdAt || job.date || job.postedDate || job.updatedAt || 0;
          const postedAt = new Date(rawDate).getTime();
          if (postedAt && !isNaN(postedAt)) {
            const getDays = (opt) => {
              const str = String(opt).toLowerCase();
              if (str.includes('24') || str.includes('1 day')) return 1;
              if (str.includes('3')) return 3;
              if (str.includes('week') || str.includes('7')) return 7;
              if (str.includes('month') || str.includes('30')) return 30;
              return 365;
            };

            const maxAllowedDays = Math.max(...dateList.map(getDays));
            if (Date.now() - postedAt > maxAllowedDays * 24 * 60 * 60 * 1000) return false;
          }
        } catch (err) {
          console.warn('Date filter check error:', err);
        }
      }

      // 4. Remote Filter
      if (activeFilters.includes('Remote')) {
        const loc = (job.location || job.details?.workLocation || '').toLowerCase();
        const isRemote = job.isRemote || job.details?.isRemote || loc.includes('remote');
        if (!isRemote) return false;
      }

      // 5. Matched for Role Filter
      if (activeFilters.includes(matchedFilterLabel)) {
        if (!checkJobRoleMatch(job)) return false;
      }

      // 6. Not Applied Yet Filter
      if (activeFilters.includes('Not applied yet')) {
        if (isJobApplied(job)) return false;
      }

      // 7. Salary Shown Filter
      if (activeFilters.includes('Salary shown')) {
        const hasSalary =
          Boolean(job.salary) ||
          Boolean(job.pay) ||
          Boolean(job.minSalary) ||
          Boolean(job.salaryMin);
        if (!hasSalary) return false;
      }

      return true;
    });
  }, [
    jobs,
    searchQuery,
    searchLocation,
    searchExperience,
    searchPostingDate,
    activeFilters,
    matchedFilterLabel,
    checkJobRoleMatch,
    isJobApplied,
  ]);

  // Partition into Matched and Other jobs for feed
  const { matchedFeedJobs, otherFeedJobs } = useMemo(() => {
    const matched = [];
    const other = [];
    filteredJobs.forEach((job) => {
      if (checkJobRoleMatch(job)) {
        matched.push(job);
      } else {
        other.push(job);
      }
    });
    return { matchedFeedJobs: matched, otherFeedJobs: other };
  }, [filteredJobs, checkJobRoleMatch]);

  // ---------------- Drawer & Keyboard Cycling ----------------
  const currentJobIndex = useMemo(() => {
    if (!selectedDrawerJob) return -1;
    const currentId = String(selectedDrawerJob._id || selectedDrawerJob.id || '');
    return filteredJobs.findIndex((j) => String(j._id || j.id || '') === currentId);
  }, [selectedDrawerJob, filteredJobs]);

  const hasPreviousJob = currentJobIndex > 0;
  const hasNextJob = currentJobIndex >= 0 && currentJobIndex < filteredJobs.length - 1;

  const updateJobQueryParam = useCallback((jobId, replace = false) => {
    const params = new URLSearchParams(location.search);
    if (jobId) {
      params.set('job', String(jobId));
    } else {
      params.delete('job');
    }
    const nextSearch = params.toString();
    navigate(
      { pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : '' },
      { replace }
    );
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const jobIdFromUrl = params.get('job');
    if (!jobIdFromUrl) {
      if (isDrawerOpen) setIsDrawerOpen(false);
      return;
    }
    if (!isLoggedIn || !Array.isArray(jobs) || jobs.length === 0) return;

    const matchedJob = jobs.find(
      (j) => String(j._id || j.id || '') === String(jobIdFromUrl)
    );
    if (matchedJob) {
      setSelectedDrawerJob(matchedJob);
      setIsDrawerOpen(true);
    }
  }, [location.search, jobs, isLoggedIn]);

  const handlePreviousJob = () => {
    if (hasPreviousJob) {
      const prevJob = filteredJobs[currentJobIndex - 1];
      setSelectedDrawerJob(prevJob);
      updateJobQueryParam(prevJob._id || prevJob.id, true);
    }
  };

  const handleNextJob = () => {
    if (hasNextJob) {
      const nextJob = filteredJobs[currentJobIndex + 1];
      setSelectedDrawerJob(nextJob);
      updateJobQueryParam(nextJob._id || nextJob.id, true);
    }
  };

  const handleOpenDrawer = (job) => {
    if (!isLoggedIn) {
      if (onOpenEmployeeLogin) onOpenEmployeeLogin();
      return;
    }
    setSelectedDrawerJob(job);
    setIsDrawerOpen(true);
    updateJobQueryParam(job._id || job.id, false);
  };

  const handleCloseDrawer = () => {
    setIsDrawerOpen(false);
    updateJobQueryParam(null, false);
  };

  // ---------------- Global Keyboard Listeners ----------------
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Don't trigger if user is actively typing in an input/textarea
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      const isInput =
        activeTag === 'input' ||
        activeTag === 'textarea' ||
        document.activeElement?.isContentEditable;

      // '/' opens search modal (when not inside inputs)
      if (e.key === '/' && !isInput && !isSearchModalOpen && !isDrawerOpen) {
        e.preventDefault();
        setIsSearchModalOpen(true);
        return;
      }

      // Escape closes open modals or drawer
      if (e.key === 'Escape') {
        if (isSearchModalOpen) {
          setIsSearchModalOpen(false);
          return;
        }
        if (isDrawerOpen) {
          handleCloseDrawer();
          return;
        }
      }

      // ArrowUp / ArrowDown cycles drawer jobs when drawer is open
      if (isDrawerOpen && !isInput) {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          handlePreviousJob();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          handleNextJob();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSearchModalOpen, isDrawerOpen, hasPreviousJob, hasNextJob, currentJobIndex, filteredJobs]);

  // ---------------- Apply Flow ----------------
  const handleApplyToJob = (job) => {
    if (!isLoggedIn) {
      if (onOpenEmployeeLogin) onOpenEmployeeLogin();
      return;
    }

    const jId = job?._id || job?.id;
    if (!jId) return;

    if (isJobApplied(job)) {
      showToast('You have already applied for this job');
      return;
    }

    // Always open full application modal flow so candidate can review experience, resume & submit
    setApplicationTargetJob(job);
    setIsApplicationModalOpen(true);
  };

  // ---------------- Search Modal Submissions ----------------
  const handleModalSearch = ({ q, exp, loc }) => {
    setSearchQuery(q || '');
    setSearchExperience(exp || '');
    setSearchLocation(loc || '');
    setIsSearchModalOpen(false);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setSearchExperience('All');
    setSearchLocation('');
    setSearchPostingDate('Any time');
    setActiveFilters([]);
    setIsSearchModalOpen(false);
  };

  // ---------------- Header Search Label ----------------
  const headerSearchLabel = useMemo(() => {
    const parts = [];
    if (searchQuery) parts.push(`"${searchQuery}"`);
    if (searchLocation) parts.push(`in ${searchLocation}`);
    if (parts.length > 0) return parts.join(' ');
    return 'Search jobs here';
  }, [searchQuery, searchLocation]);

  // Determine view mode:
  // Candidate feed is rendered when on the /employee route and authenticated as employee.
  // The root homepage ('/') always renders the public guest landing view.
  const isEmployeeRoute = location.pathname.startsWith('/employee');
  const showLoggedInFeed = isEmployeeRoute && isLoggedIn && userRole === 'employee';

  return (
    <div className="sj-theme min-h-screen flex flex-col bg-white text-[var(--sj-ink)] font-sjsans selection:bg-[var(--sj-accS)] selection:text-[var(--sj-ink)]">
      {/* 1. Header */}
      {showLoggedInFeed ? (
        <SjLoggedInHeader
          logoConfig={homepageConfig?.logo}
          searchLabel={headerSearchLabel}
          searchTerm={searchQuery}
          onSearchTermChange={setSearchQuery}
          searchLocation={searchLocation}
          onSearchLocationChange={setSearchLocation}
          experience={searchExperience || 'All'}
          onExperienceChange={setSearchExperience}
          postingDate={searchPostingDate || 'Any time'}
          onPostingDateChange={setSearchPostingDate}
          jobs={jobs}
          hideSearchOnMobile={isDrawerOpen}
          onOpenSearch={() => setIsSearchModalOpen(true)}
          onSubmitSearch={(q) => setSearchQuery(q)}
          onSelectSuggestion={(job) => setSearchQuery(job.title || job.t)}
          userProfile={candidateProfile}
          savedCount={savedJobs.length}
          onNavigateSaved={() => navigate('/my-jobs?tab=saved')}
          onNavigateApplied={() => navigate('/my-jobs?tab=applied')}
          onNavigateMessages={() => navigate('/employee/messages')}
          onNavigateProfile={() => navigate('/employee/profile')}
          onNavigateSecurity={() => navigate('/employee/profile?tab=security')}
          onSignOut={onSignOut}
          onLogoClick={() => {
            handleClearSearch();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      ) : (
        <SjGuestHeader
          logoConfig={homepageConfig?.logo}
          onOpenEmployeeLogin={onOpenEmployeeLogin}
          onOpenEmployerLogin={onOpenEmployerLogin}
          onOpenConsultantLogin={onOpenConsultantLogin}
          onLogoClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        />
      )}

      {/* 2. Main Content */}
      <main id="sj-main-content" className="flex-1">
        {showLoggedInFeed ? (
          <div className="max-w-[1100px] mx-auto px-4 sm:px-6 py-4 sm:py-8 pb-24 sm:pb-8">
            {/* Job List Feed */}
            <SjJobList
              jobs={filteredJobs}
              matchedJobs={matchedFeedJobs}
              otherJobs={otherFeedJobs}
              userRole={candidateRole}
              appliedJobIds={new Set(appliedJobs.map(String))}
              savedJobIds={new Set(savedJobs.map(String))}
              onSelectJob={handleOpenDrawer}
              onToggleSave={handleToggleSave}
            />
          </div>
        ) : (
          <>
            {/* Guest Hero with Search */}
            <SjGuestHero
              heroConfig={homepageConfig?.hero}
              searchBarConfig={homepageConfig?.searchBar}
              query={searchQuery}
              location={searchLocation}
              jobs={jobs}
              onQueryChange={setSearchQuery}
              onLocationChange={setSearchLocation}
              onSearch={() => {
                const el = document.getElementById('sj-opportunities');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
            />

            {/* Guest Grid */}
            <SjGuestGrid
              jobs={filteredJobs.slice(0, visibleJobsCount)}
              totalJobsCount={filteredJobs.length}
              jobCardsConfig={homepageConfig?.jobCards}
              hasMore={filteredJobs.length > visibleJobsCount}
              onShowMore={() => setVisibleJobsCount((prev) => prev + showMoreJobCount)}
              onJobClick={() => {
                if (onOpenEmployeeLogin) onOpenEmployeeLogin();
              }}
              onApplyClick={() => {
                if (onOpenEmployeeLogin) onOpenEmployeeLogin();
              }}
              onBookmarkClick={() => {
                if (onOpenEmployeeLogin) onOpenEmployeeLogin();
              }}
            />
          </>
        )}
      </main>

      {/* 3. Footer */}
      <SjFooter customConfig={homepageConfig?.logo ? { logoText: homepageConfig.logo.text } : undefined} />

      {/* 4. Search Modal */}
      <SjSearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
        initialValues={{
          q: searchQuery,
          exp: searchExperience,
          loc: searchLocation,
        }}
        onSearch={handleModalSearch}
        onClear={handleClearSearch}
      />

      {/* 5. Job Details Drawer (when candidate views a job) */}
      <SjJobDetailsDrawer
        job={selectedDrawerJob}
        isOpen={isDrawerOpen}
        onClose={handleCloseDrawer}
        onPrevious={handlePreviousJob}
        onNext={handleNextJob}
        hasPrevious={hasPreviousJob}
        hasNext={hasNextJob}
        isApplied={selectedDrawerJob ? isJobApplied(selectedDrawerJob) : false}
        isSaved={selectedDrawerJob ? isJobSaved(selectedDrawerJob) : false}
        onApply={() => selectedDrawerJob && handleApplyToJob(selectedDrawerJob)}
        onToggleSave={() => selectedDrawerJob && handleToggleSave(selectedDrawerJob)}
      />

      {/* 6. Job Application Screening Modal */}
      {isApplicationModalOpen && applicationTargetJob && (
        <JobApplicationModal
          isOpen={isApplicationModalOpen}
          job={applicationTargetJob}
          applyToJob={applyToJob}
          onClose={() => {
            setIsApplicationModalOpen(false);
            setApplicationTargetJob(null);
            fetchAppliedJobs();
          }}
        />
      )}

      {/* 7. Centered Pill Toast */}
      <SjToast
        message={toast.message}
        isVisible={toast.show}
        isError={toast.isError}
        onDismiss={hideToast}
        duration={2600}
      />
    </div>
  );
}

