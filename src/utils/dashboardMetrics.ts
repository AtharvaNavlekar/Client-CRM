import type {
  Call,
  ContactFrequencyRules,
  Lead,
  Message,
  PipelineStageConfig,
  Ticket,
  User,
} from '../types';

export type DashboardPeriodId =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'previous_month'
  | 'this_quarter'
  | 'custom';

export const DASHBOARD_PERIOD_OPTIONS: readonly {
  id: DashboardPeriodId;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'today', label: 'Today', shortLabel: 'Today' },
  { id: 'yesterday', label: 'Yesterday', shortLabel: 'Yesterday' },
  { id: 'last_7_days', label: 'Last 7 days', shortLabel: '7D' },
  { id: 'last_30_days', label: 'Last 30 days', shortLabel: '30D' },
  { id: 'this_month', label: 'This month', shortLabel: 'MTD' },
  { id: 'previous_month', label: 'Previous month', shortLabel: 'Prev Mo' },
  { id: 'this_quarter', label: 'This quarter', shortLabel: 'QTD' },
  { id: 'custom', label: 'Custom range', shortLabel: 'Custom' },
] as const;

export const ALLOWED_DASHBOARD_PERIODS = new Set<string>(
  DASHBOARD_PERIOD_OPTIONS.map((p) => p.id)
);

export const MAX_CUSTOM_RANGE_DAYS = 366;

export interface ResolvedPeriodRange {
  id: DashboardPeriodId;
  label: string;
  timezone: string;
  startIso: string;
  endIso: string;
  previousStartIso: string;
  previousEndIso: string;
  startDateKey: string; // YYYY-MM-DD in tenant timezone
  endDateKey: string;
  dayCount: number;
  isPartialPeriod: boolean;
}

export type ComparisonStatus =
  | 'comparable'
  | 'zero_prior_baseline'
  | 'no_activity'
  | 'insufficient_history';

export interface MetricComparison {
  status: ComparisonStatus;
  currentValue: number;
  priorValue: number | null;
  delta: number | null;
  percentChange: number | null;
  label: string;
}

export type FollowUpQueueStatus =
  | 'overdue'
  | 'due_today'
  | 'upcoming_only'
  | 'none_scheduled';

export type ActionItemKind =
  | 'overdue_followup'
  | 'ticket_urgent'
  | 'due_today_followup'
  | 'new_uncontacted'
  | 'unassigned_lead'
  | 'compliance_exception';

export type ActionItemPriority = 'critical' | 'high' | 'medium';

export interface DashboardActionItem {
  id: string;
  kind: ActionItemKind;
  priority: ActionItemPriority;
  title: string;
  recordName: string;
  recordId: string;
  entityType: 'lead' | 'ticket';
  assigneeName: string;
  stageOrStatus: string;
  dueAt: string | null;
  valueInr: number | null;
  reason: string;
  drilldownTarget: 'lead' | 'ticket' | 'leads_filter' | 'compliance';
  drilldownFilter?: string;
  outreachRestricted?: boolean;
  callRestricted?: boolean;
  restrictionReason?: string;
}

export interface PipelineStageMetric {
  id: string;
  title: string;
  order: number;
  category: 'active' | 'won' | 'lost';
  count: number;
  shareOfTotalPct: number;
  shareOfActivePct: number | null;
  opportunityValueInr: number;
  dotBg: string;
}

export interface FollowUpScheduleItem {
  leadId: string;
  leadName: string;
  leadPhone: string;
  stage: string;
  assigneeName: string;
  callbackReminder: string;
  bucket: 'overdue' | 'due_today' | 'upcoming';
  valueInr: number;
}

export interface RepPerformanceRow {
  repId: string;
  repName: string;
  role: string;
  teamId: string | null;
  callsInPeriod: number;
  connectedCallsInPeriod: number;
  connectRatePct: number | null;
  talkDurationSecondsInPeriod: number;
  messagesOutboundInPeriod: number;
  activeLeadsCount: number;
  overdueFollowUpsCount: number;
  dueTodayFollowUpsCount: number;
  wonCountInPeriod: number;
  wonOpportunityValueInrInPeriod: number;
}

export interface ActivityTrendPoint {
  bucketKey: string;
  label: string;
  leadsCreated: number;
  callsCompleted: number;
  messagesSent: number;
}

export interface UnavailableMetricDisclosure {
  status: 'unavailable' | 'unconfigured';
  label: string;
  reason: string;
}

export interface DashboardSummaryResponse {
  generatedAt: string;
  workspace: {
    tenantId: string;
    tenantName: string;
    timezone: string;
    actorRole: string;
    actorScope: string;
    actorUserId: string;
    actorName: string;
  };
  period: ResolvedPeriodRange;
  snapshots: {
    totalLeads: number;
    activeLeads: number;
    wonLeadsTotal: number;
    lostLeadsTotal: number;
    openPipelineValueInr: number;
    wonOpportunityValueAllTimeInr: number;
    lostOpportunityValueAllTimeInr: number;
    unassignedLeadsCount: number;
    newAwaitingFirstContactCount: number;
    followUps: {
      status: FollowUpQueueStatus;
      overdueCount: number;
      dueTodayCount: number;
      upcomingCount: number;
      unscheduledFollowUpStageCount: number;
      scheduledTotal: number;
    };
    tickets: {
      openCount: number;
      inProgressCount: number;
      highPriorityOpenCount: number;
      slaBreachedCount: number;
      activeTotal: number;
    };
    compliance: {
      cappedLeadsCount: number;
      nearCapLeadsCount: number;
      optedOutOrPausedCount: number;
      totalFlaggedLeads: number;
      quietHoursEnabled: boolean;
      quietHoursWindow: string;
      callCapSummary: string;
    };
  };
  periodMetrics: {
    leadsCreated: { value: number; comparison: MetricComparison };
    callsCompleted: { value: number; comparison: MetricComparison };
    connectedCalls: { value: number; connectRatePct: number | null };
    talkDurationSeconds: { value: number; comparison: MetricComparison };
    messagesTotal: {
      value: number;
      outbound: number;
      inbound: number;
      comparison: MetricComparison;
    };
    wonOpportunity: {
      count: number;
      valueInr: number;
      comparisonCount: MetricComparison;
      comparisonValue: MetricComparison;
      valueLabel: string;
    };
  };
  pipeline: {
    stages: PipelineStageMetric[];
    reconciledTotal: number;
    activeCount: number;
    wonCount: number;
    lostCount: number;
    openPipelineValueInr: number;
  };
  actionCenter: {
    totalItems: number;
    countsByKind: Record<ActionItemKind, number>;
    items: DashboardActionItem[];
  };
  followUpSchedule: {
    overdue: FollowUpScheduleItem[];
    dueToday: FollowUpScheduleItem[];
    upcoming: FollowUpScheduleItem[];
  };
  teamPerformance: {
    rows: RepPerformanceRow[];
    totals: {
      callsInPeriod: number;
      connectedCallsInPeriod: number;
      talkDurationSecondsInPeriod: number;
      messagesOutboundInPeriod: number;
      activeLeadsCount: number;
      overdueFollowUpsCount: number;
      wonCountInPeriod: number;
      wonOpportunityValueInrInPeriod: number;
    };
    targetsStatus: UnavailableMetricDisclosure;
  };
  dailyTrend: {
    granularity: 'day' | 'week';
    points: ActivityTrendPoint[];
  };
  operationsReadiness: {
    pipelineStagesCount: number;
    customFieldsCount: number;
    activeLoanProductsCount: number | null;
    inactiveLoanProductsCount: number | null;
    usersInScopeCount: number;
    teamsInScopeCount: number;
    recentAuditEventsCount: number | null;
  };
  disclosures: {
    recognizedRevenue: UnavailableMetricDisclosure;
    disbursedLoanValue: UnavailableMetricDisclosure;
    salesTargets: UnavailableMetricDisclosure;
  };
}

export const CONNECTED_CALL_OUTCOMES = new Set<string>([
  'connected',
  'interested',
  'follow-up',
  'converted',
  'callback requested',
  'call back later',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Formats an INR value in honest Indian numbering (Crore / Lakh / exact ₹)
 * while always returning the exact underlying INR formatted string for tooltips/accessibility.
 */
export function formatInrCompact(amount: number | null | undefined): {
  compact: string;
  exact: string;
  isValid: boolean;
} {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return { compact: 'Unavailable', exact: 'Value unavailable', isValid: false };
  }
  const exact = `₹${Math.round(amount).toLocaleString('en-IN')}`;
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 10_000_000) {
    return { compact: `${sign}₹${(abs / 10_000_000).toFixed(2)} Cr`, exact, isValid: true };
  }
  if (abs >= 100_000) {
    return { compact: `${sign}₹${(abs / 100_000).toFixed(2)} L`, exact, isValid: true };
  }
  return { compact: exact, exact, isValid: true };
}

export function formatDurationCompact(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '0m';
  }
  const rounded = Math.round(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  return `${secs}s`;
}

export function normalizeStageCategory(stage: string): 'active' | 'won' | 'lost' {
  const lower = (stage || '').trim().toLowerCase();
  if (lower === 'won' || lower === 'closed won' || lower === 'disbursed') return 'won';
  if (lower === 'lost' || lower === 'closed lost' || lower === 'rejected') return 'lost';
  return 'active';
}

/**
 * Resolve date parts (YYYY, MM, DD) in a given IANA timezone cleanly without external dependencies.
 */
export function getDatePartsInTimeZone(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const safeTz = validateTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value || date.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || date.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value || date.getUTCDate());
  return { year, month, day };
}

export function getHourInTimeZone(date: Date, timeZone: string): number {
  const safeTz = validateTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    hour: '2-digit',
    hour12: false,
  });
  const raw = Number(formatter.formatToParts(date).find((p) => p.type === 'hour')?.value ?? date.getUTCHours());
  return raw === 24 ? 0 : raw;
}

export function validateTimeZone(tz?: string | null): string {
  const candidate = (tz || '').trim() || 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    return candidate;
  } catch {
    return 'Asia/Kolkata';
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function addCalendarDays(year: number, month: number, day: number, deltaDays: number): { year: number; month: number; day: number } {
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

function getTimeZoneOffsetMs(utcDate: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = dtf.formatToParts(utcDate);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const hour = get('hour') === 24 ? 0 : get('hour');
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));
  const truncatedUtcMs = Math.floor(utcDate.getTime() / 1000) * 1000;
  return asUtc - truncatedUtcMs;
}

export function zonedWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string
): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  const offset = getTimeZoneOffsetMs(guess, timeZone);
  return new Date(guess.getTime() - offset);
}

export function parseCustomDateYmd(value: string): { year: number; month: number; day: number } | null {
  if (!ISO_DATE_RE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() + 1 !== m || probe.getUTCDate() !== d) {
    return null;
  }
  return { year: y, month: m, day: d };
}

export function resolveDashboardPeriod(
  periodId: DashboardPeriodId,
  options: {
    now?: Date;
    timezone?: string;
    customStartDate?: string;
    customEndDate?: string;
  } = {}
): { ok: true; range: ResolvedPeriodRange } | { ok: false; error: string } {
  const tz = validateTimeZone(options.timezone);
  const now = options.now ? new Date(options.now.getTime()) : new Date();
  const today = getDatePartsInTimeZone(now, tz);

  let startYmd: { year: number; month: number; day: number };
  let endYmd: { year: number; month: number; day: number };
  let label: string;
  let isPartialPeriod = false;

  switch (periodId) {
    case 'today':
      startYmd = today;
      endYmd = today;
      label = 'Today';
      isPartialPeriod = true;
      break;
    case 'yesterday': {
      const yest = addCalendarDays(today.year, today.month, today.day, -1);
      startYmd = yest;
      endYmd = yest;
      label = 'Yesterday';
      break;
    }
    case 'last_7_days':
      startYmd = addCalendarDays(today.year, today.month, today.day, -6);
      endYmd = today;
      label = 'Last 7 days';
      isPartialPeriod = true;
      break;
    case 'last_30_days':
      startYmd = addCalendarDays(today.year, today.month, today.day, -29);
      endYmd = today;
      label = 'Last 30 days';
      isPartialPeriod = true;
      break;
    case 'this_month':
      startYmd = { year: today.year, month: today.month, day: 1 };
      endYmd = today;
      label = 'This month';
      isPartialPeriod = true;
      break;
    case 'previous_month': {
      const firstOfThisMonth = new Date(Date.UTC(today.year, today.month - 1, 1));
      const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 86_400_000);
      startYmd = { year: lastOfPrevMonth.getUTCFullYear(), month: lastOfPrevMonth.getUTCMonth() + 1, day: 1 };
      endYmd = {
        year: lastOfPrevMonth.getUTCFullYear(),
        month: lastOfPrevMonth.getUTCMonth() + 1,
        day: lastOfPrevMonth.getUTCDate(),
      };
      label = 'Previous month';
      break;
    }
    case 'this_quarter': {
      const qStartMonth = Math.floor((today.month - 1) / 3) * 3 + 1;
      startYmd = { year: today.year, month: qStartMonth, day: 1 };
      endYmd = today;
      label = 'This quarter';
      isPartialPeriod = true;
      break;
    }
    case 'custom': {
      if (!options.customStartDate || !options.customEndDate) {
        return { ok: false, error: 'Custom date range requires both startDate and endDate (YYYY-MM-DD).' };
      }
      const parsedStart = parseCustomDateYmd(options.customStartDate);
      const parsedEnd = parseCustomDateYmd(options.customEndDate);
      if (!parsedStart || !parsedEnd) {
        return { ok: false, error: 'Custom dates must be valid calendar dates in YYYY-MM-DD format.' };
      }
      const startUtcDay = Date.UTC(parsedStart.year, parsedStart.month - 1, parsedStart.day);
      const endUtcDay = Date.UTC(parsedEnd.year, parsedEnd.month - 1, parsedEnd.day);
      if (startUtcDay > endUtcDay) {
        return { ok: false, error: 'startDate must be on or before endDate.' };
      }
      const spanDays = Math.floor((endUtcDay - startUtcDay) / 86_400_000) + 1;
      if (spanDays > MAX_CUSTOM_RANGE_DAYS) {
        return { ok: false, error: `Custom date range cannot exceed ${MAX_CUSTOM_RANGE_DAYS} days.` };
      }
      const todayKey = formatYmd(today.year, today.month, today.day);
      const startKey = formatYmd(parsedStart.year, parsedStart.month, parsedStart.day);
      if (startKey > todayKey) {
        return { ok: false, error: 'startDate cannot be in the future.' };
      }
      startYmd = parsedStart;
      endYmd = parsedEnd;
      label = `${startKey} to ${formatYmd(endYmd.year, endYmd.month, endYmd.day)}`;
      isPartialPeriod = formatYmd(endYmd.year, endYmd.month, endYmd.day) >= todayKey;
      break;
    }
    default:
      return { ok: false, error: `Unsupported reporting period: ${String(periodId)}` };
  }

  const startUtc = zonedWallTimeToUtc(startYmd.year, startYmd.month, startYmd.day, 0, 0, 0, 0, tz);
  const endOfEndDayUtc = zonedWallTimeToUtc(endYmd.year, endYmd.month, endYmd.day, 23, 59, 59, 999, tz);
  const effectiveEndUtc = isPartialPeriod && endOfEndDayUtc.getTime() > now.getTime() ? now : endOfEndDayUtc;

  const startUtcDayMs = Date.UTC(startYmd.year, startYmd.month - 1, startYmd.day);
  const endUtcDayMs = Date.UTC(endYmd.year, endYmd.month - 1, endYmd.day);
  const dayCount = Math.max(1, Math.floor((endUtcDayMs - startUtcDayMs) / 86_400_000) + 1);

  // Compute immediately preceding equivalent period
  const prevEndYmd = addCalendarDays(startYmd.year, startYmd.month, startYmd.day, -1);
  const prevStartYmd = addCalendarDays(prevEndYmd.year, prevEndYmd.month, prevEndYmd.day, -(dayCount - 1));
  const previousStartUtc = zonedWallTimeToUtc(prevStartYmd.year, prevStartYmd.month, prevStartYmd.day, 0, 0, 0, 0, tz);
  const previousEndUtc = zonedWallTimeToUtc(prevEndYmd.year, prevEndYmd.month, prevEndYmd.day, 23, 59, 59, 999, tz);

  return {
    ok: true,
    range: {
      id: periodId,
      label,
      timezone: tz,
      startIso: startUtc.toISOString(),
      endIso: effectiveEndUtc.toISOString(),
      previousStartIso: previousStartUtc.toISOString(),
      previousEndIso: previousEndUtc.toISOString(),
      startDateKey: formatYmd(startYmd.year, startYmd.month, startYmd.day),
      endDateKey: formatYmd(endYmd.year, endYmd.month, endYmd.day),
      dayCount,
      isPartialPeriod,
    },
  };
}

function parseIsoMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function buildMetricComparison(
  currentValue: number,
  priorValue: number,
  earliestRecordMs: number | null,
  previousEndMs: number
): MetricComparison {
  if (earliestRecordMs === null || earliestRecordMs > previousEndMs) {
    return {
      status: 'insufficient_history',
      currentValue,
      priorValue: null,
      delta: null,
      percentChange: null,
      label: 'Insufficient prior-period data',
    };
  }
  if (priorValue === 0 && currentValue === 0) {
    return {
      status: 'no_activity',
      currentValue: 0,
      priorValue: 0,
      delta: 0,
      percentChange: null,
      label: 'No activity vs prior period',
    };
  }
  if (priorValue === 0 && currentValue > 0) {
    return {
      status: 'zero_prior_baseline',
      currentValue,
      priorValue: 0,
      delta: currentValue,
      percentChange: null,
      label: 'No prior-period baseline',
    };
  }
  const delta = currentValue - priorValue;
  const percentChange = Number(((delta / priorValue) * 100).toFixed(1));
  const sign = percentChange > 0 ? '+' : '';
  return {
    status: 'comparable',
    currentValue,
    priorValue,
    delta,
    percentChange,
    label: `${sign}${percentChange}% vs prior period`,
  };
}

export interface ComputeDashboardInput {
  tenantId: string;
  tenantName: string;
  timezone: string;
  actorRole: string;
  actorScope: string;
  actorUserId: string;
  actorName: string;
  period: ResolvedPeriodRange;
  now?: Date;
  leads: Lead[];
  calls: Call[];
  messages: Message[];
  tickets: Ticket[];
  users: User[];
  teamsCount: number;
  pipelineStages: PipelineStageConfig[];
  customFieldsCount: number;
  complianceRules: ContactFrequencyRules | null;
  loanProductsCounts: { active: number; inactive: number } | null;
  recentAuditEventsCount: number | null;
  /** Optional SQL-computed overrides so callers can pass period-bounded calls/messages without losing history metadata. */
  earliestCallMsOverride?: number | null;
  earliestMsgMsOverride?: number | null;
  contactedLeadIdsOverride?: ReadonlySet<string>;
}

const DEFAULT_STAGE_CONFIGS: PipelineStageConfig[] = [
  { id: 'New', title: 'New', order: 1, color: 'text-sky-700', dotBg: 'bg-sky-600' },
  { id: 'Contacted', title: 'Contacted', order: 2, color: 'text-indigo-700', dotBg: 'bg-indigo-600' },
  { id: 'Follow-up', title: 'Follow-up', order: 3, color: 'text-amber-700', dotBg: 'bg-amber-600' },
  { id: 'Negotiation', title: 'Negotiation', order: 4, color: 'text-violet-700', dotBg: 'bg-violet-600' },
  { id: 'Won', title: 'Won', order: 5, color: 'text-emerald-700', dotBg: 'bg-emerald-600' },
  { id: 'Lost', title: 'Lost', order: 6, color: 'text-slate-600', dotBg: 'bg-slate-500' },
];

export function computeDashboardSummary(input: ComputeDashboardInput): DashboardSummaryResponse {
  const now = input.now ? new Date(input.now.getTime()) : new Date();
  const nowMs = now.getTime();
  const tz = validateTimeZone(input.timezone);
  const todayParts = getDatePartsInTimeZone(now, tz);
  const endOfTodayMs = zonedWallTimeToUtc(
    todayParts.year,
    todayParts.month,
    todayParts.day,
    23,
    59,
    59,
    999,
    tz
  ).getTime();

  const startMs = Date.parse(input.period.startIso);
  const endMs = Date.parse(input.period.endIso);
  const prevStartMs = Date.parse(input.period.previousStartIso);
  const prevEndMs = Date.parse(input.period.previousEndIso);

  const inCurrentPeriod = (iso?: string | null): boolean => {
    const ms = parseIsoMs(iso);
    return ms !== null && ms >= startMs && ms <= endMs;
  };
  const inPreviousPeriod = (iso?: string | null): boolean => {
    const ms = parseIsoMs(iso);
    return ms !== null && ms >= prevStartMs && ms <= prevEndMs;
  };

  // Determine earliest observed timestamp per domain so comparisons never fabricate trends without history
  const findEarliestMs = (isos: (string | null | undefined)[]): number | null => {
    let min: number | null = null;
    for (const iso of isos) {
      const ms = parseIsoMs(iso);
      if (ms !== null && (min === null || ms < min)) min = ms;
    }
    return min;
  };

  const earliestLeadMs = findEarliestMs(input.leads.map((l) => l.createdDate));
  const earliestCallMs =
    input.earliestCallMsOverride !== undefined
      ? input.earliestCallMsOverride
      : findEarliestMs(input.calls.map((c) => c.timestamp));
  const earliestMsgMs =
    input.earliestMsgMsOverride !== undefined
      ? input.earliestMsgMsOverride
      : findEarliestMs(input.messages.map((m) => m.timestamp));

  // Index calls & outbound messages by leadId to detect genuinely uncontacted New leads
  const contactedLeadIds = new Set<string>(input.contactedLeadIdsOverride ?? []);
  if (!input.contactedLeadIdsOverride) {
    for (const call of input.calls) {
      if (call.leadId) contactedLeadIds.add(call.leadId);
    }
    for (const msg of input.messages) {
      if (msg.leadId && msg.direction === 'outbound') contactedLeadIds.add(msg.leadId);
    }
  }

  const userDirectory = new Map<string, User>();
  for (const u of input.users) {
    userDirectory.set(u.id, u);
  }

  // 1. Current-state lead snapshots & follow-up classification
  let activeLeads = 0;
  let wonLeadsTotal = 0;
  let lostLeadsTotal = 0;
  let openPipelineValueInr = 0;
  let wonOpportunityValueAllTimeInr = 0;
  let lostOpportunityValueAllTimeInr = 0;
  let unassignedLeadsCount = 0;
  let newAwaitingFirstContactCount = 0;
  let unscheduledFollowUpStageCount = 0;
  let cappedLeadsCount = 0;
  let nearCapLeadsCount = 0;
  let optedOutOrPausedCount = 0;

  const overdueFollowUps: FollowUpScheduleItem[] = [];
  const dueTodayFollowUps: FollowUpScheduleItem[] = [];
  const upcomingFollowUps: FollowUpScheduleItem[] = [];
  const actionItems: DashboardActionItem[] = [];

  for (const lead of input.leads) {
    const val = Number.isFinite(Number(lead.value)) ? Number(lead.value) : 0;
    const cat = normalizeStageCategory(lead.stage);

    if (cat === 'won') {
      wonLeadsTotal += 1;
      wonOpportunityValueAllTimeInr += val;
    } else if (cat === 'lost') {
      lostLeadsTotal += 1;
      lostOpportunityValueAllTimeInr += val;
    } else {
      activeLeads += 1;
      openPipelineValueInr += val;
    }

    const hasAssignee = Boolean(lead.assignedRepId && lead.assignedRepId.trim().length > 0);
    const assigneeLabel =
      lead.assignedRepName ||
      (lead.assignedRepId ? userDirectory.get(lead.assignedRepId)?.name : undefined) ||
      'Unassigned';

    const isOptedOut = Boolean(lead.preferences?.isOptedOut);
    const isBlocked = Boolean(lead.preferences?.blockedReason);
    const isPaused30Days = Boolean(lead.preferences?.isPaused30Days);
    const isCapped = lead.fatigueStatus === 'capped';
    const isWhatsAppOnly = lead.preferences?.preferredChannel === 'WhatsApp';
    const isOutreachRestricted = isOptedOut || isBlocked || isPaused30Days || isCapped;
    const isCallRestricted = isOutreachRestricted || isWhatsAppOnly;
    const restrictionReason = isBlocked
      ? 'Lead is blocked from outreach.'
      : isOptedOut
      ? 'Lead opted out of outreach.'
      : isPaused30Days
      ? 'Lead outreach is paused for 30 days.'
      : isCapped
      ? 'Lead reached configured contact frequency limit.'
      : isWhatsAppOnly
      ? 'Lead prefers WhatsApp-only contact; voice calling disabled.'
      : undefined;

    if (!hasAssignee && cat === 'active') {
      unassignedLeadsCount += 1;
      actionItems.push({
        id: `unassigned-${lead.id}`,
        kind: 'unassigned_lead',
        priority: 'high',
        title: 'Unassigned active lead',
        recordName: lead.name,
        recordId: lead.id,
        entityType: 'lead',
        assigneeName: 'Unassigned',
        stageOrStatus: lead.stage,
        dueAt: lead.createdDate || null,
        valueInr: val > 0 ? val : null,
        reason: 'Lead has no assigned representative.',
        drilldownTarget: 'lead',
        drilldownFilter: 'unassigned',
        outreachRestricted: isOutreachRestricted || undefined,
        callRestricted: isCallRestricted || undefined,
        restrictionReason,
      });
    }

    // Never recommend first-contact outreach for opted-out, blocked, paused, or frequency-capped leads
    if (
      cat === 'active' &&
      !isOutreachRestricted &&
      lead.stage.trim().toLowerCase() === 'new' &&
      !contactedLeadIds.has(lead.id)
    ) {
      newAwaitingFirstContactCount += 1;
      actionItems.push({
        id: `uncontacted-${lead.id}`,
        kind: 'new_uncontacted',
        priority: 'medium',
        title: 'New lead awaiting first contact',
        recordName: lead.name,
        recordId: lead.id,
        entityType: 'lead',
        assigneeName: assigneeLabel,
        stageOrStatus: lead.stage,
        dueAt: lead.createdDate || null,
        valueInr: val > 0 ? val : null,
        reason: isWhatsAppOnly
          ? 'No logged outbound WhatsApp messages recorded yet (voice calling restricted).'
          : 'No logged calls or outbound messages recorded yet.',
        drilldownTarget: 'lead',
        drilldownFilter: 'New',
        callRestricted: isCallRestricted || undefined,
        restrictionReason,
      });
    }

    // Follow-up classification strictly from real callbackReminder ISO timestamps
    if (cat === 'active') {
      const cbMs = parseIsoMs(lead.callbackReminder);
      if (cbMs !== null && lead.callbackReminder) {
        if (cbMs < nowMs) {
          overdueFollowUps.push({
            leadId: lead.id,
            leadName: lead.name,
            leadPhone: lead.phone,
            stage: lead.stage,
            assigneeName: assigneeLabel,
            callbackReminder: lead.callbackReminder,
            bucket: 'overdue',
            valueInr: val,
          });
          actionItems.push({
            id: `overdue-${lead.id}`,
            kind: 'overdue_followup',
            priority: 'critical',
            title: isOutreachRestricted ? 'Overdue follow-up (outreach restricted)' : 'Overdue follow-up',
            recordName: lead.name,
            recordId: lead.id,
            entityType: 'lead',
            assigneeName: assigneeLabel,
            stageOrStatus: lead.stage,
            dueAt: lead.callbackReminder,
            valueInr: val > 0 ? val : null,
            reason: isOutreachRestricted
              ? restrictionReason || 'Scheduled callback time passed, but outreach is restricted.'
              : 'Scheduled callback reminder time has passed.',
            drilldownTarget: isOutreachRestricted ? 'compliance' : 'lead',
            drilldownFilter: 'Follow-up',
            outreachRestricted: isOutreachRestricted || undefined,
            callRestricted: isCallRestricted || undefined,
            restrictionReason,
          });
        } else if (cbMs <= endOfTodayMs) {
          dueTodayFollowUps.push({
            leadId: lead.id,
            leadName: lead.name,
            leadPhone: lead.phone,
            stage: lead.stage,
            assigneeName: assigneeLabel,
            callbackReminder: lead.callbackReminder,
            bucket: 'due_today',
            valueInr: val,
          });
          actionItems.push({
            id: `due-today-${lead.id}`,
            kind: 'due_today_followup',
            priority: 'high',
            title: isOutreachRestricted ? 'Follow-up due today (outreach restricted)' : 'Follow-up due today',
            recordName: lead.name,
            recordId: lead.id,
            entityType: 'lead',
            assigneeName: assigneeLabel,
            stageOrStatus: lead.stage,
            dueAt: lead.callbackReminder,
            valueInr: val > 0 ? val : null,
            reason: isOutreachRestricted
              ? restrictionReason || 'Scheduled callback is due today, but outreach is restricted.'
              : 'Scheduled callback due before end of today.',
            drilldownTarget: isOutreachRestricted ? 'compliance' : 'lead',
            drilldownFilter: 'Follow-up',
            outreachRestricted: isOutreachRestricted || undefined,
            callRestricted: isCallRestricted || undefined,
            restrictionReason,
          });
        } else {
          upcomingFollowUps.push({
            leadId: lead.id,
            leadName: lead.name,
            leadPhone: lead.phone,
            stage: lead.stage,
            assigneeName: assigneeLabel,
            callbackReminder: lead.callbackReminder,
            bucket: 'upcoming',
            valueInr: val,
          });
        }
      } else if (lead.stage.trim().toLowerCase() === 'follow-up') {
        unscheduledFollowUpStageCount += 1;
      }
    }

    // Compliance exceptions
    const isOptedOutOrPaused = isOptedOut || isPaused30Days || isBlocked;
    if (isCapped) cappedLeadsCount += 1;
    else if (lead.fatigueStatus === 'near_cap') nearCapLeadsCount += 1;
    if (isOptedOutOrPaused) optedOutOrPausedCount += 1;

    if (isOutreachRestricted) {
      actionItems.push({
        id: `compliance-${lead.id}`,
        kind: 'compliance_exception',
        priority: 'medium',
        title: isBlocked
          ? 'Outreach blocked'
          : isOptedOutOrPaused
          ? 'Opt-out / outreach pause active'
          : 'Contact frequency cap reached',
        recordName: lead.name,
        recordId: lead.id,
        entityType: 'lead',
        assigneeName: assigneeLabel,
        stageOrStatus: lead.stage,
        dueAt: lead.updatedAt || lead.createdDate || null,
        valueInr: val > 0 ? val : null,
        reason:
          restrictionReason ||
          (isOptedOutOrPaused
            ? 'Lead opted out or paused outreach for 30 days.'
            : 'Lead reached configured contact frequency limit.'),
        drilldownTarget: 'compliance',
        outreachRestricted: true,
        callRestricted: true,
        restrictionReason,
      });
    }
  }

  overdueFollowUps.sort((a, b) => Date.parse(a.callbackReminder) - Date.parse(b.callbackReminder));
  dueTodayFollowUps.sort((a, b) => Date.parse(a.callbackReminder) - Date.parse(b.callbackReminder));
  upcomingFollowUps.sort((a, b) => Date.parse(a.callbackReminder) - Date.parse(b.callbackReminder));

  const followUpStatus: FollowUpQueueStatus =
    overdueFollowUps.length > 0
      ? 'overdue'
      : dueTodayFollowUps.length > 0
      ? 'due_today'
      : upcomingFollowUps.length > 0
      ? 'upcoming_only'
      : 'none_scheduled';

  // 2. Support ticket exceptions
  let openTickets = 0;
  let inProgressTickets = 0;
  let highPriorityOpenTickets = 0;
  let slaBreachedTickets = 0;

  for (const ticket of input.tickets) {
    const statusLower = (ticket.status || '').toLowerCase();
    if (statusLower === 'resolved' || statusLower === 'closed') continue;
    if (statusLower === 'open') openTickets += 1;
    else inProgressTickets += 1;

    const isHigh = (ticket.priority || '').toLowerCase() === 'high';
    const slaMs = parseIsoMs(ticket.slaDueTime);
    const isSlaBreached = slaMs !== null && slaMs < nowMs;
    if (isHigh) highPriorityOpenTickets += 1;
    if (isSlaBreached) slaBreachedTickets += 1;

    if (isHigh || isSlaBreached) {
      const ticketAssignee = ticket.assignedRepId
        ? userDirectory.get(ticket.assignedRepId)?.name || ticket.assignedRepId
        : 'Unassigned';
      actionItems.push({
        id: `ticket-${ticket.id}`,
        kind: 'ticket_urgent',
        priority: isSlaBreached ? 'critical' : 'high',
        title: isSlaBreached ? 'Support ticket past SLA' : 'High-priority support ticket',
        recordName: ticket.subject,
        recordId: ticket.id,
        entityType: 'ticket',
        assigneeName: ticketAssignee,
        stageOrStatus: `${ticket.priority} · ${ticket.status}`,
        dueAt: ticket.slaDueTime || null,
        valueInr: null,
        reason: isSlaBreached
          ? 'Ticket target response time has elapsed.'
          : 'Open high-priority escalation requiring resolution.',
        drilldownTarget: 'ticket',
      });
    }
  }

  // Sort action center deterministically: critical -> high -> medium, then dueAt ascending
  const priorityWeight: Record<ActionItemPriority, number> = { critical: 0, high: 1, medium: 2 };
  actionItems.sort((a, b) => {
    const pDiff = priorityWeight[a.priority] - priorityWeight[b.priority];
    if (pDiff !== 0) return pDiff;
    const aMs = parseIsoMs(a.dueAt) ?? Number.MAX_SAFE_INTEGER;
    const bMs = parseIsoMs(b.dueAt) ?? Number.MAX_SAFE_INTEGER;
    return aMs - bMs;
  });

  const countsByKind: Record<ActionItemKind, number> = {
    overdue_followup: 0,
    ticket_urgent: 0,
    due_today_followup: 0,
    new_uncontacted: 0,
    unassigned_lead: 0,
    compliance_exception: 0,
  };
  for (const item of actionItems) {
    countsByKind[item.kind] += 1;
  }

  // 3. Period-scoped activity metrics & comparisons
  const leadsCreatedCurr = input.leads.filter((l) => inCurrentPeriod(l.createdDate)).length;
  const leadsCreatedPrev = input.leads.filter((l) => inPreviousPeriod(l.createdDate)).length;

  const callsCurr = input.calls.filter((c) => inCurrentPeriod(c.timestamp));
  const callsPrev = input.calls.filter((c) => inPreviousPeriod(c.timestamp));
  const connectedCallsCurr = callsCurr.filter((c) =>
    CONNECTED_CALL_OUTCOMES.has((c.outcome || '').trim().toLowerCase())
  ).length;
  const connectRatePct =
    callsCurr.length > 0 ? Number(((connectedCallsCurr / callsCurr.length) * 100).toFixed(1)) : null;

  const talkDurationCurr = callsCurr.reduce((sum, c) => sum + (Number(c.duration) || 0), 0);
  const talkDurationPrev = callsPrev.reduce((sum, c) => sum + (Number(c.duration) || 0), 0);

  const msgsCurr = input.messages.filter((m) => inCurrentPeriod(m.timestamp));
  const msgsPrev = input.messages.filter((m) => inPreviousPeriod(m.timestamp));
  const msgsOutboundCurr = msgsCurr.filter((m) => m.direction === 'outbound').length;
  const msgsInboundCurr = msgsCurr.filter((m) => m.direction === 'inbound').length;

  const wonLeadsInCurr = input.leads.filter(
    (l) => normalizeStageCategory(l.stage) === 'won' && inCurrentPeriod(l.updatedAt || l.createdDate)
  );
  const wonLeadsInPrev = input.leads.filter(
    (l) => normalizeStageCategory(l.stage) === 'won' && inPreviousPeriod(l.updatedAt || l.createdDate)
  );
  const wonValCurr = wonLeadsInCurr.reduce((sum, l) => sum + (Number(l.value) || 0), 0);
  const wonValPrev = wonLeadsInPrev.reduce((sum, l) => sum + (Number(l.value) || 0), 0);

  // 4. Pipeline Intelligence driven by actual tenant workflow config (+ any extra stages on leads so totals reconcile 100%)
  const configuredStages =
    input.pipelineStages.length > 0
      ? [...input.pipelineStages].sort((a, b) => a.order - b.order)
      : DEFAULT_STAGE_CONFIGS;

  const stageMap = new Map<string, PipelineStageMetric>();
  for (const cfg of configuredStages) {
    stageMap.set(cfg.id, {
      id: cfg.id,
      title: cfg.title || cfg.id,
      order: cfg.order,
      category: normalizeStageCategory(cfg.id),
      count: 0,
      shareOfTotalPct: 0,
      shareOfActivePct: normalizeStageCategory(cfg.id) === 'active' ? 0 : null,
      opportunityValueInr: 0,
      dotBg: cfg.dotBg || 'bg-teal-600',
    });
  }

  for (const lead of input.leads) {
    const stageKey = lead.stage || 'Unassigned Stage';
    let entry = stageMap.get(stageKey);
    if (!entry) {
      const cat = normalizeStageCategory(stageKey);
      entry = {
        id: stageKey,
        title: stageKey,
        order: stageMap.size + 1,
        category: cat,
        count: 0,
        shareOfTotalPct: 0,
        shareOfActivePct: cat === 'active' ? 0 : null,
        opportunityValueInr: 0,
        dotBg: 'bg-slate-500',
      };
      stageMap.set(stageKey, entry);
    }
    entry.count += 1;
    entry.opportunityValueInr += Number.isFinite(Number(lead.value)) ? Number(lead.value) : 0;
  }

  const totalLeadsCount = input.leads.length;
  const pipelineStageMetrics = Array.from(stageMap.values())
    .sort((a, b) => a.order - b.order)
    .map((stage) => ({
      ...stage,
      shareOfTotalPct: totalLeadsCount > 0 ? Number(((stage.count / totalLeadsCount) * 100).toFixed(1)) : 0,
      shareOfActivePct:
        stage.category === 'active'
          ? activeLeads > 0
            ? Number(((stage.count / activeLeads) * 100).toFixed(1))
            : 0
          : null,
    }));

  const reconciledTotal = pipelineStageMetrics.reduce((sum, s) => sum + s.count, 0);

  // 5. Team / Rep Performance strictly scoped to authorized users/records
  const repMap = new Map<string, RepPerformanceRow>();
  const ensureRep = (repId: string, fallbackName?: string): RepPerformanceRow => {
    let row = repMap.get(repId);
    if (!row) {
      const user = userDirectory.get(repId);
      row = {
        repId,
        repName: user?.name || fallbackName || repId,
        role: user?.role || 'telecaller',
        teamId: user?.teamId || null,
        callsInPeriod: 0,
        connectedCallsInPeriod: 0,
        connectRatePct: null,
        talkDurationSecondsInPeriod: 0,
        messagesOutboundInPeriod: 0,
        activeLeadsCount: 0,
        overdueFollowUpsCount: 0,
        dueTodayFollowUpsCount: 0,
        wonCountInPeriod: 0,
        wonOpportunityValueInrInPeriod: 0,
      };
      repMap.set(repId, row);
    }
    return row;
  };

  for (const user of input.users) {
    if (['telecaller', 'tl', 'tl_head', 'owner'].includes(user.role)) {
      ensureRep(user.id, user.name);
    }
  }

  const leadOwnerMap = new Map<string, { repId: string; repName: string }>();
  for (const lead of input.leads) {
    if (lead.assignedRepId) {
      leadOwnerMap.set(lead.id, { repId: lead.assignedRepId, repName: lead.assignedRepName || lead.assignedRepId });
      const row = ensureRep(lead.assignedRepId, lead.assignedRepName);
      const cat = normalizeStageCategory(lead.stage);
      if (cat === 'active') {
        row.activeLeadsCount += 1;
        const cbMs = parseIsoMs(lead.callbackReminder);
        if (cbMs !== null) {
          if (cbMs < nowMs) row.overdueFollowUpsCount += 1;
          else if (cbMs <= endOfTodayMs) row.dueTodayFollowUpsCount += 1;
        }
      } else if (cat === 'won' && inCurrentPeriod(lead.updatedAt || lead.createdDate)) {
        row.wonCountInPeriod += 1;
        row.wonOpportunityValueInrInPeriod += Number(lead.value) || 0;
      }
    }
  }

  for (const call of callsCurr) {
    if (!call.repId) continue;
    const row = ensureRep(call.repId, call.repName);
    row.callsInPeriod += 1;
    if (CONNECTED_CALL_OUTCOMES.has((call.outcome || '').trim().toLowerCase())) {
      row.connectedCallsInPeriod += 1;
    }
    row.talkDurationSecondsInPeriod += Number(call.duration) || 0;
  }

  const userNameById = new Map<string, string>();
  for (const user of input.users) {
    if (user?.id) userNameById.set(user.id, user.name || 'Unknown Rep');
  }

  for (const msg of msgsCurr) {
    if (msg.direction !== 'outbound') continue;
    const msgRepId = typeof msg.repId === 'string' && msg.repId.trim() ? msg.repId.trim() : null;
    if (msgRepId) {
      const row = ensureRep(msgRepId, userNameById.get(msgRepId) || 'Unknown Rep');
      row.messagesOutboundInPeriod += 1;
      continue;
    }
    const owner = leadOwnerMap.get(msg.leadId);
    if (!owner) continue;
    const row = ensureRep(owner.repId, owner.repName);
    row.messagesOutboundInPeriod += 1;
  }

  const repRows = Array.from(repMap.values())
    .map((r) => ({
      ...r,
      connectRatePct:
        r.callsInPeriod > 0 ? Number(((r.connectedCallsInPeriod / r.callsInPeriod) * 100).toFixed(1)) : null,
    }))
    .filter(
      (r) =>
        r.callsInPeriod > 0 ||
        r.activeLeadsCount > 0 ||
        r.wonCountInPeriod > 0 ||
        r.messagesOutboundInPeriod > 0 ||
        r.repId === input.actorUserId
    )
    .sort((a, b) => {
      if (b.callsInPeriod !== a.callsInPeriod) return b.callsInPeriod - a.callsInPeriod;
      if (b.wonOpportunityValueInrInPeriod !== a.wonOpportunityValueInrInPeriod) {
        return b.wonOpportunityValueInrInPeriod - a.wonOpportunityValueInrInPeriod;
      }
      return b.activeLeadsCount - a.activeLeadsCount;
    });

  const teamTotals = repRows.reduce(
    (acc, r) => ({
      callsInPeriod: acc.callsInPeriod + r.callsInPeriod,
      connectedCallsInPeriod: acc.connectedCallsInPeriod + r.connectedCallsInPeriod,
      talkDurationSecondsInPeriod: acc.talkDurationSecondsInPeriod + r.talkDurationSecondsInPeriod,
      messagesOutboundInPeriod: acc.messagesOutboundInPeriod + r.messagesOutboundInPeriod,
      activeLeadsCount: acc.activeLeadsCount + r.activeLeadsCount,
      overdueFollowUpsCount: acc.overdueFollowUpsCount + r.overdueFollowUpsCount,
      wonCountInPeriod: acc.wonCountInPeriod + r.wonCountInPeriod,
      wonOpportunityValueInrInPeriod: acc.wonOpportunityValueInrInPeriod + r.wonOpportunityValueInrInPeriod,
    }),
    {
      callsInPeriod: 0,
      connectedCallsInPeriod: 0,
      talkDurationSecondsInPeriod: 0,
      messagesOutboundInPeriod: 0,
      activeLeadsCount: 0,
      overdueFollowUpsCount: 0,
      wonCountInPeriod: 0,
      wonOpportunityValueInrInPeriod: 0,
    }
  );

  // 6. Daily (or weekly for > 62 days) activity trend for selected period
  const granularity: 'day' | 'week' = input.period.dayCount > 62 ? 'week' : 'day';
  const trendMap = new Map<string, ActivityTrendPoint>();
  const parsedRangeStart = parseCustomDateYmd(input.period.startDateKey)!;
  const maxBuckets = Math.min(input.period.dayCount, MAX_CUSTOM_RANGE_DAYS);

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const getBucketForYmd = (ymd: { year: number; month: number; day: number }): { key: string; label: string } => {
    if (granularity === 'day') {
      const key = formatYmd(ymd.year, ymd.month, ymd.day);
      return { key, label: `${ymd.day} ${monthNames[ymd.month - 1]}` };
    }
    const utc = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day));
    const dow = (utc.getUTCDay() + 6) % 7; // Monday = 0
    const monday = addCalendarDays(ymd.year, ymd.month, ymd.day, -dow);
    const key = formatYmd(monday.year, monday.month, monday.day);
    return { key, label: `Wk ${monday.day} ${monthNames[monday.month - 1]}` };
  };

  for (let i = 0; i < maxBuckets; i += 1) {
    const day = addCalendarDays(parsedRangeStart.year, parsedRangeStart.month, parsedRangeStart.day, i);
    const bucket = getBucketForYmd(day);
    if (!trendMap.has(bucket.key)) {
      trendMap.set(bucket.key, {
        bucketKey: bucket.key,
        label: bucket.label,
        leadsCreated: 0,
        callsCompleted: 0,
        messagesSent: 0,
      });
    }
  }

  const incrementTrend = (iso: string | null | undefined, field: 'leadsCreated' | 'callsCompleted' | 'messagesSent') => {
    const ms = parseIsoMs(iso);
    if (ms === null || ms < startMs || ms > endMs) return;
    const parts = getDatePartsInTimeZone(new Date(ms), tz);
    const bucket = getBucketForYmd(parts);
    const point = trendMap.get(bucket.key);
    if (point) point[field] += 1;
  };

  for (const lead of input.leads) incrementTrend(lead.createdDate, 'leadsCreated');
  for (const call of callsCurr) incrementTrend(call.timestamp, 'callsCompleted');
  for (const msg of msgsCurr) incrementTrend(msg.timestamp, 'messagesSent');

  const complianceRules = input.complianceRules;
  const quietHoursWindow = complianceRules?.quietHoursEnabled
    ? `${complianceRules.quietHoursStart}–${complianceRules.quietHoursEnd} (${complianceRules.timezone || tz})`
    : 'Quiet hours disabled';
  const callCapSummary = complianceRules
    ? `${complianceRules.callCapMaxAttempts} calls / ${complianceRules.callCapDays}d · ${complianceRules.whatsAppCapMaxAttempts} WA / ${complianceRules.whatsAppCapDays}d`
    : 'Default frequency policy active';

  return {
    generatedAt: now.toISOString(),
    workspace: {
      tenantId: input.tenantId,
      tenantName: input.tenantName,
      timezone: tz,
      actorRole: input.actorRole,
      actorScope: input.actorScope,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
    },
    period: input.period,
    snapshots: {
      totalLeads: totalLeadsCount,
      activeLeads,
      wonLeadsTotal,
      lostLeadsTotal,
      openPipelineValueInr,
      wonOpportunityValueAllTimeInr,
      lostOpportunityValueAllTimeInr,
      unassignedLeadsCount,
      newAwaitingFirstContactCount,
      followUps: {
        status: followUpStatus,
        overdueCount: overdueFollowUps.length,
        dueTodayCount: dueTodayFollowUps.length,
        upcomingCount: upcomingFollowUps.length,
        unscheduledFollowUpStageCount,
        scheduledTotal: overdueFollowUps.length + dueTodayFollowUps.length + upcomingFollowUps.length,
      },
      tickets: {
        openCount: openTickets,
        inProgressCount: inProgressTickets,
        highPriorityOpenCount: highPriorityOpenTickets,
        slaBreachedCount: slaBreachedTickets,
        activeTotal: openTickets + inProgressTickets,
      },
      compliance: {
        cappedLeadsCount,
        nearCapLeadsCount,
        optedOutOrPausedCount,
        totalFlaggedLeads: cappedLeadsCount + optedOutOrPausedCount,
        quietHoursEnabled: Boolean(complianceRules?.quietHoursEnabled),
        quietHoursWindow,
        callCapSummary,
      },
    },
    periodMetrics: {
      leadsCreated: {
        value: leadsCreatedCurr,
        comparison: buildMetricComparison(leadsCreatedCurr, leadsCreatedPrev, earliestLeadMs, prevEndMs),
      },
      callsCompleted: {
        value: callsCurr.length,
        comparison: buildMetricComparison(callsCurr.length, callsPrev.length, earliestCallMs, prevEndMs),
      },
      connectedCalls: {
        value: connectedCallsCurr,
        connectRatePct,
      },
      talkDurationSeconds: {
        value: talkDurationCurr,
        comparison: buildMetricComparison(talkDurationCurr, talkDurationPrev, earliestCallMs, prevEndMs),
      },
      messagesTotal: {
        value: msgsCurr.length,
        outbound: msgsOutboundCurr,
        inbound: msgsInboundCurr,
        comparison: buildMetricComparison(msgsCurr.length, msgsPrev.length, earliestMsgMs, prevEndMs),
      },
      wonOpportunity: {
        count: wonLeadsInCurr.length,
        valueInr: wonValCurr,
        comparisonCount: buildMetricComparison(wonLeadsInCurr.length, wonLeadsInPrev.length, earliestLeadMs, prevEndMs),
        comparisonValue: buildMetricComparison(wonValCurr, wonValPrev, earliestLeadMs, prevEndMs),
        valueLabel: 'Won Opportunity Value (Estimated)',
      },
    },
    pipeline: {
      stages: pipelineStageMetrics,
      reconciledTotal,
      activeCount: activeLeads,
      wonCount: wonLeadsTotal,
      lostCount: lostLeadsTotal,
      openPipelineValueInr,
    },
    actionCenter: {
      totalItems: actionItems.length,
      countsByKind,
      items: actionItems.slice(0, 25),
    },
    followUpSchedule: {
      overdue: overdueFollowUps.slice(0, 12),
      dueToday: dueTodayFollowUps.slice(0, 12),
      upcoming: upcomingFollowUps.slice(0, 12),
    },
    teamPerformance: {
      rows: repRows,
      totals: teamTotals,
      targetsStatus: {
        status: 'unconfigured',
        label: 'Targets not configured',
        reason: 'Team call and conversion targets are not configured in tenant settings.',
      },
    },
    dailyTrend: {
      granularity,
      points: Array.from(trendMap.values()),
    },
    operationsReadiness: {
      pipelineStagesCount: configuredStages.length,
      customFieldsCount: input.customFieldsCount,
      activeLoanProductsCount: input.loanProductsCounts ? input.loanProductsCounts.active : null,
      inactiveLoanProductsCount: input.loanProductsCounts ? input.loanProductsCounts.inactive : null,
      usersInScopeCount: input.users.length,
      teamsInScopeCount: input.teamsCount,
      recentAuditEventsCount: input.recentAuditEventsCount,
    },
    disclosures: {
      recognizedRevenue: {
        status: 'unavailable',
        label: 'Recognized revenue unavailable',
        reason:
          'CRM lead values represent estimated opportunity amounts. Recognized revenue, commission, and lender payouts are not stored in this workspace.',
      },
      disbursedLoanValue: {
        status: 'unavailable',
        label: 'Disbursed loan ledger unavailable',
        reason:
          'Loan disbursement tracking is outside the current CRM schema; use Loan Products for active product policy rules.',
      },
      salesTargets: {
        status: 'unconfigured',
        label: 'Targets not configured',
        reason: 'No periodic call or opportunity targets are configured for this tenant.',
      },
    },
  };
}
