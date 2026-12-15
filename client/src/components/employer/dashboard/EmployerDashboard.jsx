import React from 'react';
import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom';
import BrandLogo from '../../common/BrandLogo';
import DashboardOverview from './DashboardOverview';
import PostJob from './PostJob';
import ManageJobs from './ManageJobs';
import CandidatesTab from './CandidatesTab';
import ApplicationsTab from './ApplicationsTab';
import CompanyProfileTab from './CompanyProfileTab';
import AllEmployeesTab from './AllEmployeesTab';
import EmployerMessages from '../messages/EmployerMessages';
import EmployerSettingsTab from './EmployerSettingsTab';
import EmployerUserMenu from './EmployerUserMenu';
import SjFooter from '../../sj-home/SjFooter';
import { socket } from '../../../utils/socket';

const EmployerDashboard = ({ onLogout, jobs, addJob, updateJob, candidates, rawAppsData, updateCandidateStatus, toggleJobStatus }) => {
  const location = useLocation();
  const [totalUnread, setTotalUnread] = React.useState(0);
  const [refreshNav, setRefreshNav] = React.useState(false);
  const [employerProfile, setEmployerProfile] = React.useState(() => {
    try {
      const stored = localStorage.getItem('employerInfo');
      return stored ? JSON.parse(stored) : null;
    } catch (_) {
      return null;
    }
  });
  const [portalConfig, setPortalConfig] = React.useState(null);

  React.useEffect(() => {
    const fetchPortalConfig = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_API_URL}/api/homepage`);
        const data = await res.json();
        if (data.success && data.data && data.data.employerPortal) {
          setPortalConfig(data.data.employerPortal);
        }
      } catch (err) {
        console.error("Error fetching employer portal config:", err);
      }
    };
    fetchPortalConfig();
  }, []);

  const fetchProfile = React.useCallback(async () => {
    const token = localStorage.getItem('employerToken');
    if (!token) return;
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/employer/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success && data.data) {
        setEmployerProfile(data.data);
        try {
          localStorage.setItem('employerInfo', JSON.stringify(data.data));
        } catch (_) {}
      }
    } catch (err) {
      console.error("Error fetching employer profile:", err);
    }
  }, []);

  React.useEffect(() => {
    fetchProfile();
    const handleProfileUpdate = () => fetchProfile();
    window.addEventListener('employer-profile-updated', handleProfileUpdate);
    window.addEventListener('focus', handleProfileUpdate);
    return () => {
      window.removeEventListener('employer-profile-updated', handleProfileUpdate);
      window.removeEventListener('focus', handleProfileUpdate);
    };
  }, [fetchProfile, location.pathname]);

  const fetchUnreadCount = async () => {
    if (!localStorage.getItem('employerToken')) return;
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/employer/messages/unread-count`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('employerToken')}` }
      });
      const data = await res.json();
      if (data.success) {
        setTotalUnread(data.count);
      }
    } catch (err) {
      console.error("Error fetching unread count:", err);
    }
  };

  React.useEffect(() => {
    fetchUnreadCount();
  }, [refreshNav]);

  React.useEffect(() => {
    const handleConversationUpdate = () => {
      fetchUnreadCount();
    };

    const empId = employerProfile?._id || employerProfile?.id;
    if (empId) {
      socket.emit('join_user', empId);
    }

    socket.on('conversation_updated', handleConversationUpdate);
    socket.on('receive_message', handleConversationUpdate);
    socket.on('messages_marked_read', handleConversationUpdate);
    return () => {
      socket.off('conversation_updated', handleConversationUpdate);
      socket.off('receive_message', handleConversationUpdate);
      socket.off('messages_marked_read', handleConversationUpdate);
    };
  }, [employerProfile?._id, employerProfile?.id]);


  const sidebarCfg = portalConfig?.sidebar || {};
  const [isMobileNavOpen, setIsMobileNavOpen] = React.useState(false);

  const vStatus = employerProfile?.verification?.status || 'unverified';

  const navItems = [
    { key: 'dashboard', name: sidebarCfg.dashboardLabel || sidebarCfg.dashboard || 'Dashboard', path: '/employer', icon: (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>
    )},
    { key: 'applications', name: sidebarCfg.applicationsLabel || sidebarCfg.applications || 'Applications', path: '/employer/applications', icon: (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/></svg>
    )},
    { key: 'candidates', name: sidebarCfg.candidatesLabel || sidebarCfg.candidates || 'Candidates', path: '/employer/candidates', icon: (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>
    )},
    { key: 'messages', name: sidebarCfg.messagesLabel || sidebarCfg.messages || 'Messages', path: '/employer/messages', icon: (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-5.4A8 8 0 1 1 21 12z"/></svg>
    )},
    { key: 'account', name: 'Account', path: '/employer/company-profile', badge: (
      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ml-auto ${
        vStatus === 'verified'
          ? 'bg-[#ecfdf3] text-[#047857]'
          : vStatus === 'pending'
          ? 'bg-[#fef0c7] text-[#b54708]'
          : vStatus === 'rejected'
          ? 'bg-[#fef2f2] text-[#b91c1c]'
          : 'bg-[#fff7ed] text-[#c2410c]'
      }`}>
        {vStatus === 'verified' ? 'Verified' : vStatus === 'pending' ? 'Review' : vStatus === 'rejected' ? 'Fix' : 'Verify'}
      </span>
    ), icon: (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="4"/>
        <path d="M4 21a8 8 0 0 1 16 0"/>
      </svg>
    )}
  ];

  const displayName = employerProfile?.fullName || employerProfile?.companyName || 'Recruiter';
  const displayCompany = employerProfile?.companyName || 'Employer';
  const displayInitial = ((employerProfile?.fullName || employerProfile?.companyName || displayName || 'C')[0] || 'C').toUpperCase();

  const isReturningEmployer = (() => {
    try {
      return localStorage.getItem('hasEmployerLoggedInBefore') === 'true';
    } catch (_) {
      return false;
    }
  })();

  return (
    <div className="min-h-screen bg-white flex font-sans text-[#101828]">
      {/* Mobile Drawer Overlay / Scrim */}
      {isMobileNavOpen && (
        <div 
          className="fixed inset-0 bg-[#101828]/40 z-50 min-[860px]:hidden backdrop-blur-xs transition-opacity"
          onClick={() => setIsMobileNavOpen(false)}
        />
      )}

      {/* Sidebar (~268px wide) */}
      <aside className={`w-[268px] bg-white border-r border-[#eaecf0] flex flex-col shrink-0 z-50 transition-transform duration-200 ease-in-out max-[860px]:fixed max-[860px]:left-0 max-[860px]:top-0 max-[860px]:bottom-0 max-[860px]:w-[280px] ${isMobileNavOpen ? 'max-[860px]:translate-x-0' : 'max-[860px]:-translate-x-full'} min-[860px]:sticky min-[860px]:top-0 min-[860px]:h-screen`}>
        {/* Logo */}
        <div className="pt-7 pb-6 px-5 flex items-center justify-between">
          <Link to="/employer" className="text-[23px] font-[800] tracking-[-0.03em] text-[#101828] select-none inline-flex items-center">
            Sahi<b className="bg-[#059669] text-white px-2 py-0.5 rounded-[8px] font-extrabold mx-1 text-[20px] leading-tight">Job</b>.com
          </Link>
          <button 
            type="button" 
            onClick={() => setIsMobileNavOpen(false)}
            className="p-1 text-[#667085] hover:text-[#101828] min-[860px]:hidden"
            aria-label="Close menu"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
        
        {/* Navigation */}
        <nav className="flex-1 px-3.5 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = item.key === 'account'
              ? (location.pathname.startsWith('/employer/company-profile') || location.pathname.startsWith('/employer/account') || location.pathname.startsWith('/employer/verification'))
              : location.pathname === item.path;
            return (
              <Link
                key={item.key}
                to={item.path}
                state={null}
                onClick={() => setIsMobileNavOpen(false)}
                className={`flex items-center gap-3.5 px-4 py-3 rounded-2xl font-semibold text-[15px] transition-all duration-150 ${
                  isActive
                    ? 'bg-[#ecfdf5] text-[#059669] font-bold'
                    : 'text-[#475467] hover:bg-[#f9fafb] hover:text-[#101828]'
                }`}
              >
                {item.icon}
                <span className="flex-1">{item.name}</span>
                {item.key === 'messages' && totalUnread > 0 && !isActive && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full ml-auto bg-red-500 text-white shadow-xs">
                    {totalUnread > 9 ? '9+' : totalUnread}
                  </span>
                )}
                {item.badge && item.key !== 'messages' && (
                  item.badge
                )}
              </Link>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="mt-auto border-t border-[#eaecf0] pt-4 pb-5 px-4 flex flex-col gap-2.5">
          <div className="flex items-center gap-3 px-1 py-1">
            <div className="w-[38px] h-[38px] rounded-full bg-[#0f172a] text-[#4ade80] flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden shadow-xs">
              {employerProfile?.companyLogo ? (
                <img src={employerProfile.companyLogo} alt={displayName} className="w-full h-full object-cover" />
              ) : (
                displayInitial
              )}
            </div>
            <div className="min-w-0 flex-1">
              <strong className="font-bold text-[14.5px] text-[#101828] block truncate leading-tight">{displayName}</strong>
              <small className="block text-[#667085] text-[13px] truncate leading-snug mt-0.5">{displayCompany}</small>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              localStorage.removeItem('employerToken');
              window.location.href = '/';
            }}
            className="flex items-center gap-3 px-2 py-2 text-[#475467] font-semibold text-[14.5px] rounded-xl hover:bg-[#f9fafb] hover:text-[#d92d20] transition-colors w-full text-left cursor-pointer group"
          >
            <svg className="w-5 h-5 text-[#667085] group-hover:text-[#d92d20] shrink-0 transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col h-screen overflow-hidden min-w-0">
        {/* Permanent Sticky Top Bar Header */}
        <header className="bg-white border-b border-[#eaecf0] px-3.5 sm:px-6 lg:px-10 py-3 sm:py-5 flex items-center justify-between shrink-0 relative z-10 gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* Mobile menu burger */}
            <button
              type="button"
              onClick={() => setIsMobileNavOpen(true)}
              className="p-2 sm:p-2.5 border border-[#eaecf0] rounded-xl text-[#101828] hover:bg-[#f9fafb] min-[860px]:hidden cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 6h16M4 12h16M4 18h16"/>
              </svg>
            </button>

            <div className="min-w-0">
              <h1 className="text-[17px] sm:text-[25px] lg:text-[28px] font-bold text-[#101828] tracking-[-0.025em] leading-[1.2] flex items-center gap-1.5 sm:gap-2.5 flex-wrap truncate">
                <span className="truncate">{portalConfig?.dashboard?.welcomePrefix || (isReturningEmployer ? 'Welcome back,' : 'Welcome,')} {displayName}</span>
                {employerProfile?.isConsultant === true && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold bg-[#ecfdf3] text-[#047857] border border-[#eaecf0] shrink-0">
                    Consultant
                  </span>
                )}
              </h1>
              <p className="text-[#667085] text-[12px] sm:text-[14px] mt-0.5 sm:mt-1 hidden sm:block truncate">
                {portalConfig?.dashboard?.subtitle || "Here's what's happening with your job postings today."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Status Chip / Button next to Post new job */}
            {(() => {
              const vStatus = employerProfile?.verification?.status || 'unverified';
              if (vStatus === 'verified') {
                return (
                  <div className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-[#ecfdf3] text-[#047857] border border-[#abefc6] font-bold text-[11px] sm:text-[12px]">
                    <svg className="w-3.5 h-3.5 text-[#047857]" viewBox="0 0 24 24" fill="currentColor">
                      <path fillRule="evenodd" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" clipRule="evenodd" />
                    </svg>
                    <span>Verified</span>
                  </div>
                );
              }
              if (vStatus === 'pending') {
                return (
                  <Link
                    to="/employer/company-profile?tab=verification"
                    className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-[#fef0c7] text-[#b54708] border border-[#fedf89] font-bold text-[11px] sm:text-[12px] hover:bg-[#fde287] transition-colors"
                    title="Verification is under review by SahiJob team"
                  >
                    <svg className="w-3.5 h-3.5 animate-spin text-[#b54708]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    <span className="hidden xs:inline">Under Review</span>
                    <span className="xs:hidden">Review</span>
                  </Link>
                );
              }
              if (vStatus === 'rejected') {
                return (
                  <Link
                    to="/employer/company-profile?tab=verification"
                    className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-[#fef2f2] text-[#b91c1c] border border-[#fecaca] font-bold text-[11px] sm:text-[12px] hover:bg-[#fee2e2] transition-colors"
                    title="Verification rejected. Click to review reason and re-submit"
                  >
                    <svg className="w-3.5 h-3.5 text-[#b91c1c]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>Verify Account</span>
                  </Link>
                );
              }
              return (
                <Link
                  to="/employer/company-profile?tab=verification"
                  className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-[#fff7ed] text-[#c2410c] border border-[#ffedd5] hover:bg-[#ffedd5] font-bold text-[11px] sm:text-[12px] transition-colors"
                  title="Verify your account to activate candidate job visibility"
                >
                  <svg className="w-3.5 h-3.5 text-[#c2410c]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                  <span className="hidden xs:inline">Verify Account</span>
                  <span className="xs:hidden">Verify</span>
                </Link>
              );
            })()}

            <Link 
              to="/employer/post-job"
              className="inline-flex items-center gap-1.5 bg-[#059669] hover:bg-[#047857] text-white font-bold text-[12px] sm:text-[13px] px-3 sm:px-4 py-1.5 sm:py-2 rounded-full transition-colors shadow-none cursor-pointer"
            >
              <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14"/></svg>
              <span className="hidden sm:inline">Post new job</span>
              <span className="sm:hidden font-bold">Post</span>
            </Link>
            <EmployerUserMenu employerProfile={employerProfile} />
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto flex flex-col">
          <div className="flex-1 px-3.5 sm:px-6 lg:px-10 py-4 sm:py-6 lg:py-8">
            <div className="max-w-[1180px] w-full">
              <Routes>
                <Route index element={<DashboardOverview portalConfig={portalConfig?.dashboard} employerProfile={employerProfile} jobs={jobs} candidates={candidates} toggleJobStatus={toggleJobStatus} updateJob={updateJob} />} />
                <Route path="/post-job" element={<PostJob addJob={addJob} updateJob={updateJob} />} />
                <Route path="/manage-jobs" element={<ManageJobs portalConfig={portalConfig?.dashboard} employerProfile={employerProfile} jobs={jobs} candidates={candidates} toggleJobStatus={toggleJobStatus} updateJob={updateJob} />} />
                <Route path="/applications" element={<CandidatesTab portalConfig={portalConfig?.applications} candidates={candidates} jobs={jobs} updateCandidateStatus={updateCandidateStatus} employerProfile={employerProfile} triggerNavRefresh={() => setRefreshNav(prev => !prev)} />} />
                <Route path="/candidates" element={<AllEmployeesTab portalConfig={portalConfig?.candidates} candidates={candidates} jobs={jobs} employerProfile={employerProfile} />} />
                <Route path="/all-employees" element={<AllEmployeesTab portalConfig={portalConfig?.candidates} candidates={candidates} jobs={jobs} employerProfile={employerProfile} />} />
                <Route path="/company-profile" element={<CompanyProfileTab portalConfig={portalConfig?.account} employerProfile={employerProfile} />} />
                <Route path="/account" element={<Navigate to="/employer/company-profile?tab=account" replace />} />
                <Route path="/verification" element={<Navigate to="/employer/company-profile?tab=verification" replace />} />
                {/* Placeholders for Messages and Settings */}
                <Route path="/messages" element={<EmployerMessages portalConfig={portalConfig?.messages} candidates={candidates} jobs={jobs} triggerNavRefresh={() => setRefreshNav(prev => !prev)} updateCandidateStatus={updateCandidateStatus} employerProfile={employerProfile} />} />
                <Route path="/settings" element={<EmployerSettingsTab portalConfig={portalConfig?.settings} />} />
              </Routes>
            </div>
          </div>
          <div className="pb-16 min-[860px]:pb-0">
            <SjFooter />
          </div>
        </div>
      </main>

      {/* App-style Mobile Bottom Navigation Bar (Hidden on Desktop >= 860px) */}
      <nav aria-label="Mobile navigation" className="min-[860px]:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-[#eaecf0] z-40 px-2 py-1.5 flex items-center justify-around shadow-[0_-4px_20px_rgba(16,24,40,0.06)]">
        {navItems.map((item) => {
          const isActive = item.key === 'account'
            ? (location.pathname.startsWith('/employer/company-profile') || location.pathname.startsWith('/employer/account') || location.pathname.startsWith('/employer/verification'))
            : location.pathname === item.path;

          return (
            <Link
              key={item.key}
              to={item.path}
              className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition-all relative ${
                isActive 
                  ? 'text-[#059669] font-bold' 
                  : 'text-[#667085] hover:text-[#101828]'
              }`}
            >
              <div className="relative">
                {item.icon}
                {item.key === 'messages' && totalUnread > 0 && (
                  <span className="absolute -top-1.5 -right-2 bg-red-500 text-white text-[9px] font-bold px-1.5 py-0.2 rounded-full min-w-[15px] text-center shadow-xs">
                    {totalUnread > 9 ? '9+' : totalUnread}
                  </span>
                )}
                {item.key === 'account' && vStatus === 'verified' && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white" />
                )}
                {item.key === 'account' && (vStatus === 'pending' || vStatus === 'rejected') && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white" />
                )}
              </div>
              <span className="text-[10.5px] mt-1 leading-tight tracking-tight">
                {item.key === 'dashboard' ? 'Home' : item.name}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
};

export default EmployerDashboard;
