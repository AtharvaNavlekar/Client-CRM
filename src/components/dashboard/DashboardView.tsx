import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Info,
  Landmark,
  Layers,
  Phone,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Table2,
  BarChart2,
  Users,
  Activity,
  FileBarChart2,
  LifeBuoy,
} from 'lucide-react';
import { Call, Lead, Message, PipelineStageConfig } from '../../types';
import { api } from '../../services/api';
import { sessionSnapshot } from '../../services/browserSession';
import { useAuth, usePolicy } from '../../context/AuthContext';
import type { LeadSpecialFilterPreset } from '../leads/LeadsListView';
import {
  DASHBOARD_PERIOD_OPTIONS,
  DashboardActionItem,
  DashboardPeriodId,
  DashboardSummaryResponse,
  MAX_CUSTOM_RANGE_DAYS,
  MetricComparison,
  computeDashboardSummary,
  formatDurationCompact,
  formatInrCompact,
  parseCustomDateYmd,
  resolveDashboardPeriod,
} from '../../utils/dashboardMetrics';

export interface DashboardViewProps {
  leads: Lead[];
  calls: Call[];
  messages: Message[];
  pipelineStages?: PipelineStageConfig[];
  isLoading?: boolean;
  isRefreshing?: boolean;
  error?: string | null;
  lastSuccessfulRefreshAt?: string | null;
  onRefresh?: () => void;
  onNavigateToLeadsFilter?: (filter: string) => void;
  onNavigateToLeadsPreset?: (preset: LeadSpecialFilterPreset) => void;
  onNavigateToStage?: (stage: string) => void;
  onNavigateToCalls?: () => void;
  onNavigateToMessages?: () => void;
  onNavigateToCompliance?: () => void;
  onNavigateToSupport?: () => void;
  onNavigateToReports?: () => void;
  onNavigateToLoanProducts?: () => void;
  onNavigateToSettings?: () => void;
  onNavigateToActivity?: () => void;
  onSelectLead?: (lead: Lead) => void;
  onStartCall?: (lead: Lead) => void;
}

const ROLE_DISPLAY: Record<string, { title: string; subtitle: string; badge: string }> = {
  owner: {
    title: 'Executive Overview',
    subtitle: 'Company-wide pipeline exposure, follow-up risk, team output, and governance health.',
    badge: 'Owner',
  },
  cto: {
    title: 'System Overview',
    subtitle: 'Workspace configuration readiness, governance guardrails, integration status, and technical escalations.',
    badge: 'CTO',
  },
  it: {
    title: 'IT Operations Overview',
    subtitle: 'User provisioning readiness, technical support tickets, and system audit visibility.',
    badge: 'IT Admin',
  },
  tl_head: {
    title: 'Managed Teams Overview',
    subtitle: 'Cross-team workload balance, exception queue, and sales execution across supervised teams.',
    badge: 'Manager',
  },
  tl: {
    title: 'Team Overview',
    subtitle: 'Branch follow-up priorities, active pipeline stages, and team execution.',
    badge: 'Team Leader',
  },
  telecaller: {
    title: 'My Work',
    subtitle: 'Who to call next, due follow-ups, active customers, and your daily calling progress.',
    badge: 'Telecaller',
  },
};

function formatDateTimeShort(iso: string | null | undefined, timezone: string): string {
  if (!iso) return 'Not scheduled';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Not scheduled';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}

function formatTimeOnly(iso: string | null | undefined, timezone: string): string {
  if (!iso) return 'Not yet synced';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Not yet synced';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleTimeString('en-IN');
  }
}

function ComparisonLabel({ comparison }: { comparison: MetricComparison }) {
  if (comparison.status === 'comparable' && comparison.percentChange !== null) {
    const positive = comparison.percentChange > 0;
    const negative = comparison.percentChange < 0;
    return (
      <span
        className={`text-[11px] font-medium tabular-nums ${
          positive
            ? 'text-emerald-700 dark:text-emerald-300'
            : negative
            ? 'text-rose-700 dark:text-rose-300'
            : 'text-[#475569] dark:text-[#94A3B8]'
        }`}
      >
        {comparison.label}
      </span>
    );
  }
  return (
    <span className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
      {comparison.label}
    </span>
  );
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  leads,
  calls,
  messages,
  pipelineStages = [],
  isLoading = false,
  isRefreshing = false,
  error = null,
  lastSuccessfulRefreshAt = null,
  onRefresh,
  onNavigateToLeadsFilter,
  onNavigateToLeadsPreset,
  onNavigateToStage,
  onNavigateToCalls,
  onNavigateToMessages,
  onNavigateToCompliance,
  onNavigateToSupport,
  onNavigateToReports,
  onNavigateToLoanProducts,
  onNavigateToSettings,
  onNavigateToActivity,
  onSelectLead,
  onStartCall,
}) => {
  const { currentUser, users, securityContext, effectiveAccess } = useAuth();
  const { can, hasCapability, hasModule } = usePolicy();

  const [period, setPeriod] = useState<DashboardPeriodId>('this_month');
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date(Date.now() - 13 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [appliedCustomRange, setAppliedCustomRange] = useState<{ start: string; end: string } | null>(null);
  const [customRangeError, setCustomRangeError] = useState<string | null>(null);

  const [summary, setSummary] = useState<DashboardSummaryResponse | null>(null);
  const [isSummaryLoading, setIsSummaryLoading] = useState<boolean>(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [lastSummarySyncedAt, setLastSummarySyncedAt] = useState<string | null>(null);
  const [refreshAnnouncement, setRefreshAnnouncement] = useState<string>('');

  // Contextual active loan products quick-reference for Telecaller "My Work"
  const [showQuickProducts, setShowQuickProducts] = useState<boolean>(false);
  const [quickProducts, setQuickProducts] = useState<any[]>([]);
  const [isLoadingQuickProducts, setIsLoadingQuickProducts] = useState<boolean>(false);

  // UI view toggles
  const [actionFilter, setActionFilter] = useState<'all' | DashboardActionItem['kind']>('all');
  const [showAllActions, setShowAllActions] = useState<boolean>(false);
  const [pipelineDisplayMode, setPipelineDisplayMode] = useState<'visual' | 'table'>('visual');
  const [trendDisplayMode, setTrendDisplayMode] = useState<'visual' | 'table'>('visual');
  const [scheduleTab, setScheduleTab] = useState<'overdue' | 'due_today' | 'upcoming'>('overdue');

  const summaryRequestIdRef = useRef(0);

  const canFetchDashboardSummary = Boolean(
    currentUser &&
      !securityContext?.mfaSetupOnly &&
      !(securityContext?.isPlatformStaff && !securityContext?.impersonating) &&
      sessionSnapshot().token
  );

  const fetchDashboardSummary = useCallback(
    async (
      targetPeriod: DashboardPeriodId,
      customRange?: { start: string; end: string } | null,
      announce = false,
      signal?: AbortSignal
    ) => {
      const snap = sessionSnapshot();
      if (
        !currentUser ||
        securityContext?.mfaSetupOnly ||
        (securityContext?.isPlatformStaff && !securityContext?.impersonating) ||
        !snap.token
      ) {
        setIsSummaryLoading(false);
        return;
      }

      const requestId = ++summaryRequestIdRef.current;
      setIsSummaryLoading(true);
      setSummaryError(null);
      try {
        const res = await api.getDashboardSummary(
          {
            period: targetPeriod,
            ...(targetPeriod === 'custom' && customRange
              ? { startDate: customRange.start, endDate: customRange.end }
              : {}),
          },
          signal
        );
        if (signal?.aborted || summaryRequestIdRef.current !== requestId) return;
        setSummary(res);
        setLastSummarySyncedAt(res.generatedAt || new Date().toISOString());
        if (announce) {
          setRefreshAnnouncement('Dashboard metrics refreshed.');
        }
      } catch (err: any) {
        if (signal?.aborted || err?.name === 'AbortError' || summaryRequestIdRef.current !== requestId) return;
        // Silently ignore auth-transition aborts when session has just been cleared
        if (err?.status === 401 && !sessionSnapshot().token) {
          setIsSummaryLoading(false);
          return;
        }
        setSummaryError(err?.message || 'Unable to load dashboard summary. Please retry.');
        if (announce) {
          setRefreshAnnouncement('Dashboard refresh failed.');
        }
      } finally {
        if (!signal?.aborted && summaryRequestIdRef.current === requestId) {
          setIsSummaryLoading(false);
        }
      }
    },
    [currentUser, securityContext?.mfaSetupOnly, securityContext?.isPlatformStaff, securityContext?.impersonating]
  );

  useEffect(() => {
    if (!canFetchDashboardSummary) {
      setIsSummaryLoading(false);
      return;
    }
    const controller = new AbortController();
    if (period === 'custom') {
      if (appliedCustomRange) {
        void fetchDashboardSummary('custom', appliedCustomRange, false, controller.signal);
      }
      return () => {
        controller.abort();
        summaryRequestIdRef.current += 1;
      };
    }
    void fetchDashboardSummary(period, null, false, controller.signal);
    return () => {
      controller.abort();
      summaryRequestIdRef.current += 1;
    };
  }, [canFetchDashboardSummary, period, appliedCustomRange, fetchDashboardSummary]);

  // Select the most relevant follow-up tab automatically when summary updates
  useEffect(() => {
    if (!summary) return;
    if (summary.snapshots.followUps.overdueCount > 0) {
      setScheduleTab('overdue');
    } else if (summary.snapshots.followUps.dueTodayCount > 0) {
      setScheduleTab('due_today');
    } else {
      setScheduleTab('upcoming');
    }
  }, [summary?.generatedAt]);

  const handleApplyCustomRange = (e: React.FormEvent) => {
    e.preventDefault();
    setCustomRangeError(null);
    const parsedStart = parseCustomDateYmd(customStartDate);
    const parsedEnd = parseCustomDateYmd(customEndDate);
    if (!parsedStart || !parsedEnd) {
      setCustomRangeError('Enter valid start and end dates in YYYY-MM-DD format.');
      return;
    }
    const startMs = Date.UTC(parsedStart.year, parsedStart.month - 1, parsedStart.day);
    const endMs = Date.UTC(parsedEnd.year, parsedEnd.month - 1, parsedEnd.day);
    if (startMs > endMs) {
      setCustomRangeError('Start date must be on or before end date.');
      return;
    }
    const span = Math.floor((endMs - startMs) / 86_400_000) + 1;
    if (span > MAX_CUSTOM_RANGE_DAYS) {
      setCustomRangeError(`Custom date range cannot exceed ${MAX_CUSTOM_RANGE_DAYS} days.`);
      return;
    }
    setAppliedCustomRange({ start: customStartDate, end: customEndDate });
  };

  const handleConsolidatedRefresh = () => {
    onRefresh?.();
    void fetchDashboardSummary(period, period === 'custom' ? appliedCustomRange : null, true);
  };

  // Fallback local calculation strictly from authorized props while initial API call loads
  const fallbackSummary = useMemo<DashboardSummaryResponse | null>(() => {
    if (summary) return null;
    const resolved = resolveDashboardPeriod(period === 'custom' ? 'this_month' : period, {
      timezone: 'Asia/Kolkata',
    });
    if (!resolved.ok) return null;
    return computeDashboardSummary({
      tenantId: securityContext?.tenantId || 'workspace',
      tenantName: securityContext?.tenantId === 'tenant-zenith' ? 'Zenith EdTech' : 'Apex Realty & Financial Services',
      timezone: 'Asia/Kolkata',
      actorRole: String(currentUser?.role || 'telecaller'),
      actorScope: 'SCOPED',
      actorUserId: currentUser?.id || '',
      actorName: currentUser?.name || '',
      period: resolved.range,
      leads,
      calls,
      messages,
      tickets: [],
      users,
      teamsCount: 0,
      pipelineStages,
      customFieldsCount: 0,
      complianceRules: null,
      loanProductsCounts: null,
      recentAuditEventsCount: null,
    });
  }, [summary, period, securityContext, currentUser, leads, calls, messages, users, pipelineStages]);

  const data = summary || fallbackSummary;
  const effectiveRole = (data?.workspace.actorRole || currentUser?.role || 'telecaller').toLowerCase();
  const roleMeta = ROLE_DISPLAY[effectiveRole] || ROLE_DISPLAY.telecaller;
  const isTelecaller = effectiveRole === 'telecaller';
  const isTechOrAdmin = effectiveRole === 'cto' || effectiveRole === 'it';
  const isPureTechnicalWorkspace = isTechOrAdmin && !hasCapability('edit');
  const isAdmin = effectiveRole === 'owner' || effectiveRole === 'cto' || effectiveRole === 'it';
  const isManagerOrExec = effectiveRole === 'owner' || effectiveRole === 'tl_head' || effectiveRole === 'tl';
  const canCall = hasCapability('useCommunication');

  const handleToggleQuickProducts = async () => {
    const next = !showQuickProducts;
    setShowQuickProducts(next);
    if (next && quickProducts.length === 0 && !isLoadingQuickProducts) {
      setIsLoadingQuickProducts(true);
      try {
        const res = await api.getLoanProducts();
        const list = Array.isArray(res) ? res : (res as any)?.products || [];
        setQuickProducts(list.filter((p: any) => p.status === 'active').slice(0, 6));
      } catch {
        setQuickProducts([]);
      } finally {
        setIsLoadingQuickProducts(false);
      }
    }
  };

  const leadLookup = useMemo(() => {
    const map = new Map<string, Lead>();
    for (const l of leads) map.set(l.id, l);
    return map;
  }, [leads]);

  const openLeadById = (leadId: string) => {
    const match = leadLookup.get(leadId);
    if (match && onSelectLead) {
      onSelectLead(match);
    } else {
      onNavigateToLeadsFilter?.('All');
    }
  };

  const callLeadById = (leadId: string) => {
    const match = leadLookup.get(leadId);
    if (match && onStartCall) {
      onStartCall(match);
    } else {
      onNavigateToCalls?.();
    }
  };

  const handleActionItemClick = (item: DashboardActionItem) => {
    if (item.drilldownTarget === 'lead') {
      openLeadById(item.recordId);
    } else if (item.drilldownTarget === 'ticket') {
      onNavigateToSupport?.();
    } else if (item.drilldownTarget === 'compliance') {
      onNavigateToCompliance?.();
    } else if (item.drilldownFilter) {
      onNavigateToLeadsFilter?.(item.drilldownFilter);
    }
  };

  const effectiveLastSynced = lastSummarySyncedAt || lastSuccessfulRefreshAt;
  const combinedRefreshing = isRefreshing || isSummaryLoading;
  const combinedError = summaryError || error;

  if (!data && (isLoading || isSummaryLoading)) {
    return (
      <div className="p-4 sm:p-6 max-w-[1680px] mx-auto space-y-5" aria-busy="true">
        <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 motion-safe:animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 motion-safe:animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 motion-safe:animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <div
          role="alert"
          className="p-5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 space-y-3"
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Dashboard summary unavailable</span>
          </div>
          <p className="text-xs">{combinedError || 'Could not compute workspace summary.'}</p>
          <button
            type="button"
            onClick={handleConsolidatedRefresh}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const tz = data.workspace.timezone;
  const openPipelineFmt = formatInrCompact(data.snapshots.openPipelineValueInr);
  const wonPeriodFmt = formatInrCompact(data.periodMetrics.wonOpportunity.valueInr);
  const followUpSnap = data.snapshots.followUps;
  const dueNowTotal = followUpSnap.overdueCount + followUpSnap.dueTodayCount;

  const filteredActionItems =
    actionFilter === 'all'
      ? data.actionCenter.items
      : data.actionCenter.items.filter((item) => item.kind === actionFilter);
  const visibleActionItems = showAllActions ? filteredActionItems : filteredActionItems.slice(0, 4);

  const activeScheduleItems =
    scheduleTab === 'overdue'
      ? data.followUpSchedule.overdue
      : scheduleTab === 'due_today'
      ? data.followUpSchedule.dueToday
      : data.followUpSchedule.upcoming;

  const maxTrendValue = Math.max(
    1,
    ...data.dailyTrend.points.map((p) => Math.max(p.leadsCreated, p.callsCompleted))
  );

  const rawActionCategoryTabs: { id: 'all' | DashboardActionItem['kind']; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: data.actionCenter.totalItems },
    { id: 'overdue_followup', label: 'Overdue follow-ups', count: data.actionCenter.countsByKind.overdue_followup },
    { id: 'ticket_urgent', label: 'Urgent tickets', count: data.actionCenter.countsByKind.ticket_urgent },
    { id: 'due_today_followup', label: 'Due today', count: data.actionCenter.countsByKind.due_today_followup },
    { id: 'new_uncontacted', label: 'Uncontacted new', count: data.actionCenter.countsByKind.new_uncontacted },
    { id: 'unassigned_lead', label: 'Unassigned', count: data.actionCenter.countsByKind.unassigned_lead },
    { id: 'compliance_exception', label: 'Compliance', count: data.actionCenter.countsByKind.compliance_exception },
  ];
  const actionCategoryTabs = rawActionCategoryTabs.filter((tab) => tab.id === 'all' || tab.count > 0);

  const followUpStatusText =
    followUpSnap.status === 'overdue'
      ? `${followUpSnap.overdueCount} overdue · ${followUpSnap.dueTodayCount} due today`
      : followUpSnap.status === 'due_today'
      ? `${followUpSnap.dueTodayCount} due today · 0 overdue`
      : followUpSnap.status === 'upcoming_only'
      ? `0 due today · ${followUpSnap.upcomingCount} upcoming`
      : followUpSnap.unscheduledFollowUpStageCount > 0
      ? `No reminders set (${followUpSnap.unscheduledFollowUpStageCount} in Follow-up stage)`
      : 'No follow-ups scheduled';

  const renderConfigurationReadinessSection = () => (
    <section
      id="dashboard-section-readiness"
      aria-labelledby="heading-readiness"
      className="bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-xl overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#2A3331] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="heading-readiness" className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
            Workspace Configuration &amp; Governance Readiness
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
            Verified tenant configuration counts and active compliance guardrails
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && onNavigateToSettings && (
            <button
              type="button"
              onClick={onNavigateToSettings}
              className="min-h-[34px] px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] inline-flex items-center gap-1.5"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Settings</span>
            </button>
          )}
          {isAdmin && onNavigateToActivity && (
            <button
              type="button"
              onClick={onNavigateToActivity}
              className="min-h-[34px] px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] inline-flex items-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Audit trail</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-[#E2E8F0] dark:divide-[#2A3331]">
        <div className="p-3.5">
          <div className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
            <span>Pipeline Stages</span>
          </div>
          <div className="mt-1 text-lg font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {data.operationsReadiness.pipelineStagesCount}
          </div>
          <div className="text-[11px] text-[#475569] dark:text-[#94A3B8]">Configured stages</div>
        </div>

        <div className="p-3.5">
          <div className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
            <span>Custom Fields</span>
          </div>
          <div className="mt-1 text-lg font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {data.operationsReadiness.customFieldsCount}
          </div>
          <div className="text-[11px] text-[#475569] dark:text-[#94A3B8]">Lead schema fields</div>
        </div>

        {hasModule('loan-products') ? (
          <button
            type="button"
            onClick={() => onNavigateToLoanProducts?.()}
            className="p-3.5 text-left hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
          >
            <div className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                <span>Loan Products</span>
              </span>
              <ArrowRight className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
            </div>
            <div className="mt-1 text-lg font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
              {data.operationsReadiness.activeLoanProductsCount ?? '—'}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
              Active
              {data.operationsReadiness.inactiveLoanProductsCount !== null
                ? ` · ${data.operationsReadiness.inactiveLoanProductsCount} inactive`
                : ''}
            </div>
          </button>
        ) : (
          <div className="p-3.5">
            <div className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
              <span>Loan Catalog</span>
            </div>
            <div className="mt-1 text-lg font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
              {data.operationsReadiness.activeLoanProductsCount ?? '—'}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
              Commercial Owner-managed
            </div>
          </div>
        )}

        <div className="p-3.5">
          <div className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
            <span>Users &amp; Teams</span>
          </div>
          <div className="mt-1 text-lg font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {data.operationsReadiness.usersInScopeCount}
          </div>
          <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
            {data.operationsReadiness.teamsInScopeCount} teams in scope
          </div>
        </div>

        {hasModule('compliance') ? (
          <button
            type="button"
            onClick={() => onNavigateToCompliance?.()}
            className="p-3.5 text-left hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
          >
            <div className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                <span>Compliance Policy</span>
              </span>
              <ArrowRight className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
            </div>
            <div className="mt-1 text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] leading-snug">
              {data.snapshots.compliance.quietHoursWindow}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] mt-0.5">
              {data.snapshots.compliance.callCapSummary}
            </div>
          </button>
        ) : (
          <div className="p-3.5">
            <div className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
              <span>Compliance Policy</span>
            </div>
            <div className="mt-1 text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] leading-snug">
              {data.snapshots.compliance.quietHoursWindow}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] mt-0.5">
              Read-only summary
            </div>
          </div>
        )}

        <div className="p-3.5">
          <div className="text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
            <span>Audit Events</span>
          </div>
          <div className="mt-1 text-lg font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {data.operationsReadiness.recentAuditEventsCount !== null
              ? data.operationsReadiness.recentAuditEventsCount
              : 'Restricted'}
          </div>
          <div className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
            {data.operationsReadiness.recentAuditEventsCount !== null
              ? 'Recorded tenant events'
              : 'Admin role required'}
          </div>
        </div>
      </div>

      {/* Honest Approval Workflow Disclosure for Governance Roles */}
      {effectiveAccess?.approvals && (
        <div className="px-4 py-2.5 border-t border-[#E2E8F0] dark:border-[#2A3331] bg-[#F8FAF9] dark:bg-[#111514] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] dark:text-[#94A3B8]">
          <span className="inline-flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-[#0F172A] dark:text-[#E2E8F0]">High-Impact Controls:</strong>{' '}
              {effectiveAccess.approvals.note}
            </span>
          </span>
        </div>
      )}
    </section>
  );

  return (
    <div
      id="dashboard-command-center"
      data-role={effectiveRole}
      className="px-[var(--dp-content-pad-x)] py-[var(--dp-content-pad-y)] max-w-[1680px] mx-auto space-y-[var(--dp-section-gap)] font-body"
    >
      {/* Accessible live status announcement for refresh operations */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {refreshAnnouncement}
      </div>

      {/* ===================================================================== */}
      {/* SECTION A: COMPACT WORKSPACE HEADER (Period selector + Single Refresh) */}
      {/* ===================================================================== */}
      <section
        aria-label="Dashboard controls and scope"
        className="bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-[var(--dp-radius-panel)] px-3.5 py-2.5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9] tracking-tight">
                {roleMeta.title}
              </h1>
              <span className="text-xs font-medium text-[#00695C] dark:text-[#80D5C4]">
                · {roleMeta.badge}
              </span>
            </div>
            <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-0.5">
              {data.workspace.tenantName} ·{' '}
              <strong className="font-semibold text-[#0F172A] dark:text-[#E2E8F0]">
                {data.workspace.actorScope === 'SELF'
                  ? 'My Assigned Records'
                  : data.workspace.actorScope === 'TEAM'
                  ? 'My Team'
                  : data.workspace.actorScope === 'ALL_TEAMS'
                  ? 'Managed Teams'
                  : data.workspace.actorScope === 'SYSTEM'
                  ? 'Technical Operations'
                  : data.workspace.actorScope === 'COMPANY'
                  ? 'Whole Organization'
                  : data.workspace.actorScope}
              </strong>{' '}
              · {tz} · {roleMeta.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Global Reporting Period Selector */}
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="dashboard-period-select"
                className="text-xs font-medium text-[#475569] dark:text-[#94A3B8] whitespace-nowrap"
              >
                Period
              </label>
              <select
                id="dashboard-period-select"
                value={period}
                onChange={(e) => {
                  const next = e.target.value as DashboardPeriodId;
                  setCustomRangeError(null);
                  setPeriod(next);
                }}
                className="h-[var(--dp-control-height)] min-w-[140px] shrink-0 pl-2.5 pr-7 rounded-lg bg-[#F8FAF9] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4]"
              >
                {DASHBOARD_PERIOD_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Consolidated Refresh Control + Last Successful Timestamp */}
            <div className="flex items-center gap-2 pl-2 border-l border-[#E2E8F0] dark:border-[#2A3331]">
              <span
                id="dashboard-last-refreshed"
                className="text-[11px] text-[#475569] dark:text-[#94A3B8] tabular-nums whitespace-nowrap"
                title={effectiveLastSynced ? `Last successful sync: ${effectiveLastSynced}` : 'Awaiting first sync'}
              >
                Updated {formatTimeOnly(effectiveLastSynced, tz)}
              </span>
              <button
                id="btn-dashboard-refresh"
                type="button"
                onClick={handleConsolidatedRefresh}
                disabled={combinedRefreshing}
                className="h-[var(--dp-control-height)] px-2.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#1B2120] hover:bg-[#F8FAF9] dark:hover:bg-[#242C2A] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${combinedRefreshing ? 'motion-safe:animate-spin text-[#00695C] dark:text-[#80D5C4]' : ''}`}
                  aria-hidden="true"
                />
                <span>{combinedRefreshing ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Custom Date Range Inputs (when period === 'custom') */}
        {period === 'custom' && (
          <form
            onSubmit={handleApplyCustomRange}
            className="mt-3 pt-3 border-t border-[#E2E8F0] dark:border-[#2A3331] flex flex-wrap items-end gap-3"
          >
            <div>
              <label
                htmlFor="dashboard-custom-start"
                className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1"
              >
                Start date
              </label>
              <input
                id="dashboard-custom-start"
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#111514] text-xs font-mono text-[#0F172A] dark:text-[#F1F5F9]"
              />
            </div>
            <div>
              <label
                htmlFor="dashboard-custom-end"
                className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1"
              >
                End date
              </label>
              <input
                id="dashboard-custom-end"
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#111514] text-xs font-mono text-[#0F172A] dark:text-[#F1F5F9]"
              />
            </div>
            <button
              id="btn-apply-custom-range"
              type="submit"
              className="h-9 px-4 rounded-lg bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold transition-colors"
            >
              Apply range
            </button>
            {customRangeError && (
              <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
                {customRangeError}
              </p>
            )}
          </form>
        )}

        {/* Accessible Error Banner with Retry (never updates last-refreshed timestamp on failure) */}
        {combinedError && (
          <div
            role="alert"
            className="mt-3 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate font-medium">{combinedError}</span>
            </div>
            <button
              type="button"
              onClick={handleConsolidatedRefresh}
              className="px-2.5 py-1 rounded-md bg-white dark:bg-rose-900/60 text-rose-800 dark:text-rose-100 font-semibold border border-rose-300 dark:border-rose-700 shrink-0"
            >
              Retry
            </button>
          </div>
        )}
      </section>

      {/* CTO / IT Dedicated Technical & Governance Workspace (Zero commercial sales clutter) */}
      {isPureTechnicalWorkspace ? (
        <>
          {renderConfigurationReadinessSection()}

          {/* Technical Operations & Integration Truthfulness Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section
              aria-labelledby="heading-tech-status"
              className="lg:col-span-7 bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-[var(--dp-radius-panel)] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#2A3331]">
                <h2 id="heading-tech-status" className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
                  System &amp; Integration Status
                </h2>
                <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                  Accurate runtime posture for core services, security boundaries, and external connectors
                </p>
              </div>
              <div className="divide-y divide-[#F1F5F4] dark:divide-[#202726] text-xs">
                {[
                  {
                    service: 'Application & Tenant API',
                    status: 'Operational',
                    detail: 'PostgreSQL RLS tenant isolation and JWT + MFA controls active.',
                    tone: 'ok',
                  },
                  {
                    service: 'Customer Data Protection (Layer 5)',
                    status: 'Masked for technical role',
                    detail: 'Commercial notes, deal valuations, and direct customer PII are redacted by default.',
                    tone: 'neutral',
                  },
                  {
                    service: 'Voice Telephony Connector',
                    status: 'Simulated logger',
                    detail: 'Call Console operates in simulated audio logging mode; live SIP/PSTN trunk is not connected.',
                    tone: 'warn',
                  },
                  {
                    service: 'WhatsApp / SMS Gateway & Carrier CNAM',
                    status: 'Not connected',
                    detail: 'Messaging runs via local queue/sandbox; carrier CNAM attestation is not integrated.',
                    tone: 'warn',
                  },
                  {
                    service: 'Dual-Control Approval Queue',
                    status: 'Not yet implemented',
                    detail: 'Gated actions require explicit re-confirmation and immutable audit logging.',
                    tone: 'neutral',
                  },
                ].map((row) => (
                  <div key={row.service} className="px-4 py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{row.service}</div>
                      <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] mt-0.5">{row.detail}</div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded text-[11px] font-semibold ${
                        row.tone === 'ok'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                          : row.tone === 'warn'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                          : 'bg-slate-100 dark:bg-slate-800 text-[#334155] dark:text-[#CBD5E1]'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Technical Support & Governance Queue */}
            <section
              id="dashboard-action-center"
              aria-labelledby="heading-tech-queue"
              className="lg:col-span-5 bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-[var(--dp-radius-panel)] p-4 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 id="heading-tech-queue" className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
                      Technical Queue &amp; Quick Actions
                    </h2>
                    <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                      Open technical support tickets and authorized administrative tools
                    </p>
                  </div>
                  <span className="text-xs font-bold tabular-nums text-[#00695C] dark:text-[#80D5C4]">
                    {data.snapshots.tickets.activeTotal} open
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {hasModule('support') && onNavigateToSupport && (
                    <button
                      type="button"
                      onClick={onNavigateToSupport}
                      className="p-3 rounded-lg border border-[#E2E8F0] dark:border-[#2A3331] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] text-left transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        <span className="inline-flex items-center gap-1.5">
                          <LifeBuoy className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                          <span>Technical Support</span>
                        </span>
                        <span className="tabular-nums text-[#475569] dark:text-[#94A3B8]">
                          {data.snapshots.tickets.activeTotal}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] mt-1">
                        Review and resolve open user tickets
                      </p>
                    </button>
                  )}

                  {hasModule('settings') && onNavigateToSettings && (
                    <button
                      type="button"
                      onClick={onNavigateToSettings}
                      className="p-3 rounded-lg border border-[#E2E8F0] dark:border-[#2A3331] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] text-left transition-colors"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        <Settings className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        <span>{effectiveRole === 'it' ? 'Users & Access' : 'System Settings'}</span>
                      </div>
                      <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] mt-1">
                        {effectiveRole === 'it'
                          ? 'Provision and support employee accounts'
                          : 'Manage users, roles, and workspace config'}
                      </p>
                    </button>
                  )}

                  {hasModule('activity') && onNavigateToActivity && (
                    <button
                      type="button"
                      onClick={onNavigateToActivity}
                      className="p-3 rounded-lg border border-[#E2E8F0] dark:border-[#2A3331] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] text-left transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        <span className="inline-flex items-center gap-1.5">
                          <Activity className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                          <span>Audit Trail</span>
                        </span>
                        <span className="tabular-nums text-[#475569] dark:text-[#94A3B8]">
                          {data.operationsReadiness.recentAuditEventsCount ?? 0}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] mt-1">
                        Inspect security, login, and policy events
                      </p>
                    </button>
                  )}

                  {hasModule('compliance') && onNavigateToCompliance && (
                    <button
                      type="button"
                      onClick={onNavigateToCompliance}
                      className="p-3 rounded-lg border border-[#E2E8F0] dark:border-[#2A3331] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] text-left transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                          <span>Governance Rules</span>
                        </span>
                        <span className="tabular-nums text-[#475569] dark:text-[#94A3B8]">
                          {data.snapshots.compliance.totalFlaggedLeads}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] mt-1">
                        Quiet hours, outreach caps, and guardrails
                      </p>
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#2A3331] text-[11px] text-[#475569] dark:text-[#94A3B8]">
                <strong className="font-semibold text-[#0F172A] dark:text-[#E2E8F0]">Least-Privilege Boundary:</strong>{' '}
                {effectiveRole === 'it'
                  ? 'IT Administrators handle user onboarding and technical support. Organization policy and commercial customer data require explicit Owner delegation.'
                  : 'CTO oversees technical governance, compliance policy, and system settings. Commercial sales editing, bulk customer export, and financial product publishing remain separated under Owner control.'}
              </div>
            </section>
          </div>
        </>
      ) : (
        <>
          {/* CTO / IT with delegated commercial access still sees Readiness above the fold */}
          {isTechOrAdmin && renderConfigurationReadinessSection()}

      {/* ===================================================================== */}
      {/* SECTION B: REQUIRES ATTENTION — OPERATIONAL ACTION CENTER              */}
      {/* ===================================================================== */}
      <section
        id="dashboard-action-center"
        aria-labelledby="heading-action-center"
        className="bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-[var(--dp-radius-panel)] overflow-hidden"
      >
        <div className="px-3.5 py-2 border-b border-[#E2E8F0] dark:border-[#2A3331] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {data.actionCenter.totalItems > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
            )}
            <h2
              id="heading-action-center"
              className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]"
            >
              {isTelecaller ? 'Next-Best-Call Queue' : 'Requires Attention'}
            </h2>
            <span className="text-xs font-semibold tabular-nums text-[#475569] dark:text-[#94A3B8]">
              ({data.actionCenter.totalItems} {data.actionCenter.totalItems === 1 ? 'item' : 'items'})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {actionCategoryTabs.map((tab) => {
              const selected = actionFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActionFilter(tab.id);
                    setShowAllActions(false);
                  }}
                  aria-pressed={selected}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold tabular-nums transition-colors ${
                    selected
                      ? 'bg-[#00695C] text-white'
                      : 'bg-[#F1F5F4] dark:bg-[#1B2120] text-[#334155] dark:text-[#CBD5E1] hover:bg-[#E2E8F0] dark:hover:bg-[#242C2A]'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>
        </div>

        {visibleActionItems.length === 0 ? (
          <div className="px-4 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-[#475569] dark:text-[#94A3B8]">
            <div>
              <p className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                No immediate operational exceptions in your scope.
              </p>
              <p className="mt-0.5">
                {followUpSnap.status === 'none_scheduled'
                  ? 'No follow-up reminders are currently scheduled for active leads. Schedule callbacks on active leads to track follow-up commitments.'
                  : `${followUpSnap.upcomingCount} upcoming follow-up reminder(s) are scheduled beyond today.`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToLeadsPreset?.('active')}
              className="self-start sm:self-auto min-h-[36px] px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#00695C] dark:text-[#80D5C4] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] whitespace-nowrap"
            >
              Review active leads
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#F1F5F4] dark:divide-[#202726]">
            {visibleActionItems.map((item) => {
              const priorityBadge =
                item.priority === 'critical'
                  ? 'bg-rose-50 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                  : item.priority === 'high'
                  ? 'bg-amber-50 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';

              const valFmt = item.valueInr ? formatInrCompact(item.valueInr) : null;
              const matchedLead =
                item.entityType === 'lead' ? leads.find((l) => l.id === item.recordId) : undefined;
              const isLeadOutreachRestricted = Boolean(
                item.outreachRestricted ||
                  matchedLead?.preferences?.isOptedOut ||
                  matchedLead?.preferences?.blockedReason ||
                  matchedLead?.preferences?.isPaused30Days ||
                  matchedLead?.fatigueStatus === 'capped'
              );
              const isLeadCallRestricted = Boolean(
                isLeadOutreachRestricted ||
                  item.callRestricted ||
                  matchedLead?.preferences?.preferredChannel === 'WhatsApp'
              );
              const showCallAction =
                item.entityType === 'lead' &&
                item.kind !== 'compliance_exception' &&
                !isLeadCallRestricted &&
                canCall;

              return (
                <div
                  key={item.id}
                  className="px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120]/70 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border ${priorityBadge}`}
                      >
                        {item.priority}
                      </span>
                      <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        {item.title}:
                      </span>
                      <button
                        type="button"
                        onClick={() => handleActionItemClick(item)}
                        className="text-xs font-bold text-[#00695C] dark:text-[#80D5C4] hover:underline truncate max-w-[280px] sm:max-w-[420px] text-left"
                      >
                        {item.recordName}
                      </button>
                      {isLeadOutreachRestricted && (
                        <span
                          title={item.restrictionReason || 'Outreach restricted by compliance policy'}
                          className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800"
                        >
                          Restricted
                        </span>
                      )}
                      {!isLeadOutreachRestricted && isLeadCallRestricted && (
                        <span
                          title={item.restrictionReason || 'WhatsApp-only preference; voice calling disabled'}
                          className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800"
                        >
                          WhatsApp only
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                      <span>Owner: {item.assigneeName}</span>
                      <span>·</span>
                      <span>{item.stageOrStatus}</span>
                      {item.dueAt && (
                        <>
                          <span>·</span>
                          <span>{formatDateTimeShort(item.dueAt, tz)}</span>
                        </>
                      )}
                      {valFmt?.isValid && (
                        <>
                          <span>·</span>
                          <span title={valFmt.exact}>{valFmt.compact}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {showCallAction && (
                      <button
                        type="button"
                        onClick={() => callLeadById(item.recordId)}
                        aria-label={`Call ${item.recordName}`}
                        className="min-h-[var(--dp-control-height-sm)] px-2.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#161A19] hover:bg-[#F1F5F4] dark:hover:bg-[#242C2A] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center gap-1"
                      >
                        <Phone className="w-3 h-3 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        <span>Call</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleActionItemClick(item)}
                      className="min-h-[var(--dp-control-height-sm)] px-2.5 rounded-lg bg-[#F1F5F4] dark:bg-[#1B2120] hover:bg-[#CCE8E1]/60 dark:hover:bg-[#004F46]/60 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center gap-1"
                    >
                      <span>
                        {item.entityType === 'ticket'
                          ? 'Open ticket'
                          : item.drilldownTarget === 'compliance' || isLeadOutreachRestricted
                          ? 'Review'
                          : 'Open lead'}
                      </span>
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}

            {filteredActionItems.length > 6 && (
              <div className="px-4 py-2 bg-[#F8FAF9] dark:bg-[#111514] flex items-center justify-between text-xs">
                <span className="text-[#475569] dark:text-[#94A3B8] tabular-nums">
                  Showing {visibleActionItems.length} of {filteredActionItems.length} items
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllActions((v) => !v)}
                  className="font-semibold text-[#00695C] dark:text-[#80D5C4] hover:underline"
                >
                  {showAllActions ? 'Show fewer' : `Show all ${filteredActionItems.length}`}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* SECTION C: BUSINESS PERFORMANCE — SNAPSHOT VS SELECTED-PERIOD KPIS    */}
      {/* ===================================================================== */}
      <section aria-labelledby="heading-kpis">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 id="heading-kpis" className="text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
            Business Performance · {data.period.label}
          </h2>
          <span className="text-[11px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
            Period window: {data.period.startDateKey} to {data.period.endDateKey} ({data.period.dayCount}d)
          </span>
        </div>

        <div className="border border-[#E2E8F0] dark:border-[#2A3331] rounded-[var(--dp-radius-panel)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-px bg-[#E2E8F0] dark:bg-[#2A3331] overflow-hidden [&>*]:bg-white dark:[&>*]:bg-[#161A19]">
          {/* KPI 1: Open Pipeline Value (Snapshot — Active Only) */}
          <button
            id="kpi-open-pipeline"
            type="button"
            onClick={() => onNavigateToLeadsPreset?.('active')}
            title={`Exact open pipeline value (excluding Won & Lost): ${openPipelineFmt.exact}`}
            className="p-3 text-left hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors flex flex-col justify-between gap-1 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
                Open Pipeline
              </span>
              <span className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                Snapshot
              </span>
            </div>
            <div className="text-xl font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
              {openPipelineFmt.compact}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] flex items-center justify-between gap-1">
              <span className="tabular-nums truncate">
                {data.snapshots.activeLeads} active · excl. Won/Lost
              </span>
              <ArrowRight className="w-3 h-3 shrink-0 opacity-60 group-hover:opacity-100" aria-hidden="true" />
            </div>
          </button>

          {/* KPI 2: Follow-ups Queue (Snapshot — Honest status) */}
          <button
            id="kpi-followups"
            type="button"
            onClick={() =>
              onNavigateToLeadsPreset?.(
                followUpSnap.overdueCount > 0 ? 'overdue' : 'due_today'
              )
            }
            className="p-3 text-left hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors flex flex-col justify-between gap-1 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
                Follow-ups Due
              </span>
              <span className="text-[10px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                Snapshot
              </span>
            </div>
            <div
              className={`text-xl font-bold font-heading tabular-nums ${
                followUpSnap.overdueCount > 0
                  ? 'text-rose-700 dark:text-rose-300'
                  : followUpSnap.dueTodayCount > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-[#0F172A] dark:text-[#F1F5F9]'
              }`}
            >
              {dueNowTotal}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] flex items-center justify-between gap-1">
              <span className="truncate">{followUpStatusText}</span>
              <ArrowRight className="w-3 h-3 shrink-0 opacity-60 group-hover:opacity-100" aria-hidden="true" />
            </div>
          </button>

          {/* KPI 3: Leads Created (Period-scoped) */}
          <button
            id="kpi-leads-created"
            type="button"
            onClick={() => onNavigateToLeadsFilter?.('All')}
            className="p-3 text-left hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors flex flex-col justify-between gap-1 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
                Leads Created
              </span>
              <span className="text-[10px] font-medium text-[#00695C] dark:text-[#80D5C4]">
                {data.period.label}
              </span>
            </div>
            <div className="text-xl font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
              {data.periodMetrics.leadsCreated.value}
            </div>
            <div className="flex items-center justify-between gap-1">
              <ComparisonLabel comparison={data.periodMetrics.leadsCreated.comparison} />
              <ArrowRight className="w-3 h-3 shrink-0 opacity-60 group-hover:opacity-100 text-[#475569]" aria-hidden="true" />
            </div>
          </button>

          {/* KPI 4: Calls Completed (Period-scoped — strictly call metrics, ZERO won revenue text) */}
          <button
            id="kpi-calls-completed"
            type="button"
            onClick={() => onNavigateToCalls?.()}
            className="p-3 text-left hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors flex flex-col justify-between gap-1 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
                Calls Completed
              </span>
              <span className="text-[10px] font-medium text-[#00695C] dark:text-[#80D5C4]">
                {data.period.label}
              </span>
            </div>
            <div className="text-xl font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
              {data.periodMetrics.callsCompleted.value}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] space-y-0.5">
              <div className="tabular-nums truncate">
                {data.periodMetrics.connectedCalls.value} connected · {formatDurationCompact(data.periodMetrics.talkDurationSeconds.value)} talk time
              </div>
              <ComparisonLabel comparison={data.periodMetrics.callsCompleted.comparison} />
            </div>
          </button>

          {/* KPI 5: Messages (Period-scoped) */}
          <button
            id="kpi-messages-sent"
            type="button"
            onClick={() => onNavigateToMessages?.()}
            className="p-3 text-left hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors flex flex-col justify-between gap-1 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
                Messages
              </span>
              <span className="text-[10px] font-medium text-[#00695C] dark:text-[#80D5C4]">
                {data.period.label}
              </span>
            </div>
            <div className="text-xl font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
              {data.periodMetrics.messagesTotal.value}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] space-y-0.5">
              <div className="tabular-nums truncate">
                {data.periodMetrics.messagesTotal.outbound} out · {data.periodMetrics.messagesTotal.inbound} in
              </div>
              <ComparisonLabel comparison={data.periodMetrics.messagesTotal.comparison} />
            </div>
          </button>

          {/* KPI 6: Won Opportunity Value (Period-scoped — explicitly NOT recognized revenue) */}
          <button
            id="kpi-won-opportunity"
            type="button"
            onClick={() => onNavigateToStage?.('Won')}
            title={`Estimated won opportunity value in period (${data.periodMetrics.wonOpportunity.count} won): ${wonPeriodFmt.exact}. Distinct from recognized revenue or commission.`}
            className="p-3 text-left hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors flex flex-col justify-between gap-1 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
                Won Value (Est.)
              </span>
              <span className="text-[10px] font-medium text-[#00695C] dark:text-[#80D5C4]">
                {data.period.label}
              </span>
            </div>
            <div className="text-xl font-bold font-heading tabular-nums text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
              {wonPeriodFmt.compact}
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] space-y-0.5">
              <div className="tabular-nums truncate">
                {data.periodMetrics.wonOpportunity.count} won opportunity
              </div>
              <ComparisonLabel comparison={data.periodMetrics.wonOpportunity.comparisonValue} />
            </div>
          </button>
        </div>
      </section>

      {/* For CTO / IT: elevate Workspace Configuration & Governance Readiness directly below KPIs */}
      {/* Technical/IT readiness elevated above Action Center for CTO & IT */}

      {/* ===================================================================== */}
      {/* SECTIONS D & E: PIPELINE INTELLIGENCE + OPERATIONAL FOLLOW-UP SCHEDULE */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-[var(--dp-section-gap)]">
        {/* SECTION D: Pipeline Intelligence (Tenant-configured stages, reconciled denominator) */}
        <section
          id="dashboard-pipeline-intelligence"
          aria-labelledby="heading-pipeline"
          className="xl:col-span-7 bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-[var(--dp-radius-panel)] overflow-hidden flex flex-col"
        >
          <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] dark:border-[#2A3331] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="heading-pipeline" className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
                Pipeline Intelligence
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
                Active: <strong>{data.pipeline.activeCount}</strong> ({openPipelineFmt.compact}) · Won: <strong>{data.pipeline.wonCount}</strong> · Lost: <strong>{data.pipeline.lostCount}</strong> · Total: <strong>{data.pipeline.reconciledTotal}</strong>
              </p>
            </div>

            <div className="flex items-center gap-1 bg-[#F1F5F4] dark:bg-[#1B2120] p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => setPipelineDisplayMode('visual')}
                aria-pressed={pipelineDisplayMode === 'visual'}
                className={`h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 ${
                  pipelineDisplayMode === 'visual'
                    ? 'bg-white dark:bg-[#242C2A] text-[#0F172A] dark:text-[#F1F5F9] shadow-2xs'
                    : 'text-[#475569] dark:text-[#94A3B8]'
                }`}
              >
                <BarChart2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bars</span>
              </button>
              <button
                type="button"
                onClick={() => setPipelineDisplayMode('table')}
                aria-pressed={pipelineDisplayMode === 'table'}
                className={`h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 ${
                  pipelineDisplayMode === 'table'
                    ? 'bg-white dark:bg-[#242C2A] text-[#0F172A] dark:text-[#F1F5F9] shadow-2xs'
                    : 'text-[#475569] dark:text-[#94A3B8]'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Table</span>
              </button>
            </div>
          </div>

          {pipelineDisplayMode === 'visual' ? (
            <div className="p-4 space-y-2.5 flex-1">
              {data.pipeline.stages.map((stage) => {
                const valFmt = formatInrCompact(stage.opportunityValueInr);
                const barColor =
                  stage.category === 'won'
                    ? 'bg-emerald-600 dark:bg-emerald-400'
                    : stage.category === 'lost'
                    ? 'bg-slate-400 dark:bg-slate-500'
                    : 'bg-[#00695C] dark:bg-[#80D5C4]';

                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => onNavigateToStage?.(stage.id)}
                    className="w-full text-left p-2 rounded-lg hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs mb-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                          {stage.title}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                          {stage.category}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {stage.count} {stage.count === 1 ? 'lead' : 'leads'}
                        </span>
                        <span className="text-[11px] text-[#475569] dark:text-[#94A3B8] w-11 text-right">
                          {stage.shareOfTotalPct.toFixed(0)}%
                        </span>
                        <span
                          title={valFmt.exact}
                          className="text-xs font-mono text-[#334155] dark:text-[#CBD5E1] w-20 text-right"
                        >
                          {valFmt.compact}
                        </span>
                      </div>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${stage.title} stage share`}
                      aria-valuenow={Math.round(stage.shareOfTotalPct)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-2 w-full rounded-full bg-[#F1F5F4] dark:bg-[#202726] overflow-hidden"
                    >
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${stage.count > 0 ? Math.max(stage.shareOfTotalPct, 2) : 0}%` }}
                      />
                    </div>
                  </button>
                );
              })}

              {/* Screen-reader semantic data table equivalent */}
              <table className="sr-only">
                <caption>Pipeline stage counts, share of total leads, and opportunity value</caption>
                <thead>
                  <tr>
                    <th scope="col">Stage</th>
                    <th scope="col">Category</th>
                    <th scope="col">Lead count</th>
                    <th scope="col">Share of total</th>
                    <th scope="col">Opportunity value</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pipeline.stages.map((stage) => (
                    <tr key={stage.id}>
                      <td>{stage.title}</td>
                      <td>{stage.category}</td>
                      <td>{stage.count}</td>
                      <td>{stage.shareOfTotalPct}%</td>
                      <td>{formatInrCompact(stage.opportunityValueInr).exact}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Pipeline stage breakdown table"
              className="overflow-x-auto flex-1"
            >
              <table className="w-full text-left text-xs border-collapse">
                <caption className="sr-only">Pipeline stage breakdown table</caption>
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#2A3331] bg-[#F8FAF9] dark:bg-[#111514] text-[11px] font-semibold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                    <th scope="col" className="px-4 py-2.5">Stage</th>
                    <th scope="col" className="px-3 py-2.5">Type</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Leads</th>
                    <th scope="col" className="px-3 py-2.5 text-right">% Total</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Est. Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F4] dark:divide-[#202726] tabular-nums">
                  {data.pipeline.stages.map((stage) => {
                    const valFmt = formatInrCompact(stage.opportunityValueInr);
                    return (
                      <tr key={stage.id} className="hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120]">
                        <td className="px-4 py-2.5 font-semibold">
                          <button
                            type="button"
                            onClick={() => onNavigateToStage?.(stage.id)}
                            className="text-[#00695C] dark:text-[#80D5C4] hover:underline"
                          >
                            {stage.title}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 capitalize text-[#475569] dark:text-[#94A3B8]">{stage.category}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{stage.count}</td>
                        <td className="px-3 py-2.5 text-right text-[#475569] dark:text-[#94A3B8]">{stage.shareOfTotalPct.toFixed(1)}%</td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#0F172A] dark:text-[#F1F5F9]" title={valFmt.exact}>
                          {valFmt.compact}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* SECTION E: Operational Workload — Actionable Callback Schedule */}
        <section
          id="dashboard-callback-schedule"
          aria-labelledby="heading-schedule"
          className="xl:col-span-5 bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-xl overflow-hidden flex flex-col"
        >
          <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#2A3331] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="heading-schedule" className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
                Operational Workload · Callbacks
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                Scheduled lead follow-up reminders in your authorized scope
              </p>
            </div>
            <div role="tablist" aria-label="Callback schedule filter" className="flex items-center gap-1 bg-[#F1F5F4] dark:bg-[#1B2120] p-0.5 rounded-lg">
              {(
                [
                  { id: 'overdue', label: 'Overdue', count: followUpSnap.overdueCount },
                  { id: 'due_today', label: 'Today', count: followUpSnap.dueTodayCount },
                  { id: 'upcoming', label: 'Upcoming', count: followUpSnap.upcomingCount },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={scheduleTab === tab.id}
                  onClick={() => setScheduleTab(tab.id)}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold tabular-nums ${
                    scheduleTab === tab.id
                      ? 'bg-white dark:bg-[#242C2A] text-[#0F172A] dark:text-[#F1F5F9] shadow-2xs'
                      : 'text-[#475569] dark:text-[#94A3B8]'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-[#F1F5F4] dark:divide-[#202726]">
            {activeScheduleItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#475569] dark:text-[#94A3B8] space-y-1">
                <Calendar className="w-5 h-5 mx-auto text-[#64748B]" aria-hidden="true" />
                <p className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {scheduleTab === 'overdue'
                    ? 'No overdue callbacks'
                    : scheduleTab === 'due_today'
                    ? 'No callbacks due today'
                    : 'No upcoming callbacks scheduled'}
                </p>
                <p>
                  {followUpSnap.unscheduledFollowUpStageCount > 0
                    ? `${followUpSnap.unscheduledFollowUpStageCount} lead(s) in Follow-up stage do not have a reminder timestamp set.`
                    : 'Schedule reminders from a lead profile or call disposition to populate this queue.'}
                </p>
              </div>
            ) : (
              activeScheduleItems.slice(0, 6).map((cb) => (
                <div
                  key={cb.leadId}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120]/70"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => openLeadById(cb.leadId)}
                      className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#00695C] dark:hover:text-[#80D5C4] hover:underline truncate block text-left"
                    >
                      {cb.leadName}
                    </button>
                    <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] flex items-center gap-1.5 tabular-nums">
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{formatDateTimeShort(cb.callbackReminder, tz)}</span>
                      <span>·</span>
                      <span className="truncate">{cb.assigneeName}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {canCall && (
                      <button
                        type="button"
                        onClick={() => callLeadById(cb.leadId)}
                        aria-label={`Call ${cb.leadName}`}
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F1F5F4] dark:hover:bg-[#242C2A] inline-flex items-center gap-1"
                      >
                        <Phone className="w-3 h-3 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        <span>Call</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* ===================================================================== */}
      {/* SECTION F: TEAM PERFORMANCE (Managers/Admins) OR PERSONAL SUMMARY     */}
      {/* ===================================================================== */}
      {isManagerOrExec ? (
        <section
          id="dashboard-team-performance"
          aria-labelledby="heading-team-performance"
          className="bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#2A3331] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="heading-team-performance"
                className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]"
              >
                Team Performance &amp; Workload ({data.period.label})
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                Authorized representative calls, talk time, active queue, and estimated won opportunity value
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[#475569] dark:text-[#94A3B8]">
              <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{data.teamPerformance.targetsStatus.label}</span>
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-label="Team performance and workload table"
            className="overflow-x-auto"
          >
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#2A3331] bg-[#F8FAF9] dark:bg-[#111514] text-[11px] font-semibold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                  <th scope="col" className="px-4 py-2.5">Representative</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Calls</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Connect Rate</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Talk Time</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Outbound Msgs</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Active Leads</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Overdue</th>
                  <th scope="col" className="px-4 py-2.5 text-right">Won Opp. Value (Est.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F4] dark:divide-[#202726] tabular-nums">
                {data.teamPerformance.rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center text-[#475569] dark:text-[#94A3B8]">
                      No representative activity recorded in this scope and period.
                    </td>
                  </tr>
                ) : (
                  data.teamPerformance.rows.map((rep) => {
                    const wonFmt = formatInrCompact(rep.wonOpportunityValueInrInPeriod);
                    return (
                      <tr key={rep.repId} className="hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120]/70">
                        <td className="px-4 py-2.5 font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {rep.repName}
                          <span className="ml-1.5 text-[10px] font-normal uppercase text-[#64748B] dark:text-[#94A3B8]">
                            {rep.role}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {rep.callsInPeriod}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#475569] dark:text-[#94A3B8]">
                          {rep.connectRatePct !== null ? `${rep.connectRatePct}%` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[#334155] dark:text-[#CBD5E1]">
                          {formatDurationCompact(rep.talkDurationSecondsInPeriod)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#475569] dark:text-[#94A3B8]">
                          {rep.messagesOutboundInPeriod}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[#0F172A] dark:text-[#F1F5F9]">
                          {rep.activeLeadsCount}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-semibold ${
                            rep.overdueFollowUpsCount > 0
                              ? 'text-rose-700 dark:text-rose-300'
                              : 'text-[#475569] dark:text-[#94A3B8]'
                          }`}
                        >
                          {rep.overdueFollowUpsCount}
                        </td>
                        <td
                          className="px-4 py-2.5 text-right font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
                          title={`${rep.wonCountInPeriod} won in period · Exact: ${wonFmt.exact}`}
                        >
                          {wonFmt.compact}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {data.teamPerformance.rows.length > 0 && (
                <tfoot>
                  <tr className="border-t border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#111514] font-semibold tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
                    <td className="px-4 py-2.5">Scope Total</td>
                    <td className="px-3 py-2.5 text-right">{data.teamPerformance.totals.callsInPeriod}</td>
                    <td className="px-3 py-2.5 text-right">
                      {data.teamPerformance.totals.callsInPeriod > 0
                        ? `${((data.teamPerformance.totals.connectedCallsInPeriod / data.teamPerformance.totals.callsInPeriod) * 100).toFixed(1)}%`
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {formatDurationCompact(data.teamPerformance.totals.talkDurationSecondsInPeriod)}
                    </td>
                    <td className="px-3 py-2.5 text-right">{data.teamPerformance.totals.messagesOutboundInPeriod}</td>
                    <td className="px-3 py-2.5 text-right">{data.teamPerformance.totals.activeLeadsCount}</td>
                    <td className="px-3 py-2.5 text-right">{data.teamPerformance.totals.overdueFollowUpsCount}</td>
                    <td
                      className="px-4 py-2.5 text-right font-mono"
                      title={formatInrCompact(data.teamPerformance.totals.wonOpportunityValueInrInPeriod).exact}
                    >
                      {formatInrCompact(data.teamPerformance.totals.wonOpportunityValueInrInPeriod).compact}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      ) : isTelecaller ? (
        <section
          id="dashboard-personal-focus"
          aria-labelledby="heading-personal-focus"
          className="bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-xl p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0] dark:border-[#2A3331]">
            <div>
              <h2 id="heading-personal-focus" className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
                My Queue &amp; Compliance Summary
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                Scoped exclusively to leads assigned to you ({data.workspace.actorName})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateToLeadsPreset?.('new_uncontacted')}
                className="min-h-[34px] px-3 rounded-lg bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold"
              >
                Work new leads ({data.snapshots.newAwaitingFirstContactCount})
              </button>
              <button
                type="button"
                onClick={() => void handleToggleQuickProducts()}
                aria-expanded={showQuickProducts}
                className="min-h-[34px] px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] inline-flex items-center gap-1.5"
              >
                <Landmark className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                <span>{showQuickProducts ? 'Hide active loan products' : 'Active loan products'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 text-xs tabular-nums">
            <div>
              <div className="text-[#475569] dark:text-[#94A3B8]">New awaiting first contact</div>
              <div className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                {data.snapshots.newAwaitingFirstContactCount}
              </div>
            </div>
            <div>
              <div className="text-[#475569] dark:text-[#94A3B8]">Connect rate ({data.period.label})</div>
              <div className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                {data.periodMetrics.connectedCalls.connectRatePct !== null
                  ? `${data.periodMetrics.connectedCalls.connectRatePct}%`
                  : 'No calls in period'}
              </div>
            </div>
            <div>
              <div className="text-[#475569] dark:text-[#94A3B8]">Outreach-restricted leads</div>
              <div className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                {data.snapshots.compliance.totalFlaggedLeads}
              </div>
            </div>
            <div>
              <div className="text-[#475569] dark:text-[#94A3B8]">Open support tickets</div>
              <div className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                {data.snapshots.tickets.activeTotal}
              </div>
            </div>
          </div>

          {/* Contextual Active Loan Products Drawer inside Telecaller My Work */}
          {showQuickProducts && (
            <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#2A3331] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  Active Loan Products — Quick Call Reference
                </h3>
                {onNavigateToLoanProducts && (
                  <button
                    type="button"
                    onClick={onNavigateToLoanProducts}
                    className="text-[11px] font-semibold text-[#00695C] dark:text-[#80D5C4] hover:underline"
                  >
                    Open full catalog
                  </button>
                )}
              </div>
              {isLoadingQuickProducts ? (
                <p className="text-xs text-[#475569] dark:text-[#94A3B8]">Loading active products...</p>
              ) : quickProducts.length === 0 ? (
                <p className="text-xs text-[#475569] dark:text-[#94A3B8]">No active loan products configured yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {quickProducts.map((prod: any) => (
                    <div
                      key={prod.id}
                      className="p-2.5 rounded-lg bg-[#F8FAF9] dark:bg-[#111514] border border-[#E2E8F0] dark:border-[#2A3331] text-xs"
                    >
                      <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">{prod.name}</div>
                      <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] mt-0.5 tabular-nums">
                        {prod.interestRateMin ?? '—'}% – {prod.interestRateMax ?? '—'}% p.a. · {prod.minTenureMonths ?? '—'}–{prod.maxTenureMonths ?? '—'}m
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      ) : null}

      {/* Owner also gets Workspace Configuration Readiness below Team Performance */}
      {effectiveRole === 'owner' && renderConfigurationReadinessSection()}

      {/* ===================================================================== */}
      {/* SECTION G: SECONDARY ANALYSIS — ACTIVITY TREND & HONEST DISCLOSURES   */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section
          id="dashboard-activity-trend"
          aria-labelledby="heading-activity-trend"
          className="xl:col-span-8 bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#2A3331] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="heading-activity-trend" className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
                Activity Trend ({data.period.label})
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                {data.dailyTrend.granularity === 'day' ? 'Daily' : 'Weekly'} leads created and calls completed from real workspace timestamps
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-3 text-[11px] text-[#475569] dark:text-[#94A3B8]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#00695C] dark:bg-[#80D5C4]" aria-hidden="true" />
                  <span>Leads</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-400 dark:bg-slate-500" aria-hidden="true" />
                  <span>Calls</span>
                </span>
              </div>
              <div className="flex items-center gap-1 bg-[#F1F5F4] dark:bg-[#1B2120] p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => setTrendDisplayMode('visual')}
                  aria-pressed={trendDisplayMode === 'visual'}
                  className={`h-7 px-2 rounded-md text-[11px] font-semibold ${
                    trendDisplayMode === 'visual'
                      ? 'bg-white dark:bg-[#242C2A] text-[#0F172A] dark:text-[#F1F5F9]'
                      : 'text-[#475569] dark:text-[#94A3B8]'
                  }`}
                >
                  Chart
                </button>
                <button
                  type="button"
                  onClick={() => setTrendDisplayMode('table')}
                  aria-pressed={trendDisplayMode === 'table'}
                  className={`h-7 px-2 rounded-md text-[11px] font-semibold ${
                    trendDisplayMode === 'table'
                      ? 'bg-white dark:bg-[#242C2A] text-[#0F172A] dark:text-[#F1F5F9]'
                      : 'text-[#475569] dark:text-[#94A3B8]'
                  }`}
                >
                  Table
                </button>
              </div>
            </div>
          </div>

          {trendDisplayMode === 'visual' ? (
            <div className="p-4">
              {data.dailyTrend.points.every((p) => p.leadsCreated === 0 && p.callsCompleted === 0) ? (
                <div className="py-8 text-center text-xs text-[#475569] dark:text-[#94A3B8]">
                  No leads created or calls logged during {data.period.label}.
                </div>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Activity trend chart"
                  className="overflow-x-auto"
                >
                  <div className="min-w-[320px] h-36 flex items-end gap-1.5 pt-4">
                    {data.dailyTrend.points.map((pt) => {
                      const leadH = Math.round((pt.leadsCreated / maxTrendValue) * 100);
                      const callH = Math.round((pt.callsCompleted / maxTrendValue) * 100);
                      return (
                        <div
                          key={pt.bucketKey}
                          title={`${pt.label}: ${pt.leadsCreated} leads created, ${pt.callsCompleted} calls completed, ${pt.messagesSent} messages`}
                          className="flex-1 min-w-[14px] flex flex-col items-center gap-1 h-full justify-end"
                        >
                          <div className="w-full flex-1 flex items-end justify-center gap-0.5">
                            <div
                              className="w-2/5 max-w-[12px] rounded-t-xs bg-[#00695C] dark:bg-[#80D5C4]"
                              style={{ height: `${pt.leadsCreated > 0 ? Math.max(leadH, 8) : 0}%` }}
                            />
                            <div
                              className="w-2/5 max-w-[12px] rounded-t-xs bg-slate-400 dark:bg-slate-500"
                              style={{ height: `${pt.callsCompleted > 0 ? Math.max(callH, 8) : 0}%` }}
                            />
                          </div>
                          {data.dailyTrend.points.length <= 14 && (
                            <span className="text-[10px] text-[#475569] dark:text-[#94A3B8] tabular-nums truncate max-w-full">
                              {pt.label}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <table className="sr-only">
                <caption>Activity trend for {data.period.label}</caption>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Leads Created</th>
                    <th scope="col">Calls Completed</th>
                    <th scope="col">Messages</th>
                  </tr>
                </thead>
                <tbody>
                  {data.dailyTrend.points.map((pt) => (
                    <tr key={pt.bucketKey}>
                      <td>{pt.label}</td>
                      <td>{pt.leadsCreated}</td>
                      <td>{pt.callsCompleted}</td>
                      <td>{pt.messagesSent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Activity trend data table"
              className="max-h-60 overflow-y-auto overflow-x-auto"
            >
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#2A3331] bg-[#F8FAF9] dark:bg-[#111514] text-[11px] font-semibold uppercase text-[#475569] dark:text-[#94A3B8]">
                    <th scope="col" className="px-4 py-2">Bucket</th>
                    <th scope="col" className="px-3 py-2 text-right">Leads Created</th>
                    <th scope="col" className="px-3 py-2 text-right">Calls Completed</th>
                    <th scope="col" className="px-4 py-2 text-right">Messages</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F4] dark:divide-[#202726]">
                  {data.dailyTrend.points.map((pt) => (
                    <tr key={pt.bucketKey}>
                      <td className="px-4 py-1.5 font-medium text-[#0F172A] dark:text-[#F1F5F9]">{pt.label}</td>
                      <td className="px-3 py-1.5 text-right">{pt.leadsCreated}</td>
                      <td className="px-3 py-1.5 text-right">{pt.callsCompleted}</td>
                      <td className="px-4 py-1.5 text-right">{pt.messagesSent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Secondary Operational Links & Honest Metric Disclosures */}
        <section
          aria-labelledby="heading-disclosures"
          className="xl:col-span-4 bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#2A3331] rounded-xl p-4 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <h2 id="heading-disclosures" className="text-sm font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
              Quick Navigation &amp; Data Scope
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {hasModule('reports') && onNavigateToReports && (
                <button
                  type="button"
                  onClick={onNavigateToReports}
                  className="p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3331] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] text-left text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center gap-2"
                >
                  <FileBarChart2 className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
                  <span>Reports</span>
                </button>
              )}
              {hasModule('support') && onNavigateToSupport && (
                <button
                  type="button"
                  onClick={onNavigateToSupport}
                  className="p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3331] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] text-left text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center justify-between gap-1"
                >
                  <span className="inline-flex items-center gap-2">
                    <LifeBuoy className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
                    <span>Support</span>
                  </span>
                  <span className="text-[11px] tabular-nums text-[#475569] dark:text-[#94A3B8]">
                    {data.snapshots.tickets.activeTotal}
                  </span>
                </button>
              )}
              {hasModule('compliance') && onNavigateToCompliance && (
                <button
                  type="button"
                  onClick={onNavigateToCompliance}
                  className="p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3331] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] text-left text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center justify-between gap-1"
                >
                  <span className="inline-flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
                    <span>Governance</span>
                  </span>
                  <span className="text-[11px] tabular-nums text-[#475569] dark:text-[#94A3B8]">
                    {data.snapshots.compliance.totalFlaggedLeads}
                  </span>
                </button>
              )}
              {hasModule('loan-products') && onNavigateToLoanProducts && (
                <button
                  type="button"
                  onClick={onNavigateToLoanProducts}
                  className="p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3331] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] text-left text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] inline-flex items-center gap-2"
                >
                  <Landmark className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
                  <span>Loan Products</span>
                </button>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#2A3331] space-y-1.5 text-[11px] text-[#475569] dark:text-[#94A3B8]">
            <p className="font-semibold text-[#0F172A] dark:text-[#E2E8F0] flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
              <span>Metric &amp; Financial Scope Disclosure</span>
            </p>
            <p>{data.disclosures.recognizedRevenue.reason}</p>
            <p>{data.disclosures.disbursedLoanValue.reason}</p>
          </div>
        </section>
      </div>
        </>
      )}
    </div>
  );
};
