import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import DOMPurify from 'dompurify';
import JobShareModal from '../../common/JobShareModal';
import CustomDropdown from '../../common/CustomDropdown';

const sanitizeHtml = (html) => {
  if (!html) return '';
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'h2', 'h3', 'a'],
    ALLOWED_ATTR: ['href', 'target', 'rel']
  });
};

const ManageJobs = ({ portalConfig, employerProfile, jobs = [], candidates = [], toggleJobStatus, hideHeader = false, updateJob }) => {
  const [selectedJob, setSelectedJob] = useState(null);
  const [jobToShare, setJobToShare] = useState(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const closeButtonRef = useRef(null);
  const lastActiveElementRef = useRef(null);

  useEffect(() => {
    if (selectedJob) {
      lastActiveElementRef.current = document.activeElement;
      const timer = setTimeout(() => {
        closeButtonRef.current?.focus();
      }, 50);

      const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
          setSelectedJob(null);
        }
      };

      window.addEventListener('keydown', handleKeyDown);
      return () => {
        clearTimeout(timer);
        window.removeEventListener('keydown', handleKeyDown);
        if (lastActiveElementRef.current && typeof lastActiveElementRef.current.focus === 'function') {
          lastActiveElementRef.current.focus();
        }
      };
    }
  }, [selectedJob]);

  // Filter jobs by search term and status
  const filteredJobs = jobs.filter(job => {
    const matchesSearch = !searchTerm || 
      (job.title && job.title.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (job.details?.jobTitle && job.details.jobTitle.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (job.location && job.location.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchesStatus = statusFilter === 'All Status' || 
      (statusFilter === 'Active' && job.status !== 'Closed') ||
      (statusFilter === 'Closed' && job.status === 'Closed');

    return matchesSearch && matchesStatus;
  });

  const isPendingVerification = (() => {
    if (employerProfile?.verification?.status === 'pending') return true;
    if (jobs[0]?.employerVerificationStatus === 'pending') return true;
    try {
      const empInfo = JSON.parse(localStorage.getItem('employerInfo') || '{}');
      if (empInfo?.verification?.status === 'pending') return true;
    } catch (_) {}
    return false;
  })();

  const verificationStatus = (() => {
    if (employerProfile?.verification?.status) return employerProfile.verification.status;
    if (jobs[0]?.employerVerificationStatus) return jobs[0].employerVerificationStatus;
    try {
      const empInfo = JSON.parse(localStorage.getItem('employerInfo') || '{}');
      if (empInfo?.verification?.status) return empInfo.verification.status;
    } catch (_) {}
    return 'unverified';
  })();

  return (
    <div className={`animate-in fade-in duration-150 ${hideHeader ? '' : 'space-y-6 pb-10'}`}>
      
      {/* Unverified / Pending Employer Warning Banner */}
      {jobs.length > 0 && jobs[0]?.isEmployerVerified === false && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center justify-between gap-3 flex-wrap mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <svg className="w-5 h-5 text-amber-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <span className="text-sm font-semibold">
              {isPendingVerification ? (
                <>Your account verification is currently under review. Your posted jobs will become visible to candidates once approved.</>
              ) : verificationStatus === 'rejected' ? (
                <>Your verification submission needs correction. Please review feedback and re-upload documents.</>
              ) : (
                <>Your account is not verified. Your posted jobs are currently hidden from candidates until verification is approved.</>
              )}
            </span>
          </div>
          <Link
            to="/employer/verification"
            className="px-3.5 py-1.5 rounded-lg bg-[#b54708] hover:bg-[#93370d] text-white text-xs font-bold transition-colors shrink-0"
          >
            {isPendingVerification ? 'Check Status →' : 'Verify Now →'}
          </Link>
        </div>
      )}

      {!hideHeader && (
        <div className="mb-6">
          <h1 className="text-[26px] font-bold text-[#101828] tracking-[-0.025em]">Jobs</h1>
          <p className="text-[#667085] text-[14px] mt-1">Manage and track all your job postings and applicant analytics.</p>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex gap-2.5 sm:gap-3 justify-between flex-wrap mb-4">
        {/* Search input (max 360px, search icon, green focus ring) */}
        <label className="flex items-center gap-2.5 border border-[#d0d5dd] rounded-[8px] px-3 w-full sm:max-w-[360px] text-[#98a2b3] focus-within:border-[#059669] focus-within:ring-2 focus-within:ring-[#ecfdf3] transition-all bg-white">
          <svg className="w-[18px] h-[18px] shrink-0 text-[#98a2b3]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input 
            type="text" 
            placeholder="Search by title or location" 
            value={searchTerm} 
            onChange={(e) => setSearchTerm(e.target.value)} 
            className="border-0 bg-transparent outline-none py-2 w-full text-[#101828] text-[14px] placeholder:text-[#98a2b3]"
            aria-label="Search jobs"
          />
        </label>

        {/* Status filter select */}
        <div className="w-full sm:w-auto min-w-[150px] sm:min-w-[170px]" aria-label="Filter by status">
          <CustomDropdown
            options={[
              { value: 'All Status', label: 'All statuses' },
              { value: 'Active', label: 'Active' },
              { value: 'Closed', label: 'Closed' }
            ]}
            value={statusFilter}
            onChange={setStatusFilter}
            allowCustomValue={false}
            searchable={false}
            className="w-full border-[#d0d5dd] rounded-[8px] py-2 px-3 bg-white font-medium text-[14px]"
            dropdownClassName="w-full"
          />
        </div>
      </div>

      {/* Table-style Jobs List */}
      <div className="border-t border-[#eaecf0]">
        {/* Header Row (Desktop >= 1000px) */}
        <div className="hidden min-[1000px]:grid grid-cols-[minmax(0,2fr)_65px_125px_minmax(0,1.4fr)_110px_130px_115px] gap-4 items-center py-2.5 px-2 text-[#98a2b3] text-[13px] font-semibold border-b border-[#eaecf0]">
          <span>Job</span>
          <span>Views</span>
          <span>Total Applications</span>
          <span>Tracked Links</span>
          <span className="text-center">View Applicants</span>
          <span>Status</span>
          <span></span>
        </div>

        {/* Rows */}
        {filteredJobs.length === 0 ? (
          <div className="py-16 px-5 text-center text-[#667085] border border-dashed border-[#d0d5dd] rounded-[12px] my-6">
            <div className="w-12 h-12 rounded-full bg-[#ecfdf3] text-[#047857] flex items-center justify-center mx-auto mb-3.5">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            </div>
            <h3 className="m-0 mb-1 text-[#101828] font-semibold text-[17px]">No jobs match your search</h3>
            <p className="m-0 text-[#667085] text-[14px]">Try a different title or clear the status filter.</p>
          </div>
        ) : (
          filteredJobs.map(job => {
            const isClosed = job.status === 'Closed';
            const appsCount = Math.max(job.applications || 0, candidates?.filter(c => c.history?.some(h => h.title === job.title))?.length || 0);
            const viewsCount = job.views || 0;
            const postedDate = job.date || job.postedAt || (job.createdAt ? new Date(job.createdAt).toLocaleDateString() : 'Recently');
            const openingsCount = Number(job.details?.openings || job.openings || '1');
            const mode = job.details?.workLocation || job.location || 'Hybrid';
            const empType = job.details?.employmentType || 'Full-time';
            const payText = job.salary || '';

            return (
              <div 
                key={job.id || job._id}
                className="grid min-[1000px]:grid-cols-[minmax(0,2fr)_65px_125px_minmax(0,1.4fr)_110px_130px_115px] grid-cols-[1fr_auto] gap-x-3 sm:gap-x-4 gap-y-2.5 items-center py-3.5 sm:py-4 px-3 sm:px-2 border border-[#eaecf0] sm:border-0 sm:border-b hover:bg-[#f9fafb] transition-colors rounded-xl sm:rounded-none bg-white sm:bg-transparent mb-3 sm:mb-0 shadow-2xs sm:shadow-none"
              >
                {/* 1. Job Title & Meta */}
                <div className="min-w-0 min-[1000px]:col-auto col-span-1">
                  <h3 className="m-0 font-semibold text-[15.5px] text-[#101828] leading-[1.35] flex items-center gap-2 flex-wrap">
                    <span className="truncate">{job.title}</span>
                    <span className="font-semibold text-[12px] text-[#667085] bg-[#f9fafb] border border-[#eaecf0] px-2 py-0.5 rounded-full shrink-0">
                      {openingsCount} {openingsCount > 1 ? 'openings' : 'opening'}
                    </span>
                    {job.isEmployerVerified === false && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setJobToShare(job);
                          setShowShareModal(true);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-200 transition-all shrink-0 cursor-pointer shadow-2xs hover:shadow-xs active:scale-95"
                        title="Click to check verification status and requirements"
                      >
                        <span>Hidden from candidates</span>
                        <span className="text-[10px] text-amber-700 font-bold">ⓘ</span>
                      </button>
                    )}
                  </h3>
                  <p className="text-[#667085] text-[13.5px] mt-0.5 mb-0 truncate">
                    {empType} · {mode}{payText ? ` · ${payText}` : ''}
                  </p>
                </div>

                {/* 4. Tracked Links Column (Scalable button showing link count & total apps) */}
                <div className="min-[1000px]:order-4 col-span-2 min-[1000px]:col-span-1 py-1 min-[1000px]:py-0">
                  {(() => {
                    const linksList = Array.isArray(job.shareLinks) && job.shareLinks.length > 0
                      ? job.shareLinks
                      : [{ 
                          linkId: '01', 
                          name: '01', 
                          applicationsCount: job.linkStats?.['01'] ?? job.applications ?? 0 
                        }];
                    
                    const totalLinkApps = linksList.reduce((acc, l) => {
                      const count = l.applicationsCount !== undefined && l.applicationsCount !== null 
                        ? l.applicationsCount 
                        : (job.linkStats?.[l.linkId] ?? job.linkStats?.[l.name] ?? (linksList.length === 1 ? job.applications : 0));
                      return acc + count;
                    }, 0);

                    const tooltipText = linksList.map(l => {
                      const code = l.name || l.linkId || '01';
                      const count = l.applicationsCount !== undefined && l.applicationsCount !== null 
                        ? l.applicationsCount 
                        : (job.linkStats?.[l.linkId] ?? job.linkStats?.[l.name] ?? (linksList.length === 1 ? job.applications : 0));
                      return `Link ${code}: ${count} apps`;
                    }).join(' | ');

                    return (
                      <button
                        type="button"
                        onClick={() => { setJobToShare(job); setShowShareModal(true); }}
                        className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold bg-white hover:bg-emerald-50 text-gray-800 hover:text-emerald-800 border border-gray-200 hover:border-emerald-300 transition-all cursor-pointer group"
                        title={`Click to view & manage all tracked links: ${tooltipText}`}
                      >
                        <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center text-[11px] font-black shrink-0">
                          🔗
                        </span>
                        <span className="font-extrabold text-[12px] text-gray-900 group-hover:text-emerald-800">
                          {linksList.length} {linksList.length === 1 ? 'Link' : 'Links'}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-black ${totalLinkApps > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-500'}`}>
                          {totalLinkApps} {totalLinkApps === 1 ? 'app' : 'apps'}
                        </span>
                        <span className="text-gray-400 group-hover:text-emerald-600 text-[10px] ml-0.5">▾</span>
                      </button>
                    );
                  })()}
                </div>

                {/* 5. View Applicants Column (Left of Status) */}
                <div className="min-[1000px]:order-5 col-span-2 min-[1000px]:col-span-1 flex items-center min-[1000px]:justify-center py-1 min-[1000px]:py-0">
                  <div className="relative group/tip flex items-center justify-center">
                    <Link
                      to="/employer/applications"
                      state={{ jobTitle: job.title, fromJobCandidates: true }}
                      className="inline-flex items-center justify-center gap-1.5 min-[1000px]:w-[38px] min-[1000px]:h-[38px] px-3 min-[1000px]:px-0 py-1.5 min-[1000px]:py-0 rounded-full border border-[#bfe3d2] bg-[#ecfdf5] text-[#047857] hover:bg-[#047857] hover:text-white hover:border-[#047857] transition-all cursor-pointer shadow-2xs"
                      aria-label="View Applicants"
                    >
                      <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="9" cy="8" r="3.5" />
                        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8" />
                      </svg>
                      <span className="min-[1000px]:hidden text-xs font-bold">View Applicants</span>
                    </Link>
                    <div className="hidden min-[1000px]:block absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 bg-[#0f172a] text-white text-[11.5px] font-bold px-2.5 py-1 rounded-[8px] shadow-xl whitespace-nowrap opacity-0 pointer-events-none group-hover/tip:opacity-100 group-hover/tip:-translate-y-0.5 transition-all duration-150 z-50">
                      View Applicants
                      <span className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-x-[5px] border-x-transparent border-t-[5px] border-t-[#0f172a]" />
                    </div>
                  </div>
                </div>

                {/* 6. Status (Desktop 6th col) */}
                <div className="min-[1000px]:order-6 min-[1000px]:col-auto col-span-1 justify-self-end min-[1000px]:justify-self-start">
                  <div className="relative min-w-[100px]" onClick={(event) => event.stopPropagation()}>
                    <CustomDropdown
                      options={['Active', 'Closed']}
                      value={isClosed ? 'Closed' : 'Active'}
                      onChange={(nextStatus) => {
                        if (nextStatus !== (isClosed ? 'Closed' : 'Active')) {
                          toggleJobStatus?.(job.id || job._id);
                        }
                      }}
                      allowCustomValue={false}
                      searchable={false}
                      dropdownClassName="min-w-[140px] w-max right-0 min-[1000px]:left-0 min-[1000px]:right-auto"
                      className={`!px-2.5 !py-1 !min-h-[32px] !h-auto rounded-full border text-[12px] font-bold !leading-none shadow-2xs ${
                        isClosed
                          ? 'bg-gray-100 text-gray-600 border-gray-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    />
                  </div>
                  <small className="block text-[#98a2b3] text-[11px] mt-0.5 pl-0.5 whitespace-nowrap">
                    {isClosed ? 'Closed' : 'Posted'} {postedDate}
                  </small>
                </div>

                {/* 2. Views */}
                <div className="min-[1000px]:order-2 font-semibold text-[14.5px] text-[#101828]">
                  {viewsCount} <span className="min-[1000px]:hidden text-[#667085] font-normal text-[13px]">views</span>
                </div>

                {/* 3. Applications */}
                <div className="min-[1000px]:order-3 font-semibold text-[14.5px] text-[#101828]">
                  {appsCount} <span className="min-[1000px]:hidden text-[#667085] font-normal text-[13px]">total applications</span>
                </div>

                {/* 7. Actions with Support-style dark tooltips */}
                <div className="min-[1000px]:order-7 flex items-center justify-end gap-1 shrink-0 col-span-2 min-[1000px]:col-span-1 pt-1 min-[1000px]:pt-0">
                  {/* 1. Share Job */}
                  <div className="relative group/tip flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => { setJobToShare(job); setShowShareModal(true); }}
                      className="w-[34px] h-[34px] rounded-full border-0 bg-transparent text-[#98a2b3] hover:text-[#047857] hover:bg-[#ecfdf3] flex items-center justify-center transition-all cursor-pointer"
                      aria-label="Share Job"
                    >
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="18" cy="5" r="3" />
                        <circle cx="6" cy="12" r="3" />
                        <circle cx="18" cy="19" r="3" />
                        <path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4" />
                      </svg>
                    </button>
                    <div className="absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 bg-[#0f172a] text-white text-[11.5px] font-bold px-2.5 py-1 rounded-[8px] shadow-xl whitespace-nowrap opacity-0 pointer-events-none group-hover/tip:opacity-100 group-hover/tip:-translate-y-0.5 transition-all duration-150 z-50">
                      Share Job
                      <span className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-x-[5px] border-x-transparent border-t-[5px] border-t-[#0f172a]" />
                    </div>
                  </div>

                  {/* 2. Edit Job */}
                  <div className="relative group/tip flex items-center justify-center">
                    <Link
                      to="/employer/post-job"
                      state={{ jobToEdit: job }}
                      className="w-[34px] h-[34px] rounded-full border-0 bg-transparent text-[#98a2b3] hover:text-[#047857] hover:bg-[#ecfdf3] flex items-center justify-center transition-all cursor-pointer"
                      aria-label="Edit Job"
                    >
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                      </svg>
                    </Link>
                    <div className="absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 bg-[#0f172a] text-white text-[11.5px] font-bold px-2.5 py-1 rounded-[8px] shadow-xl whitespace-nowrap opacity-0 pointer-events-none group-hover/tip:opacity-100 group-hover/tip:-translate-y-0.5 transition-all duration-150 z-50">
                      Edit Job
                      <span className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-x-[5px] border-x-transparent border-t-[5px] border-t-[#0f172a]" />
                    </div>
                  </div>

                  {/* 3. Job Details */}
                  <div className="relative group/tip flex items-center justify-center">
                    <button 
                      type="button"
                      onClick={() => setSelectedJob(job)} 
                      className="w-[34px] h-[34px] rounded-full border-0 bg-transparent text-[#98a2b3] hover:text-[#047857] hover:bg-[#ecfdf3] flex items-center justify-center transition-all cursor-pointer" 
                      aria-label="Job Details"
                    >
                      <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 11v5M12 8h.01" />
                      </svg>
                    </button>
                    <div className="absolute bottom-[calc(100%+8px)] right-0 bg-[#0f172a] text-white text-[11.5px] font-bold px-2.5 py-1 rounded-[8px] shadow-xl whitespace-nowrap opacity-0 pointer-events-none group-hover/tip:opacity-100 group-hover/tip:-translate-y-0.5 transition-all duration-150 z-50">
                      Job Details
                      <span className="absolute top-full right-3 w-0 h-0 border-x-[5px] border-x-transparent border-t-[5px] border-t-[#0f172a]" />
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Overlapping Right Sidebar Drawer for Job Details */}
      {selectedJob && (() => {
        const openingsCount = Number(selectedJob.details?.openings || selectedJob.openings || 1);
        const skillsList = selectedJob.qualifications && selectedJob.qualifications.length > 0
          ? selectedJob.qualifications.map(q => (typeof q === 'object' ? (q.name || q.title || '') : String(q))).filter(Boolean)
          : (typeof selectedJob.details?.skills === 'string'
              ? selectedJob.details.skills.split(',').map(s => s.trim()).filter(Boolean)
              : (Array.isArray(selectedJob.details?.skills) ? selectedJob.details.skills : []));

        return (
          <>
            {/* Backdrop: no blur, transparent dim rgba(16,24,40,0.14), does not cover sidebar on desktop (248px), covers full screen on <860px */}
            <div 
              className="fixed inset-0 left-0 min-[860px]:left-[248px] bg-[#101828]/[0.14] z-40 transition-opacity duration-250 animate-in fade-in cursor-pointer"
              onClick={() => setSelectedJob(null)}
              aria-hidden="true"
            />

            {/* Drawer */}
            <div 
              role="dialog"
              aria-modal="true"
              aria-label="Job details"
              data-right-drawer="true"
              className="fixed inset-y-0 right-0 w-full min-[620px]:w-[620px] max-w-full bg-white z-50 flex flex-col h-full border-l border-[#eaecf0] shadow-[-16px_0_48px_rgba(16,24,40,0.08)] animate-in slide-in-from-right duration-[280ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] overflow-hidden"
            >
              
              {/* Header (Fixed) */}
              <div className="px-5 min-[860px]:px-7 py-[18px] border-b border-[#eaecf0] flex items-center justify-between shrink-0">
                <h2 className="text-[17px] font-bold text-[#101828] m-0">Job details</h2>
                <button 
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => setSelectedJob(null)}
                  aria-label="Close"
                  className="w-[34px] h-[34px] rounded-[8px] flex items-center justify-center text-[#98a2b3] hover:text-[#047857] hover:bg-[#ecfdf3] transition-colors cursor-pointer border-0 bg-transparent"
                >
                  <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>

              {/* Scrollable Content Body (Fixed: overflow-x-hidden to eliminate horizontal scroll completely) */}
              <div className="flex-1 overflow-y-auto overflow-x-hidden px-5 min-[860px]:px-7 py-[26px] custom-scrollbar w-full max-w-full min-w-0">
                
                {/* 1. Job Title */}
                <h3 className="text-[26px] font-[800] text-[#101828] tracking-[-0.025em] leading-[1.2] break-words mb-3 w-full max-w-full">
                  {selectedJob.title}
                </h3>

                {/* 2. Tag Row */}
                <div className="flex flex-wrap items-center gap-2 mb-6 w-full max-w-full">
                  {/* Neutral Pill: Employment type · Work mode */}
                  <span className="border border-[#eaecf0] bg-white text-[#667085] text-[13px] font-semibold px-3 py-[3px] rounded-full max-w-full truncate">
                    {selectedJob.type || `${selectedJob.details?.employmentType || 'Full-time'} · ${selectedJob.details?.workLocation || selectedJob.location || 'Hybrid'}`}
                  </span>
                  
                  {/* Status Pill with Leading Dot */}
                  <span className={`text-[13px] font-semibold px-3 py-[3px] rounded-full inline-flex items-center gap-1.5 ${
                    selectedJob.status === 'Closed' 
                      ? 'bg-[#f2f4f7] text-[#667085]' 
                      : 'bg-[#ecfdf3] text-[#047857]'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${
                      selectedJob.status === 'Closed' ? 'bg-[#98a2b3]' : 'bg-[#059669]'
                    }`} />
                    {selectedJob.status === 'Closed' ? 'Closed' : 'Active'}
                  </span>

                  {/* Openings Neutral Pill */}
                  <span className="border border-[#eaecf0] bg-white text-[#667085] text-[13px] font-semibold px-3 py-[3px] rounded-full">
                    {openingsCount} {openingsCount === 1 ? 'opening' : 'openings'}
                  </span>

                  {selectedJob.isEmployerVerified === false && (
                    <button
                      type="button"
                      onClick={() => {
                        setJobToShare(selectedJob);
                        setShowShareModal(true);
                      }}
                      className="inline-flex items-center gap-1 text-[12px] font-bold px-3 py-[3px] rounded-full bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 transition-all cursor-pointer shadow-2xs hover:shadow-xs active:scale-95"
                      title="Click to check verification status and requirements"
                    >
                      <span>Hidden from candidates</span>
                      <span className="text-[10px] text-amber-700 font-bold">ⓘ</span>
                    </button>
                  )}
                </div>

                {/* 3. Stats Strip (minmax(0, 1fr) for columns to prevent overflow, min-w-0 on all cells) */}
                <div className="grid grid-cols-2 min-[860px]:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.5fr)] border border-[#eaecf0] rounded-[12px] mb-6 overflow-hidden w-full max-w-full">
                  <div className="p-3.5 min-[860px]:p-4 flex flex-col justify-start min-w-0">
                    <span className="text-[12.5px] font-medium text-[#667085] whitespace-nowrap">Total views</span>
                    <span className="text-[22px] font-bold text-[#101828] leading-[1.25] tracking-[-0.02em] mt-1 truncate">
                      {selectedJob.views || 0}
                    </span>
                  </div>
                  <div className="p-3.5 min-[860px]:p-4 border-l border-[#eaecf0] flex flex-col justify-start min-w-0">
                    <span className="text-[12.5px] font-medium text-[#667085] whitespace-nowrap">Applications</span>
                    <span className="text-[22px] font-bold text-[#101828] leading-[1.25] tracking-[-0.02em] mt-1 truncate">
                      {Math.max(selectedJob.applications || 0, candidates?.filter(c => c.history?.some(h => h.title === selectedJob.title))?.length || 0)}
                    </span>
                  </div>
                  <div className="p-3.5 min-[860px]:p-4 border-t min-[860px]:border-t-0 min-[860px]:border-l border-[#eaecf0] flex flex-col justify-start min-w-0">
                    <span className="text-[12.5px] font-medium text-[#667085] whitespace-nowrap">Openings</span>
                    <span className="text-[22px] font-bold text-[#101828] leading-[1.25] tracking-[-0.02em] mt-1 truncate">
                      {openingsCount}
                    </span>
                  </div>
                  <div className="p-3.5 min-[860px]:p-4 border-t min-[860px]:border-t-0 border-l border-[#eaecf0] flex flex-col justify-start min-w-0">
                    <span className="text-[12.5px] font-medium text-[#667085] whitespace-nowrap">Salary</span>
                    <span className="text-[15px] font-bold text-[#101828] leading-[1.4] mt-1 break-words">
                      {selectedJob.salary || 'Negotiable'}
                    </span>
                  </div>
                </div>

                {/* 4. Detail Rows (minmax(0, 1fr) for value column, min-w-0 on all items) */}
                {/* Job title */}
                <div className="grid grid-cols-1 min-[860px]:grid-cols-[150px_minmax(0,1fr)] gap-1 min-[860px]:gap-4 py-[15px] border-t border-[#eaecf0] items-baseline w-full max-w-full min-w-0">
                  <span className="text-[14px] font-medium text-[#667085] shrink-0">Job title</span>
                  <div className="text-[14.5px] font-medium text-[#101828] min-w-0 max-w-full break-words">
                    {selectedJob.details?.jobTitle || selectedJob.title || (
                      <span className="text-[#98a2b3]">Not specified</span>
                    )}
                  </div>
                </div>

                {/* Employment type */}
                <div className="grid grid-cols-1 min-[860px]:grid-cols-[150px_minmax(0,1fr)] gap-1 min-[860px]:gap-4 py-[15px] border-t border-[#eaecf0] items-baseline w-full max-w-full min-w-0">
                  <span className="text-[14px] font-medium text-[#667085] shrink-0">Employment type</span>
                  <div className="text-[14.5px] font-medium text-[#101828] min-w-0 max-w-full break-words">
                    {selectedJob.details?.employmentType || selectedJob.type || (
                      <span className="text-[#98a2b3]">Not specified</span>
                    )}
                  </div>
                </div>

                {/* Experience */}
                <div className="grid grid-cols-1 min-[860px]:grid-cols-[150px_minmax(0,1fr)] gap-1 min-[860px]:gap-4 py-[15px] border-t border-[#eaecf0] items-baseline w-full max-w-full min-w-0">
                  <span className="text-[14px] font-medium text-[#667085] shrink-0">Experience</span>
                  <div className="text-[14.5px] font-medium text-[#101828] min-w-0 max-w-full break-words">
                    {selectedJob.details?.experience || (
                      <span className="text-[#98a2b3]">Not specified</span>
                    )}
                  </div>
                </div>

                {/* Openings (if defined in details) */}
                {(selectedJob.details?.openings || selectedJob.openings) && (
                  <div className="grid grid-cols-1 min-[860px]:grid-cols-[150px_minmax(0,1fr)] gap-1 min-[860px]:gap-4 py-[15px] border-t border-[#eaecf0] items-baseline w-full max-w-full min-w-0">
                    <span className="text-[14px] font-medium text-[#667085] shrink-0">Openings</span>
                    <div className="text-[14.5px] font-medium text-[#101828] min-w-0 max-w-full break-words">
                      {selectedJob.details?.openings || selectedJob.openings}
                    </div>
                  </div>
                )}

                {/* Qualification (if defined) */}
                {selectedJob.details?.qualification && (
                  <div className="grid grid-cols-1 min-[860px]:grid-cols-[150px_minmax(0,1fr)] gap-1 min-[860px]:gap-4 py-[15px] border-t border-[#eaecf0] items-baseline w-full max-w-full min-w-0">
                    <span className="text-[14px] font-medium text-[#667085] shrink-0">Qualification</span>
                    <div className="text-[14.5px] font-medium text-[#101828] min-w-0 max-w-full break-words">
                      {selectedJob.details.qualification}
                    </div>
                  </div>
                )}

                {/* Stream (if defined) */}
                {selectedJob.details?.stream && (
                  <div className="grid grid-cols-1 min-[860px]:grid-cols-[150px_minmax(0,1fr)] gap-1 min-[860px]:gap-4 py-[15px] border-t border-[#eaecf0] items-baseline w-full max-w-full min-w-0">
                    <span className="text-[14px] font-medium text-[#667085] shrink-0">Stream</span>
                    <div className="text-[14.5px] font-medium text-[#101828] min-w-0 max-w-full break-words">
                      {selectedJob.details.stream}
                    </div>
                  </div>
                )}

                {/* Job category (if defined) */}
                {selectedJob.details?.category && (
                  <div className="grid grid-cols-1 min-[860px]:grid-cols-[150px_minmax(0,1fr)] gap-1 min-[860px]:gap-4 py-[15px] border-t border-[#eaecf0] items-baseline w-full max-w-full min-w-0">
                    <span className="text-[14px] font-medium text-[#667085] shrink-0">Job category</span>
                    <div className="text-[14.5px] font-medium text-[#101828] min-w-0 max-w-full break-words">
                      {selectedJob.details.category}
                    </div>
                  </div>
                )}

                {/* About role (Stacked block) */}
                <div className="py-[15px] border-t border-[#eaecf0] w-full max-w-full min-w-0 overflow-hidden">
                  <span className="text-[14px] font-medium text-[#667085] block mb-2">About role</span>
                  {selectedJob.details?.aboutRole ? (
                    <div 
                      className="rich-text-content w-full max-w-full min-w-0 break-words"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(selectedJob.details.aboutRole) }}
                    />
                  ) : (
                    <span className="text-[#98a2b3] font-normal text-[14.5px]">Not provided</span>
                  )}
                </div>

                {/* Responsibilities (Stacked block) */}
                <div className="py-[15px] border-t border-[#eaecf0] w-full max-w-full min-w-0 overflow-hidden">
                  <span className="text-[14px] font-medium text-[#667085] block mb-2">Responsibilities</span>
                  {selectedJob.details?.responsibilities ? (
                    <div 
                      className="rich-text-content w-full max-w-full min-w-0 break-words"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(selectedJob.details.responsibilities) }}
                    />
                  ) : (
                    <span className="text-[#98a2b3] font-normal text-[14.5px]">Not provided</span>
                  )}
                </div>

                {/* Skills required (Stacked block) */}
                <div className="py-[15px] border-t border-[#eaecf0] w-full max-w-full min-w-0 overflow-hidden">
                  <span className="text-[14px] font-medium text-[#667085] block mb-2">Skills required</span>
                  {skillsList.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 mt-1 w-full max-w-full">
                      {skillsList.map((skill, idx) => (
                        <span 
                          key={idx} 
                          className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#ecfdf3] text-[#047857] text-[13px] font-semibold rounded-full max-w-full break-words"
                        >
                          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          <span className="break-words">{skill}</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-[#98a2b3] font-normal text-[14.5px]">Not provided</span>
                  )}
                </div>

                {/* Salary (Two-column row) */}
                <div className="grid grid-cols-1 min-[860px]:grid-cols-[150px_minmax(0,1fr)] gap-1 min-[860px]:gap-4 py-[15px] border-t border-[#eaecf0] items-baseline w-full max-w-full min-w-0">
                  <span className="text-[14px] font-medium text-[#667085] shrink-0">Salary</span>
                  <div className="text-[14.5px] font-medium text-[#101828] min-w-0 max-w-full break-words">
                    {selectedJob.salary || <span className="text-[#98a2b3]">Not specified</span>}
                  </div>
                </div>

              </div>

              {/* Fixed Footer */}
              <div className="px-5 min-[860px]:px-7 py-4 border-t border-[#eaecf0] flex items-center gap-3 shrink-0 bg-white">
                <button
                  type="button"
                  onClick={() => {
                    setJobToShare(selectedJob);
                    setShowShareModal(true);
                  }}
                  className="flex-1 py-2.5 px-4 bg-white hover:bg-[#f9fafb] text-[#101828] border border-[#d0d5dd] font-semibold text-[14px] rounded-[8px] transition-colors text-center cursor-pointer shadow-none"
                >
                  Share apply link
                </button>
                <Link 
                  to="/employer/applications" 
                  state={{ jobTitle: selectedJob.title, fromJobCandidates: true }}
                  className="flex-1 py-2.5 px-4 bg-[#059669] hover:bg-[#047857] text-white font-semibold text-[14px] rounded-[8px] transition-colors text-center cursor-pointer shadow-none"
                >
                  View applications
                </Link>
              </div>

            </div>
          </>
        );
      })()}

      {/* Share Apply Link Modal */}
      {jobToShare && (
        <JobShareModal
          isOpen={showShareModal}
          onClose={() => {
            setShowShareModal(false);
            setJobToShare(null);
          }}
          job={jobToShare}
          employerProfile={employerProfile}
          onUpdateJobLinks={(jobId, updatedLinks) => {
            if (updateJob && jobToShare) {
              updateJob({
                ...jobToShare,
                shareLinks: updatedLinks
              });
            }
            if (jobToShare && (jobToShare.id === jobId || jobToShare._id === jobId)) {
              setJobToShare(prev => prev ? { ...prev, shareLinks: updatedLinks } : null);
            }
          }}
        />
      )}

    </div>
  );
};

export default ManageJobs;
