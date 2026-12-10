import { AccountSecurity } from './components/auth/AccountSecurity';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { BottomNavBar } from './components/layout/BottomNavBar';
import { LeadsListView } from './components/leads/LeadsListView';
import { DashboardView } from './components/dashboard/DashboardView';
import { LeaderboardView } from './components/leaderboard/LeaderboardView';
import { GettingStartedView } from './components/home/GettingStartedView';
import { ReportsView } from './components/reports/ReportsView';
import { KanbanBoard } from './components/pipeline/KanbanBoard';
import { AddLeadModal } from './components/pipeline/AddLeadModal';
import { BulkImportModal } from './components/pipeline/BulkImportModal';
import { LeadProfileView } from './components/leads/LeadProfileView';
import { CallConsoleModal } from './components/calling/CallConsoleModal';
import { CallsView } from './components/calling/CallsView';
import { WhatsAppView } from './components/whatsapp/WhatsAppView';
import { SupportView } from './components/support/SupportView';
import { SettingsView } from './components/settings/SettingsView';
import { TrustComplianceView } from './components/compliance/TrustComplianceView';
import { ActivityLogsView } from './components/audit/ActivityLogsView';
import { LoanProductsView } from './components/loanProducts/LoanProductsView';
import { LoginModal } from './components/auth/LoginModal';
import { Plus, AlertCircle, X } from 'lucide-react';
import { Lead, Call, Message, LeadStage, CustomField, PipelineStageConfig } from './types';
import { useAuth, AuthProvider, AuthContext } from './context/AuthContext';
import { ThemeProvider, ThemeContext } from './context/ThemeContext';
import { api, setAppSecurityLocked } from './services/api';
import { useIsDesktop } from './utils/useBreakpoint';
import { useDevToolsDeterrence } from './utils/deterrence';
import { useAutomationDetection } from './utils/automationDetection';
import {
  DevToolsWarningOverlay,
  AutomationWarningBanner
} from './components/common/SecurityDeterrenceComponents';
import { ImpersonationBanner } from './components/common/ImpersonationBanner';

// ============================================================================
// SECURITY & UX DETERRENCE FEATURE FLAGS
// ============================================================================
export const ENABLE_DEVTOOLS_DETERRENCE = true;
export const ENABLE_AUTOMATION_DETECTION = true;

const AppContent: React.FC<{ key?: string }> = () => {
  const { currentUser, users, isLoading, logout, securityContext } = useAuth();

  // Feature 1 & 2 Security Deterrence Hooks
  const { isSecurityLocked, lockState } = useDevToolsDeterrence(ENABLE_DEVTOOLS_DETERRENCE, {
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

  // Navigation state: defaults to 'leads'
  const [currentView, setCurrentView] = useState<string>('leads');

  // Real CRM State from backend APIs
  const [leads, setLeads] = useState<Lead[]>([]);
  const [calls, setCalls] = useState<Call[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [pipelineStages, setPipelineStages] = useState<PipelineStageConfig[]>([]);
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Global Search state
  const [searchQuery, setSearchQuery] = useState<string>('');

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
    if (isSecurityLocked || !mounted.current || !currentUser) return;
    try {
      const settings = await api.getSettings();
      if (!mounted.current) return;
      if (settings?.pipelineStages) setPipelineStages(settings.pipelineStages);
      if (settings?.customFields) setCustomFields(settings.customFields);
    } catch (err) {
      console.error('Failed to load tenant settings:', err);
    }
  }, [isSecurityLocked, currentUser]);

  // Real Data Fetcher
  const loadCrmData = useCallback(async () => {
    if (!mounted.current || !currentUser) return;
    if (isSecurityLocked) {
      setIsLoadingData(false);
      setIsRefreshing(false);
      return;
    }
    setIsLoadingData(true);
    setDataError(null);
    try {
      const [fetchedLeads, fetchedCalls, fetchedMessages, fetchedSettings] = await Promise.all([
        api.getLeads().catch(() => []),
        api.getCalls().catch(() => []),
        api.getMessages().catch(() => []),
        api.getSettings().catch(() => null)
      ]);
      if (!mounted.current) return;
      setLeads(fetchedLeads);
      setCalls(fetchedCalls);
      setMessages(fetchedMessages || []);
      if (fetchedSettings?.pipelineStages) setPipelineStages(fetchedSettings.pipelineStages);
      if (fetchedSettings?.customFields) setCustomFields(fetchedSettings.customFields);
    } catch (err: any) {
      console.error('Failed to load CRM data:', err);
      setDataError(err?.message || 'Failed to fetch CRM records from database');
    } finally {
      setIsLoadingData(false);
      setIsRefreshing(false);
    }
  }, [isSecurityLocked, currentUser]);

  // Fetch when authenticated user is available and not locked
  useEffect(() => {
    if (currentUser && !isSecurityLocked && !securityContext?.mfaSetupOnly) {
      loadCrmData();
    }
  }, [currentUser, isSecurityLocked, loadCrmData, securityContext?.mfaSetupOnly]);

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
        setActionError('Lead was modified in another session. Refreshing latest record...');
        loadCrmData();
      } else {
        setActionError(err?.message || 'Failed to persist lead update.');
      }
    }
  };

  // Handler: Bulk update leads (truthful server-side execution — no silent optimistic lie)
  const handleBulkUpdate = async (leadIds: string[], updates: Partial<Lead>) => {
    if (isSecurityLocked) return;
    setActionError(null);
    try {
      const result = await api.bulkUpdateLeads(leadIds, {
        stage: updates.stage,
        assignedRepId: updates.assignedRepId
      });
      if (result?.jobId) {
        // Refresh once background worker settles if available
        setTimeout(() => loadCrmData(), 1500);
      } else {
        await loadCrmData();
      }
    } catch (err: any) {
      console.error('Failed to persist bulk update:', err);
      setActionError(err?.message || 'Bulk update could not be queued.');
      throw err;
    }
  };

  // Handler: Start Call simulation
  const handleStartCall = (lead: Lead) => {
    if (isSecurityLocked) return;
    setActiveCallingLead(lead);
  };

  // Handler: Open WhatsApp Chat
  const handleOpenWhatsApp = (lead: Lead) => {
    if (isSecurityLocked) return;
    setActiveChatLeadId(lead.id);
    setCurrentView('whatsapp');
  };

  // Handler: Select Lead for Detail Inspection Modal
  const handleSelectLeadForDetail = (lead: Lead) => {
    if (isSecurityLocked) return;
    setSelectedLeadForDetail(lead);
  };

  // Count callbacks due from real data
  const callbacksDueCount = leads.filter(
    (l) => l.callbackReminder || l.stage === 'Follow-up'
  ).length;

  if (isLoading) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 px-4">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-[#2E6E5C] border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-semibold tracking-wide uppercase text-slate-500 dark:text-slate-400">
            Initializing DialPulse Security Context...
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

  if (securityContext?.mfaSetupOnly) return <div className="min-h-[100dvh] p-6 bg-slate-50 dark:bg-slate-950"><DevToolsWarningOverlay isOpen={isSecurityLocked} /><h1 className="text-xl font-semibold mb-4">Authenticator setup required</h1><AccountSecurity key={currentUser.id} setupOnly /><button className="mt-4 underline" onClick={() => void logout()}>Sign out</button></div>;

  return (
    <div
      className="flex h-[100dvh] w-full overflow-hidden bg-[#F8FAF9] dark:bg-[#111514] font-body text-[#0F172A] dark:text-[#F1F5F9] antialiased selection:bg-[#00695C] selection:text-white relative"
    >
      {/* DevTools Deterrence Full-Screen Opaque Security Lock Screen */}
      <DevToolsWarningOverlay
        isOpen={isSecurityLocked}
      />

      {/* Main CRM Application Content: Inert and obscured when SECURITY_LOCKED */}
      <div
        className="flex h-full w-full overflow-hidden"
        inert={isSecurityLocked ? true : undefined}
        aria-hidden={isSecurityLocked ? true : undefined}
      >
        {/* Icon-only Collapsible Left Sidebar */}
        <Sidebar
          currentView={currentView}
          onViewChange={(view) => {
            if (!isSecurityLocked) {
              setSelectedLeadForDetail(null);
              setCurrentView(view);
            }
          }}
          isOpenMobile={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          callbacksDueCount={callbacksDueCount}
          openTicketsCount={1}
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
          onSearchChange={setSearchQuery}
          onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
          onOpenAddLead={() => setIsAddLeadOpen(true)}
          onOpenBulkImport={() => setIsBulkImportOpen(true)}
          onQuickCall={() => {
            if (leads.length > 0) handleStartCall(leads[0]);
          }}
          onRefreshData={handleRefreshAll}
          isRefreshing={isRefreshing}
        />

        <AccountSecurity key={currentUser.id} />
        <ImpersonationBanner />

        {actionError && (
          <div className="mx-3 sm:mx-6 mt-2 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span className="truncate font-medium">{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-900 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* View Router */}
        <main className="flex-1 min-h-0 overflow-hidden relative flex flex-col">
          {selectedLeadForDetail ? (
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
          ) : (
            <>
              {/* SCREEN 1: Leads List View */}
          {currentView === 'leads' && (
            <LeadsListView
              leads={leads}
              users={users}
              pipelineStages={pipelineStages}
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

          {/* SCREEN 2: Dashboard (Home/Reporting View) */}
          {currentView === 'dashboard' && (
            <DashboardView
              leads={leads}
              calls={calls}
              messages={messages}
              isLoading={isLoadingData}
              isRefreshing={isRefreshing}
              error={dataError}
              onRefresh={handleRefreshAll}
              onNavigateToLeadsFilter={(filterName) => {
                setCurrentView('leads');
              }}
              onNavigateToStage={(stage) => {
                setCurrentView('leads');
              }}
              onNavigateToCalls={() => {
                setCurrentView('calls');
              }}
              onOpenAddLead={() => setIsAddLeadOpen(true)}
              onSelectLead={handleSelectLeadForDetail}
              onStartCall={handleStartCall}
            />
          )}

          {/* SCREEN 3: Leaderboard */}
          {currentView === 'leaderboard' && <LeaderboardView />}

          {/* SCREEN 4: Home / Getting Started */}
          {currentView === 'home' && (
            <GettingStartedView
              onNavigateToLeads={() => setCurrentView('leads')}
              onNavigateToDashboard={() => setCurrentView('dashboard')}
              onNavigateToLeaderboard={() => setCurrentView('leaderboard')}
            />
          )}

          {/* Supplementary CRM Views */}
          {currentView === 'pipeline' && (
            <div className="p-3 sm:p-4 lg:p-6 flex-1 min-h-0 overflow-y-auto">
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
            <div className="p-3 sm:p-4 lg:p-6 flex-1 min-h-0 overflow-y-auto">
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
            <div className="p-3 sm:p-4 lg:p-6 flex-1 min-h-0 overflow-y-auto">
              <SupportView leads={leads} users={users} />
            </div>
          )}

          {currentView === 'compliance' && (
            <div className="p-3 sm:p-4 lg:p-6 flex-1 min-h-0 overflow-y-auto">
              <TrustComplianceView />
            </div>
          )}

          {currentView === 'activity' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <ActivityLogsView />
            </div>
          )}

          {currentView === 'settings' && (
            <div className="p-3 sm:p-4 lg:p-6 flex-1 min-h-0 overflow-y-auto">
              <SettingsView onDataReset={handleRefreshAll} onSettingsUpdated={loadSettings} />
            </div>
          )}

          {currentView === 'reports' && (
            <div className="p-3 sm:p-4 lg:p-6 flex-1 min-h-0 overflow-y-auto">
              <ReportsView />
            </div>
          )}

          {currentView === 'loan-products' && (
            <div className="p-3 sm:p-4 lg:p-6 flex-1 min-h-0 overflow-y-auto">
              <LoanProductsView />
            </div>
          )}
            </>
          )}
        </main>

        {/* Mobile & Tablet Bottom Navigation Bar */}
        {!isDesktop && (
          <BottomNavBar
            currentView={currentView}
            onViewChange={(view) => {
              setSelectedLeadForDetail(null);
              setCurrentView(view);
            }}
            onAddLead={() => setIsAddLeadOpen(true)}
          />
        )}
      </div>

      {/* Modals */}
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

      <BulkImportModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        onImportComplete={() => {
          loadCrmData();
        }}
        users={users}
      />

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

      </div>
    </div>
  );
};

// Remount every workspace on authenticated identity/session changes. Old
// tenant data and pending component state cannot render in the new workspace.
const SessionWorkspace: React.FC = () => {
  const { currentUser, securityContext } = useAuth();
  const key = currentUser ? JSON.stringify([currentUser.id, securityContext?.sessionId ?? '', !!securityContext?.mfaSetupOnly]) : 'anonymous';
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
