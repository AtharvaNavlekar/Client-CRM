import { AccountSecurity } from './components/auth/AccountSecurity';
import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense, lazy } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { BottomNavBar } from './components/layout/BottomNavBar';
import { LeadsListView, type LeadSpecialFilterPreset } from './components/leads/LeadsListView';
import { LoginModal } from './components/auth/LoginModal';
import { LoadingState } from './components/ui/LoadingState';
import { AlertCircle, X, ShieldAlert, Compass } from 'lucide-react';
import { Lead, Call, Message, CustomField, PipelineStageConfig } from './types';
import { useAuth, usePolicy, AuthProvider, AuthContext } from './context/AuthContext';
import { ThemeProvider, ThemeContext } from './context/ThemeContext';
import { api, fetchAllPages, pollJobUntilDone, setAppSecurityLocked } from './services/api';
import { sessionSnapshot } from './services/browserSession';
import { normalizeStageCategory } from './utils/dashboardMetrics';
import { useIsDesktop } from './utils/useBreakpoint';
import { useDevToolsDeterrence } from './utils/deterrence';
import { useAutomationDetection } from './utils/automationDetection';
import {
  DevToolsWarningOverlay,
  AutomationWarningBanner
} from './components/common/SecurityDeterrenceComponents';
import { ImpersonationBanner } from './components/common/ImpersonationBanner';
import {
  AppViewId,
  resolveRouteFromPath,
  pushRoutePath,
  getDocumentTitleForView,
  canAccessView,
  getDefaultViewForAccess
} from './utils/navigation';

// Route-level code splitting for secondary CRM modules (DP-UX-008)
const DashboardView = lazy(() =>
  import('./components/dashboard/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const LeaderboardView = lazy(() =>
  import('./components/leaderboard/LeaderboardView').then((m) => ({ default: m.LeaderboardView }))
);
const GettingStartedView = lazy(() =>
  import('./components/home/GettingStartedView').then((m) => ({ default: m.GettingStartedView }))
);
const ReportsView = lazy(() =>
  import('./components/reports/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const KanbanBoard = lazy(() =>
  import('./components/pipeline/KanbanBoard').then((m) => ({ default: m.KanbanBoard }))
);
const CallsView = lazy(() =>
  import('./components/calling/CallsView').then((m) => ({ default: m.CallsView }))
);
const WhatsAppView = lazy(() =>
  import('./components/whatsapp/WhatsAppView').then((m) => ({ default: m.WhatsAppView }))
);
const SupportView = lazy(() =>
  import('./components/support/SupportView').then((m) => ({ default: m.SupportView }))
);
const SettingsView = lazy(() =>
  import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const TrustComplianceView = lazy(() =>
  import('./components/compliance/TrustComplianceView').then((m) => ({ default: m.TrustComplianceView }))
);
const ActivityLogsView = lazy(() =>
  import('./components/audit/ActivityLogsView').then((m) => ({ default: m.ActivityLogsView }))
);
const LoanProductsView = lazy(() =>
  import('./components/loanProducts/LoanProductsView').then((m) => ({ default: m.LoanProductsView }))
);
const PlatformDashboardView = lazy(() =>
  import('./components/platform/PlatformDashboardView').then((m) => ({ default: m.PlatformDashboardView }))
);
const LeadProfileView = lazy(() =>
  import('./components/leads/LeadProfileView').then((m) => ({ default: m.LeadProfileView }))
);
const AddLeadModal = lazy(() =>
  import('./components/pipeline/AddLeadModal').then((m) => ({ default: m.AddLeadModal }))
);
const BulkImportModal = lazy(() =>
  import('./components/pipeline/BulkImportModal').then((m) => ({ default: m.BulkImportModal }))
);
const CallConsoleModal = lazy(() =>
  import('./components/calling/CallConsoleModal').then((m) => ({ default: m.CallConsoleModal }))
);

// ============================================================================
// SECURITY & UX DETERRENCE FEATURE FLAGS
// ============================================================================
export const ENABLE_DEVTOOLS_DETERRENCE = true;
export const ENABLE_AUTOMATION_DETECTION = true;

const AppContent: React.FC<{ key?: string }> = () => {
  const { currentUser, users, isLoading, logout, securityContext, effectiveAccess } = useAuth();
  const { can, hasCapability } = usePolicy();

  const defaultView: AppViewId = getDefaultViewForAccess(effectiveAccess, securityContext);

  // Feature 1 & 2 Security Deterrence Hooks
  const { isSecurityLocked } = useDevToolsDeterrence(ENABLE_DEVTOOLS_DETERRENCE, {
    consecutiveSamplesRequired: 3,
    consecutiveClearRequired: 3,
    sampleIntervalMs: 450,
    sessionTimeoutMs: 60000,
    onSessionTimeout: () => {
      // Secure logout when persistent lock state exceeds timeout threshold
      logout();
    }
  });
  const { isAutomated: isAutomatedBrowser, detectionReasons, dismissWarning: dismissAutomationWarning } = useAutomationDetection(ENABLE_AUTOMATION_DETECTION);

  // Synchronize security lock state with API service & dispatch telemetry event
  const hasLoggedSecurityEventRef = useRef(false);
  useEffect(() => {
    setAppSecurityLocked(isSecurityLocked);
    if (isSecurityLocked && !hasLoggedSecurityEventRef.current) {
      hasLoggedSecurityEventRef.current = true;
      api.logSecurityEvent({
        eventType: 'CLIENT_DEVTOOLS_RESTRICTION_TRIGGERED',
        detectionCategory: 'devtools_restriction',
        metadata: {
          timestamp: new Date().toISOString()
        }
      });
    } else if (!isSecurityLocked) {
      hasLoggedSecurityEventRef.current = false;
    }
  }, [isSecurityLocked]);

  // When SECURITY_LOCKED becomes active, immediately collapse all modals and sensitive action drawers
  useEffect(() => {
    if (isSecurityLocked) {
      setIsAddLeadOpen(false);
      setIsBulkImportOpen(false);
      setSelectedLeadForDetail(null);
      setActiveCallingLead(null);
      setActiveChatLeadId(null);
      setIsMobileSidebarOpen(false);
    }
  }, [isSecurityLocked]);

  // URL-synchronized navigation state (History API)
  const initialRoute = resolveRouteFromPath(
    typeof window !== 'undefined' ? window.location.pathname : '/',
    defaultView
  );
  const [currentView, setCurrentView] = useState<AppViewId>(initialRoute.view ?? defaultView);
  const [isNotFoundRoute, setIsNotFoundRoute] = useState<boolean>(initialRoute.isNotFound);
  const [unknownPath, setUnknownPath] = useState<string>(initialRoute.isNotFound ? initialRoute.path : '');
  const [routeAnnouncement, setRouteAnnouncement] = useState<string>('');

  // Navigation helper syncing React state + browser History API
  const navigateToView = useCallback(
    (view: AppViewId, options?: { replace?: boolean }) => {
      if (isSecurityLocked) return;
      setSelectedLeadForDetail(null);
      setIsNotFoundRoute(false);
      setUnknownPath('');
      setCurrentView(view);
      pushRoutePath(view, Boolean(options?.replace));
    },
    [isSecurityLocked]
  );

  // Synchronize root URL & browser Back/Forward (popstate)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const resolved = resolveRouteFromPath(window.location.pathname, defaultView);
    if (resolved.isRoot && currentUser) {
      pushRoutePath(defaultView, true);
      setCurrentView(defaultView);
      setIsNotFoundRoute(false);
    } else if (resolved.isNotFound) {
      setIsNotFoundRoute(true);
      setUnknownPath(resolved.path);
    } else if (resolved.view) {
      setCurrentView(resolved.view);
      setIsNotFoundRoute(false);
    }

    const handlePopState = () => {
      const next = resolveRouteFromPath(window.location.pathname, defaultView);
      setSelectedLeadForDetail(null);
      if (next.isNotFound) {
        setIsNotFoundRoute(true);
        setUnknownPath(next.path);
      } else if (next.view) {
        setIsNotFoundRoute(false);
        setUnknownPath('');
        setCurrentView(next.view);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [defaultView, currentUser]);

  // Update document <title> & polite screen-reader route announcement
  useEffect(() => {
    if (!currentUser) return;
    const nextTitle = getDocumentTitleForView(
      isNotFoundRoute ? null : currentView,
      isNotFoundRoute,
      effectiveAccess?.role || currentUser.role
    );
    document.title = nextTitle;
    setRouteAnnouncement(`Navigated to ${nextTitle.replace(' · DialPulse Client CRM', '')}`);
  }, [currentView, isNotFoundRoute, currentUser, effectiveAccess?.role]);

  // Real CRM State from backend APIs
  const [leads, setLeads] = useState<Lead[]>([]);
  const [calls, setCalls] = useState<Call[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [pipelineStages, setPipelineStages] = useState<PipelineStageConfig[]>([]);
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [openTicketsCount, setOpenTicketsCount] = useState<number>(0);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [partialLoadWarning, setPartialLoadWarning] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSuccessfulRefreshAt, setLastSuccessfulRefreshAt] = useState<string | null>(null);

  // Global Search & Lead Filter state (debounced for smooth rendering)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>('');
  const [leadStageFilter, setLeadStageFilter] = useState<string | undefined>(undefined);
  const [leadSpecialFilter, setLeadSpecialFilter] = useState<LeadSpecialFilterPreset>('all');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleGlobalSearchChange = useCallback(
    (query: string) => {
      setSearchQuery(query);
      if (query.trim().length > 0 && currentView !== 'leads') {
        navigateToView('leads');
      }
    },
    [currentView, navigateToView]
  );

  // Modals state
  const [isAddLeadOpen, setIsAddLeadOpen] = useState(false);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [selectedLeadForDetail, setSelectedLeadForDetail] = useState<Lead | null>(null);
  const [activeCallingLead, setActiveCallingLead] = useState<Lead | null>(null);
  const [activeChatLeadId, setActiveChatLeadId] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const isDesktop = useIsDesktop();

  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // Tenant Settings Fetcher
  const loadSettings = useCallback(async () => {
    if (
      isSecurityLocked ||
      !mounted.current ||
      !currentUser ||
      securityContext?.mfaSetupOnly ||
      (securityContext?.isPlatformStaff && !securityContext?.impersonating) ||
      !sessionSnapshot().token
    ) {
      return;
    }
    try {
      const settings = await api.getSettings();
      if (!mounted.current) return;
      if (settings?.pipelineStages) setPipelineStages(settings.pipelineStages);
      if (settings?.customFields) setCustomFields(settings.customFields);
    } catch (err: any) {
      if (err?.status === 401 && !sessionSnapshot().token) return;
      console.error('Failed to load tenant settings:', err);
    }
  }, [isSecurityLocked, currentUser, securityContext?.mfaSetupOnly, securityContext?.isPlatformStaff, securityContext?.impersonating]);

  // Real Data Fetcher
  const loadCrmData = useCallback(async () => {
    if (
      !mounted.current ||
      !currentUser ||
      securityContext?.mfaSetupOnly ||
      (securityContext?.isPlatformStaff && !securityContext?.impersonating) ||
      !sessionSnapshot().token
    ) {
      setIsLoadingData(false);
      setIsRefreshing(false);
      return;
    }
    if (isSecurityLocked) {
      setIsLoadingData(false);
      setIsRefreshing(false);
      return;
    }
    setIsLoadingData(true);
    setDataError(null);
    setPartialLoadWarning(null);
    try {
      const [leadsRes, callsRes, messagesRes, settingsRes, ticketsRes] = await Promise.allSettled([
        fetchAllPages(({ limit, offset }) => api.getLeadsPage({ limit, offset }), { pageSize: 500, maxPages: 20 }),
        fetchAllPages(({ limit, offset }) => api.getCallsPage({ limit, offset }), { pageSize: 500, maxPages: 20 }),
        fetchAllPages(({ limit, offset }) => api.getMessagesPage({ limit, offset }), { pageSize: 500, maxPages: 20 }),
        api.getSettings(),
        fetchAllPages(({ limit, offset }) => api.getTicketsPage({ limit, offset }), { pageSize: 500, maxPages: 20 }),
      ]);
      if (!mounted.current) return;

      const settled = [
        { name: 'leads', res: leadsRes },
        { name: 'calls', res: callsRes },
        { name: 'messages', res: messagesRes },
        { name: 'settings', res: settingsRes },
        { name: 'tickets', res: ticketsRes },
      ];

      // Ignore aborted/unauthenticated transitions without clobbering state
      if (
        !sessionSnapshot().token &&
        settled.some((entry) => entry.res.status === 'rejected' && (entry.res.reason as any)?.status === 401)
      ) {
        return;
      }

      const failedNames: string[] = [];
      const truncatedNames: string[] = [];

      if (leadsRes.status === 'fulfilled') {
        setLeads(leadsRes.value.items);
        if (leadsRes.value.truncated) truncatedNames.push('leads');
      } else {
        failedNames.push('leads');
        console.error('Failed to load leads:', leadsRes.reason);
      }

      if (callsRes.status === 'fulfilled') {
        setCalls(callsRes.value.items);
        if (callsRes.value.truncated) truncatedNames.push('calls');
      } else {
        failedNames.push('calls');
        console.error('Failed to load calls:', callsRes.reason);
      }

      if (messagesRes.status === 'fulfilled') {
        setMessages(messagesRes.value.items);
        if (messagesRes.value.truncated) truncatedNames.push('messages');
      } else {
        failedNames.push('messages');
        console.error('Failed to load messages:', messagesRes.reason);
      }

      if (settingsRes.status === 'fulfilled') {
        if (settingsRes.value?.pipelineStages) setPipelineStages(settingsRes.value.pipelineStages);
        if (settingsRes.value?.customFields) setCustomFields(settingsRes.value.customFields);
      } else {
        failedNames.push('settings');
        console.error('Failed to load settings:', settingsRes.reason);
      }

      if (ticketsRes.status === 'fulfilled') {
        const activeTickets = ticketsRes.value.items.filter(
          (t: any) => t.status !== 'Resolved' && t.status !== 'Closed'
        ).length;
        setOpenTicketsCount(activeTickets);
        if (ticketsRes.value.truncated) truncatedNames.push('tickets');
      } else {
        failedNames.push('tickets');
        console.error('Failed to load tickets:', ticketsRes.reason);
      }

      if (truncatedNames.length > 0) {
        setPartialLoadWarning(
          `Showing the first 10,000 records for ${truncatedNames.join(', ')}. Use server-side search or filters to narrow large datasets.`
        );
      }

      if (failedNames.length > 0) {
        setDataError(
          `Unable to refresh ${failedNames.join(', ')}. Previously loaded records are still shown.`
        );
      } else {
        setLastSuccessfulRefreshAt(new Date().toISOString());
      }
    } catch (err: any) {
      if (err?.status === 401 && !sessionSnapshot().token) return;
      console.error('Failed to load CRM data:', err);
      setDataError(err?.message || 'Unable to load workspace records. Please try again.');
    } finally {
      setIsLoadingData(false);
      setIsRefreshing(false);
    }
  }, [isSecurityLocked, currentUser, securityContext?.mfaSetupOnly, securityContext?.isPlatformStaff, securityContext?.impersonating]);

  // Fetch when authenticated user is available and not locked
  useEffect(() => {
    if (
      currentUser &&
      !isSecurityLocked &&
      !securityContext?.mfaSetupOnly &&
      !(securityContext?.isPlatformStaff && !securityContext?.impersonating) &&
      sessionSnapshot().token
    ) {
      loadCrmData();
    }
  }, [
    currentUser,
    isSecurityLocked,
    loadCrmData,
    securityContext?.mfaSetupOnly,
    securityContext?.isPlatformStaff,
    securityContext?.impersonating,
  ]);

  // Refresh handler
  const handleRefreshAll = () => {
    if (isSecurityLocked) return;
    setIsRefreshing(true);
    loadCrmData();
  };

  // Sync a server-persisted lead into local state without firing a duplicate PUT
  const syncLeadState = (savedLead: Lead) => {
    setLeads((prev) => prev.map((l) => (l.id === savedLead.id ? savedLead : l)));
    setSelectedLeadForDetail((prev) => (prev?.id === savedLead.id ? savedLead : prev));
  };

  // Handler: Single Lead update (persisted via API with optimistic concurrency)
  const handleUpdateLead = async (updated: Lead) => {
    if (isSecurityLocked) return;
    setActionError(null);
    const previous = leads.find((l) => l.id === updated.id);
    setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    if (selectedLeadForDetail?.id === updated.id) {
      setSelectedLeadForDetail(updated);
    }
    try {
      const saved = await api.updateLead(updated.id, {
        name: updated.name,
        phone: updated.phone,
        email: updated.email,
        source: updated.source,
        stage: updated.stage,
        assignedRepId: updated.assignedRepId,
        assignedRepName: updated.assignedRepName,
        notes: updated.notes,
        industry: updated.industry,
        value: updated.value,
        callbackReminder: updated.callbackReminder,
        customFields: updated.customFields,
        version: updated.version ?? previous?.version,
        updatedAt: updated.updatedAt ?? previous?.updatedAt
      });
      syncLeadState(saved);
    } catch (err: any) {
      console.error('Failed to persist lead update:', err);
      if (previous) {
        syncLeadState(previous);
      }
      if (err?.status === 409 || err?.code === 'CONCURRENCY_CONFLICT') {
        setActionError('This lead was updated in another session. Refreshing the latest record.');
        loadCrmData();
      } else {
        setActionError(err?.message || 'Could not save lead changes. Please try again.');
      }
    }
  };

  // Handler: Bulk update leads (truthful server-side execution)
  const handleBulkUpdate = async (leadIds: string[], updates: Partial<Lead>) => {
    if (isSecurityLocked) return;
    setActionError(null);
    try {
      const result = await api.bulkUpdateLeads(leadIds, {
        stage: updates.stage,
        assignedRepId: updates.assignedRepId
      });
      if (result?.jobId) {
        await pollJobUntilDone((id) => api.getJob(id), result.jobId, { intervalMs: 750, maxAttempts: 30 });
      }
      await loadCrmData();
    } catch (err: any) {
      console.error('Failed to persist bulk update:', err);
      setActionError(err?.message || 'Bulk update could not be completed. Please try again.');
      throw err;
    }
  };

  // Handler: Start Call Logger
  const handleStartCall = (lead: Lead) => {
    if (isSecurityLocked) return;
    setActiveCallingLead(lead);
  };

  // Handler: Open Messages
  const handleOpenWhatsApp = (lead: Lead) => {
    if (isSecurityLocked) return;
    setActiveChatLeadId(lead.id);
    navigateToView('whatsapp');
  };

  // Handler: Select Lead for Detail Inspection
  const handleSelectLeadForDetail = (lead: Lead) => {
    if (isSecurityLocked) return;
    setSelectedLeadForDetail(lead);
  };

  // Track leads with real call or outbound message history for accurate uncontacted views
  const contactedLeadIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of calls) {
      if (c.leadId) set.add(c.leadId);
    }
    for (const m of messages) {
      if (m.direction === 'outbound' && m.leadId) set.add(m.leadId);
    }
    return set;
  }, [calls, messages]);

  // Count genuinely scheduled active callbacks due (overdue or due today) from real timestamps
  const callbacksDueCount = leads.filter((l) => {
    if (normalizeStageCategory(l.stage) !== 'active') return false;
    if (!l.callbackReminder) return false;
    const ms = Date.parse(l.callbackReminder);
    if (!Number.isFinite(ms)) return false;
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    return ms <= endOfToday.getTime();
  }).length;

  if (isLoading) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 px-4">
        <div role="status" aria-live="polite" className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-[#00695C] border-t-transparent rounded-full motion-safe:animate-spin" aria-hidden="true" />
          <p className="text-xs font-semibold tracking-wide uppercase text-[#475569] dark:text-[#94A3B8]">
            Loading your workspace...
          </p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <AutomationWarningBanner
          isVisible={isAutomatedBrowser}
          onDismiss={dismissAutomationWarning}
          reasons={detectionReasons}
        />
        <DevToolsWarningOverlay
          isOpen={isSecurityLocked}
        />
        <LoginModal />
      </>
    );
  }

  if (securityContext?.mfaSetupOnly) {
    return (
      <div className="min-h-[100dvh] p-6 bg-slate-50 dark:bg-slate-950">
        <DevToolsWarningOverlay isOpen={isSecurityLocked} />
        <h1 className="text-xl font-semibold mb-4">Authenticator setup required</h1>
        <AccountSecurity key={currentUser.id} setupOnly />
        <button type="button" className="mt-4 underline" onClick={() => void logout()}>
          Sign out
        </button>
      </div>
    );
  }

  const hasAccessToCurrentView = canAccessView(currentView, securityContext, can, effectiveAccess);
  const isInternalSplitPaneView =
    Boolean(selectedLeadForDetail) ||
    (!isNotFoundRoute &&
      hasAccessToCurrentView &&
      (currentView === 'leads' || currentView === 'whatsapp' || currentView === 'activity'));

  return (
    <div
      className="flex h-[100dvh] w-full overflow-hidden bg-[#F7F9F8] dark:bg-[#101513] font-body text-[#18211F] dark:text-[#F1F5F3] antialiased selection:bg-[#00695C] selection:text-white relative"
    >
      {/* WCAG 2.4.1 Skip Navigation Link */}
      <a href="#main-content" className="skip-to-main">
        Skip to main content
      </a>

      {/* Polite Screen-Reader Route Announcement */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {routeAnnouncement}
      </div>

      {/* DevTools Deterrence Full-Screen Opaque Security Lock Screen */}
      <DevToolsWarningOverlay isOpen={isSecurityLocked} />

      {/* Main CRM Application Content: Inert and obscured when SECURITY_LOCKED */}
      <div
        className="flex h-full w-full overflow-hidden"
        inert={isSecurityLocked ? true : undefined}
        aria-hidden={isSecurityLocked ? true : undefined}
      >
        {/* Collapsible Left Sidebar */}
        <Sidebar
          currentView={isNotFoundRoute ? '' : currentView}
          onViewChange={(view) => navigateToView(view)}
          isOpenMobile={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          callbacksDueCount={callbacksDueCount}
          openTicketsCount={openTicketsCount}
          leadsCount={leads.length}
        />

        {/* Main Content Viewport */}
        <div className="flex flex-col flex-1 h-full min-w-0 overflow-hidden">
          {/* Client-Side Automation Heuristic Warning Banner */}
          <AutomationWarningBanner
            isVisible={isAutomatedBrowser}
            onDismiss={dismissAutomationWarning}
            reasons={detectionReasons}
          />

          {/* Fixed Top Bar */}
          <TopBar
            searchQuery={searchQuery}
            onSearchChange={handleGlobalSearchChange}
            onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
            onOpenAddLead={() => setIsAddLeadOpen(true)}
            onOpenBulkImport={() => setIsBulkImportOpen(true)}
            onQuickCall={() => {
              if (leads.length > 0 && hasCapability('useCommunication')) handleStartCall(leads[0]);
            }}
            onRefreshData={handleRefreshAll}
            onOpenSupport={() => navigateToView('support')}
            isRefreshing={isRefreshing}
            hideRefreshButton={currentView === 'dashboard'}
            canQuickCall={leads.length > 0 && hasCapability('useCommunication')}
          />

          <ImpersonationBanner />

          {actionError && (
            <div
              role="alert"
              aria-live="assertive"
              className="mx-3 sm:mx-6 mt-2 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2 shrink-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-700 dark:text-rose-300 shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">{actionError}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                aria-label="Dismiss error message"
                className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* View Router: single unified scroll container for document views (UX-005), split-pane lock only where child panes scroll */}
          <main
            id="main-content"
            tabIndex={-1}
            className={`flex-1 min-h-0 relative flex flex-col focus:outline-none ${
              isInternalSplitPaneView ? 'overflow-hidden' : 'overflow-y-auto'
            }`}
          >
            {selectedLeadForDetail ? (
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center p-6">
                    <LoadingState label="Loading lead details..." />
                  </div>
                }
              >
                <LeadProfileView
                  leadId={selectedLeadForDetail.id}
                  initialLead={selectedLeadForDetail}
                  users={users}
                  pipelineStages={pipelineStages}
                  customFields={customFields}
                  onBack={() => setSelectedLeadForDetail(null)}
                  onStartCall={handleStartCall}
                  onOpenWhatsApp={handleOpenWhatsApp}
                  onUpdateLead={syncLeadState}
                />
              </Suspense>
            ) : isNotFoundRoute ? (
              <div className="flex-1 flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-2xl p-6 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#CCE8E1] dark:bg-[#004F46] text-[#00695C] dark:text-[#80D5C4] flex items-center justify-center mx-auto">
                    <Compass className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <h1 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                    Page not found
                  </h1>
                  <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                    The requested path <code className="font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{unknownPath}</code> does not match an active workspace view.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => navigateToView(defaultView)}
                      className="min-h-[44px] px-5 py-2 rounded-full bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold transition-colors"
                    >
                      Go to Workspace Home
                    </button>
                  </div>
                </div>
              </div>
            ) : !hasAccessToCurrentView ? (
              <div className="flex-1 flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-2xl p-6 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 flex items-center justify-center mx-auto">
                    <ShieldAlert className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <h1 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                    Access restricted
                  </h1>
                  <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                    You do not have permission to perform this action or view this section. Contact your administrator if access is required.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => navigateToView(defaultView)}
                      className="min-h-[44px] px-5 py-2 rounded-full bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold transition-colors"
                    >
                      Go to My Workspace
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center p-6">
                    <LoadingState label="Loading workspace view..." />
                  </div>
                }
              >
                {/* SCREEN 1: Leads List View (eager primary view) */}
                {currentView === 'leads' && (
                  <LeadsListView
                    leads={leads}
                    users={users}
                    pipelineStages={pipelineStages}
                    contactedLeadIds={contactedLeadIds}
                    partialLoadWarning={partialLoadWarning}
                    initialStageFilter={leadStageFilter}
                    initialSpecialFilter={leadSpecialFilter}
                    onClearSpecialFilter={() => setLeadSpecialFilter('all')}
                    externalSearchQuery={debouncedSearchQuery}
                    isLoading={isLoadingData}
                    isRefreshing={isRefreshing}
                    error={dataError}
                    onRefresh={handleRefreshAll}
                    onUpdateLead={handleUpdateLead}
                    onBulkUpdate={handleBulkUpdate}
                    onInitiateCall={handleStartCall}
                    onOpenChat={handleOpenWhatsApp}
                    onSelectLead={handleSelectLeadForDetail}
                    onOpenAddLead={() => setIsAddLeadOpen(true)}
                    onOpenImport={() => setIsBulkImportOpen(true)}
                  />
                )}

                {/* SCREEN 2: Enterprise Operations Dashboard (UX-005: direct child of scrolling #main-content) */}
                {currentView === 'dashboard' && (
                  <div className="w-full shrink-0">
                    <DashboardView
                      leads={leads}
                      calls={calls}
                      messages={messages}
                      pipelineStages={pipelineStages}
                      isLoading={isLoadingData}
                      isRefreshing={isRefreshing}
                      error={dataError}
                      lastSuccessfulRefreshAt={lastSuccessfulRefreshAt}
                      onRefresh={handleRefreshAll}
                      onNavigateToLeadsFilter={(filterName) => {
                        setLeadSpecialFilter('all');
                        setLeadStageFilter(filterName === 'All' ? 'all' : filterName);
                        navigateToView('leads');
                      }}
                      onNavigateToLeadsPreset={(preset) => {
                        setLeadStageFilter('all');
                        setLeadSpecialFilter(preset);
                        navigateToView('leads');
                      }}
                      onNavigateToStage={(stage) => {
                        setLeadSpecialFilter('all');
                        setLeadStageFilter(stage);
                        navigateToView('leads');
                      }}
                      onNavigateToCalls={() => navigateToView('calls')}
                      onNavigateToMessages={() => navigateToView('whatsapp')}
                      onNavigateToCompliance={() => navigateToView('compliance')}
                      onNavigateToSupport={() => navigateToView('support')}
                      onNavigateToReports={() => navigateToView('reports')}
                      onNavigateToLoanProducts={() => navigateToView('loan-products')}
                      onNavigateToSettings={() => navigateToView('settings')}
                      onNavigateToActivity={() => navigateToView('activity')}
                      onSelectLead={handleSelectLeadForDetail}
                      onStartCall={handleStartCall}
                    />
                  </div>
                )}

                {/* SCREEN 3: Leaderboard (Live Data) */}
                {currentView === 'leaderboard' && (
                  <LeaderboardView
                    users={users}
                    leads={leads}
                    calls={calls}
                    messages={messages}
                  />
                )}

                {/* SCREEN 4: Getting Started */}
                {currentView === 'home' && (
                  <GettingStartedView
                    onNavigateToLeads={() => navigateToView('leads')}
                    onNavigateToDashboard={() => navigateToView('dashboard')}
                    onNavigateToLeaderboard={() => navigateToView('leaderboard')}
                    onNavigateToSettings={() => navigateToView('settings')}
                    onNavigateToSupport={() => navigateToView('support')}
                    onNavigateToLoanProducts={() => navigateToView('loan-products')}
                    onNavigateToCompliance={() => navigateToView('compliance')}
                    onOpenBulkImport={() => setIsBulkImportOpen(true)}
                    leadsCount={leads.length}
                    callsCount={calls.length}
                    customFields={customFields}
                    pipelineStages={pipelineStages}
                    canImportLeads={can('leads:import') || can('REASSIGN')}
                    canManageSettings={can('MANAGE_POLICY') || can('MANAGE_USERS')}
                    canViewLoanProducts={true}
                  />
                )}

                {/* Supplementary CRM Views */}
                {currentView === 'pipeline' && (
                  <div className="p-3 sm:p-4 lg:p-6 w-full shrink-0">
                    <KanbanBoard
                      leads={leads}
                      users={users}
                      pipelineStages={pipelineStages}
                      onUpdateStage={(leadId, stage) => {
                        const target = leads.find((l) => l.id === leadId);
                        if (!target) return;
                        handleUpdateLead({ ...target, stage });
                      }}
                      onSelectLead={(lead) => setSelectedLeadForDetail(lead)}
                      onOpenDetail={(lead) => setSelectedLeadForDetail(lead)}
                      onStartCall={handleStartCall}
                      onOpenWhatsApp={handleOpenWhatsApp}
                      onAssignRep={(leadId, repId) => {
                        const target = leads.find((l) => l.id === leadId);
                        const rep = users.find((u) => u.id === repId);
                        if (target && rep) {
                          handleUpdateLead({ ...target, assignedRepId: rep.id, assignedRepName: rep.name });
                        }
                      }}
                      onOpenAddLead={() => setIsAddLeadOpen(true)}
                      onOpenBulkImport={() => setIsBulkImportOpen(true)}
                      onBulkUpdate={(ids, updates) => handleBulkUpdate(ids, updates)}
                    />
                  </div>
                )}

                {currentView === 'calls' && (
                  <div className="p-3 sm:p-4 lg:p-6 w-full shrink-0">
                    <CallsView
                      calls={calls}
                      leads={leads}
                      users={users}
                      onStartCall={handleStartCall}
                      onOpenWhatsApp={handleOpenWhatsApp}
                      onOpenDetail={(lead) => setSelectedLeadForDetail(lead)}
                    />
                  </div>
                )}

                {currentView === 'whatsapp' && (
                  <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                    <WhatsAppView
                      leads={leads}
                      selectedLeadId={activeChatLeadId}
                      onSelectLead={setActiveChatLeadId}
                      onStartCall={handleStartCall}
                      onOpenDetail={(lead) => setSelectedLeadForDetail(lead)}
                    />
                  </div>
                )}

                {currentView === 'support' && (
                  <div className="p-3 sm:p-4 lg:p-6 w-full shrink-0">
                    <SupportView
                      leads={leads}
                      users={users}
                      onOpenTicketsCountChange={setOpenTicketsCount}
                    />
                  </div>
                )}

                {currentView === 'compliance' && (
                  <div className="p-3 sm:p-4 lg:p-6 w-full shrink-0">
                    <TrustComplianceView
                      leads={leads}
                      calls={calls}
                      canManageRules={can('compliance:manage') || can('MANAGE_COMPLIANCE_RULES')}
                    />
                  </div>
                )}

                {currentView === 'activity' && (
                  <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                    <ActivityLogsView />
                  </div>
                )}

                {currentView === 'settings' && (
                  <div className="p-3 sm:p-4 lg:p-6 w-full shrink-0">
                    <SettingsView onDataReset={handleRefreshAll} onSettingsUpdated={loadSettings} />
                  </div>
                )}

                {currentView === 'reports' && (
                  <div className="p-3 sm:p-4 lg:p-6 w-full shrink-0">
                    <ReportsView />
                  </div>
                )}

                {currentView === 'loan-products' && (
                  <div className="p-3 sm:p-4 lg:p-6 w-full shrink-0">
                    <LoanProductsView />
                  </div>
                )}

                {currentView === 'platform' && (
                  <div className="p-3 sm:p-4 lg:p-6 w-full shrink-0">
                    <PlatformDashboardView />
                  </div>
                )}
              </Suspense>
            )}
          </main>

          {/* Mobile & Tablet Bottom Navigation Bar */}
          {!isDesktop && (
            <BottomNavBar
              currentView={isNotFoundRoute ? '' : currentView}
              onViewChange={(view) => navigateToView(view)}
              onAddLead={() => setIsAddLeadOpen(true)}
            />
          )}
        </div>

        {/* Modals (lazy-loaded on first open) */}
        <Suspense fallback={null}>
          {isAddLeadOpen && (
            <AddLeadModal
              isOpen={isAddLeadOpen}
              onClose={() => setIsAddLeadOpen(false)}
              onSubmit={async (leadPayload) => {
                const created = await api.createLead(leadPayload);
                setLeads((prev) => [created, ...prev]);
              }}
              users={users}
              pipelineStages={pipelineStages}
              customFields={customFields}
            />
          )}

          {isBulkImportOpen && (
            <BulkImportModal
              isOpen={isBulkImportOpen}
              onClose={() => setIsBulkImportOpen(false)}
              onImportComplete={() => {
                loadCrmData();
              }}
              users={users}
            />
          )}

          {activeCallingLead && (
            <CallConsoleModal
              isOpen={Boolean(activeCallingLead)}
              lead={activeCallingLead}
              currentUser={currentUser}
              onClose={() => setActiveCallingLead(null)}
              onCallLogged={async (callData) => {
                const saved = await api.logCall({
                  leadId: callData.leadId,
                  duration: callData.duration,
                  outcome: callData.outcome,
                  notes: callData.notes,
                  callbackReminder: callData.callbackReminder
                });
                const persistedCall = saved.call || (saved as unknown as Call);
                if (persistedCall && persistedCall.id) {
                  setCalls((prev) => [persistedCall, ...prev]);
                }
                if (saved.lead) {
                  syncLeadState(saved.lead);
                }
              }}
            />
          )}
        </Suspense>
      </div>
    </div>
  );
};

// Remount every workspace on authenticated identity, tenant, or impersonation changes.
// Old tenant data and pending component state cannot render in the new workspace.
const SessionWorkspace: React.FC = () => {
  const { currentUser, securityContext } = useAuth();
  const key = currentUser
    ? JSON.stringify([
        currentUser.id,
        securityContext?.sessionId ?? '',
        securityContext?.tenantId ?? '',
        !!securityContext?.impersonating,
        !!securityContext?.mfaSetupOnly
      ])
    : 'anonymous';
  return <AppContent key={key} />;
};

export const App: React.FC = () => {
  const auth = React.useContext(AuthContext);
  const theme = React.useContext(ThemeContext);

  let content = <SessionWorkspace />;
  if (!auth) {
    content = <AuthProvider>{content}</AuthProvider>;
  }
  if (!theme) {
    content = <ThemeProvider>{content}</ThemeProvider>;
  }

  return content;
};

export default App;
