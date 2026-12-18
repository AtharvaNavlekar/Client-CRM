import { DatabaseState, ReportStats, User, ContactFrequencyRules, HourlyCallActivity, RepLeaderboardItem, Lead, SecurityContext, ViewScope } from '../src/types';
import { auditRepository } from './repositories';
import { db } from './db/client';
import { leads, calls, messages, users, tenants } from './db/schema';
import { eq, and, inArray, sql } from 'drizzle-orm';
import { parseUtcTimestampMs } from './security/utcTimestamp';
import {
  normalizeStageCategory,
  validateTimeZone,
  getDatePartsInTimeZone,
  addCalendarDays,
  zonedWallTimeToUtc,
  getHourInTimeZone,
} from '../src/utils/dashboardMetrics';

export const DEFAULT_FREQUENCY_RULES: ContactFrequencyRules = {
  callCapMaxAttempts: 3,
  callCapDays: 7,
  whatsAppCapMaxAttempts: 4,
  whatsAppCapDays: 30,
  smsCapMaxAttempts: 2,
  smsCapDays: 14,
  quietHoursEnabled: true,
  quietHoursStart: '19:00',
  quietHoursEnd: '09:00',
  enforceTimezone: 'Asia/Kolkata (IST)',
  timezone: 'Asia/Kolkata',
  dncEnforcement: true,
  optOutEnforcement: true,
  pauseEnforcement: true,
  preferredChannelEnforcement: true,
  version: 1,
};

export async function getComplianceRules(): Promise<ContactFrequencyRules> {
  // Ideally fetch from tenantSettings or a default
  // For now return defaults as it was centralized in legacy
  return { ...DEFAULT_FREQUENCY_RULES };
}

export function sanitizeUser(user: User): User {
  const { passwordHash, ...safe } = user;
  return safe;
}

import { tenantConfigService, DEFAULT_PIPELINE_STAGES } from './services/tenantConfigService';

// Compute real report metrics from database records scoped strictly to tenant
export async function calculateReports(tenantId: string | undefined, scope: ViewScope | 'DENY', actor: SecurityContext): Promise<ReportStats> {
  if (!tenantId || tenantId !== actor.tenantId || !actor.actorUserId || actor.isPlatformStaff || actor.impersonating ||
      !['SELF', 'TEAM', 'ALL_TEAMS', 'COMPANY', 'SYSTEM'].includes(scope) ||
      (scope === 'TEAM' && !actor.actorTeamId) || (scope === 'ALL_TEAMS' && !actor.actorManagesTeamIds?.length)) {
    return {
      totalLeads: 0,
      callsMadeToday: 0,
      conversionRate: 0,
      leadsWon: 0,
      leadsLost: 0,
      whatsappDeliveryRate: null,
      leadsBySource: [],
      leadsByStage: DEFAULT_PIPELINE_STAGES.map((st) => ({ stage: st.id as any, count: 0 })),
      callsPerRep: [],
      leadsOverTime: [],
      hourlyCallActivity: [],
      repLeaderboard: []
    };
  }

  const leadConditions = [eq(leads.tenantId, tenantId)];
  const callConditions = [eq(calls.tenantId, tenantId)];
  const userConditions = [eq(users.tenantId, tenantId)];
  const messageConditions = [eq(messages.tenantId, tenantId)];
  if (scope === 'SELF') {
    leadConditions.push(eq(leads.assignedRepId, actor.actorUserId));
    callConditions.push(eq(calls.repId, actor.actorUserId));
    userConditions.push(eq(users.id, actor.actorUserId));
    messageConditions.push(eq(messages.repId, actor.actorUserId));
  } else if (scope === 'TEAM') {
    leadConditions.push(eq(leads.teamId, actor.actorTeamId!));
    callConditions.push(eq(calls.teamId, actor.actorTeamId!));
    userConditions.push(eq(users.teamId, actor.actorTeamId!));
    messageConditions.push(eq(messages.teamId, actor.actorTeamId!));
  } else if (scope === 'ALL_TEAMS') {
    const ids = actor.actorManagesTeamIds!;
    leadConditions.push(inArray(leads.teamId, ids));
    callConditions.push(inArray(calls.teamId, ids));
    userConditions.push(inArray(users.teamId, ids));
    messageConditions.push(inArray(messages.teamId, ids));
  }
  const [leadsData, callsData, usersData, pipelineStages, tenantRows, waDeliveryRows] = await Promise.all([
    db.select().from(leads).where(and(...leadConditions)),
    db.select().from(calls).where(and(...callConditions)),
    db.select().from(users).where(and(...userConditions)),
    tenantConfigService.getPipelineStages(tenantId),
    db.select({ timezone: tenants.timezone }).from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    db
      .select({
        total: sql<number>`count(*)::int`,
        delivered: sql<number>`count(*) filter (where ${messages.deliveryStatus} = 'Delivered')::int`,
      })
      .from(messages)
      .where(
        and(
          ...messageConditions,
          eq(messages.direction, 'outbound'),
          sql`lower(${messages.channel}) = 'whatsapp'`
        )
      ),
  ]);

  const tenantTz = validateTimeZone(tenantRows[0]?.timezone);
  const stageCategoryByKey = new Map<string, 'active' | 'won' | 'lost'>();
  for (const st of pipelineStages) {
    const idCat = normalizeStageCategory(st.id);
    const titleCat = normalizeStageCategory(st.title);
    const resolvedCat = idCat !== 'active' ? idCat : titleCat;
    stageCategoryByKey.set(st.id, resolvedCat);
    stageCategoryByKey.set(st.id.trim().toLowerCase(), resolvedCat);
  }
  const getStageCategory = (stage: string): 'active' | 'won' | 'lost' => {
    const direct = stageCategoryByKey.get(stage) ?? stageCategoryByKey.get((stage || '').trim().toLowerCase());
    if (direct) return direct;
    return normalizeStageCategory(stage);
  };

  const leadsObj = leadsData as unknown as Lead[];
  const callsObj = callsData as any[];
  const usersObj = usersData as any[];

  const totalLeads = leadsObj.length;
  const leadsWon = leadsObj.filter((l: Lead) => getStageCategory(l.stage) === 'won').length;
  const leadsLost = leadsObj.filter((l: Lead) => getStageCategory(l.stage) === 'lost').length;
  const conversionRate = totalLeads > 0 ? Math.round((leadsWon / totalLeads) * 100) : 0;

  // Calls made today (calendar day starting 00:00 in tenant timezone)
  const nowDate = new Date();
  const now = nowDate.getTime();
  const todayParts = getDatePartsInTimeZone(nowDate, tenantTz);
  const todayStartMs = zonedWallTimeToUtc(todayParts.year, todayParts.month, todayParts.day, 0, 0, 0, 0, tenantTz).getTime();
  const todayEndMs = zonedWallTimeToUtc(todayParts.year, todayParts.month, todayParts.day, 23, 59, 59, 999, tenantTz).getTime();
  const callsMadeToday = callsObj.filter((c: any) => {
    const ts = parseUtcTimestampMs(c.timestamp);
    return Number.isFinite(ts) && ts >= todayStartMs && ts <= todayEndMs;
  }).length;

  // Source breakdown
  const sourceMap = new Map<string, number>();
  leadsObj.forEach((l: Lead) => {
    sourceMap.set(l.source, (sourceMap.get(l.source) || 0) + 1);
  });
  const leadsBySource = Array.from(sourceMap.entries()).map(([source, count]) => ({
    source,
    count,
    percentage: totalLeads > 0 ? Math.round((count / totalLeads) * 100) : 0
  })).sort((a, b) => b.count - a.count);

  // Stage breakdown (tenant-configured stages)
  const stages: Array<Lead['stage']> = pipelineStages.map((s) => s.id as Lead['stage']);
  const leadsByStage = stages.map(st => ({
    stage: st,
    count: leadsObj.filter((l: Lead) => l.stage === st).length
  }));

  // Calls per rep
  const repList = usersObj.filter((u: User) => u.role === 'telecaller' || u.role === 'tl');
  const callsPerRep = repList.map((rep: User) => {
    const repCalls = callsObj.filter((c: any) => c.repId === rep.id);
    const converted = repCalls.filter((c: any) => c.outcome === 'Converted').length;
    const totalSecs = repCalls.reduce((acc: number, curr: any) => acc + (curr.duration || 0), 0);
    return {
      repName: rep.name,
      totalCalls: repCalls.length,
      convertedCalls: converted,
      totalDurationMin: Math.round(totalSecs / 60)
    };
  });

  // Leads over time (past 7 calendar days in tenant timezone)
  const dayLabelFormatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: tenantTz,
    month: 'short',
    day: 'numeric',
  });
  const forbiddenStageKeys = new Set(['__proto__', 'constructor', 'prototype']);
  const days: { date: string; [stage: string]: number | string }[] = [];
  for (let i = 6; i >= 0; i--) {
    const parts = addCalendarDays(todayParts.year, todayParts.month, todayParts.day, -i);
    const dayStart = zonedWallTimeToUtc(parts.year, parts.month, parts.day, 0, 0, 0, 0, tenantTz).getTime();
    const dayEnd = zonedWallTimeToUtc(parts.year, parts.month, parts.day, 23, 59, 59, 999, tenantTz).getTime();
    const dateStr = dayLabelFormatter.format(new Date(dayStart));

    const dayLeads = leadsObj.filter((l: Lead) => {
      const t = parseUtcTimestampMs(l.createdDate);
      return Number.isFinite(t) && t >= dayStart && t <= dayEnd;
    });

    const dayEntries = new Map<string, number | string>([['date', dateStr]]);
    stages.forEach(st => {
      if (!forbiddenStageKeys.has(st)) {
        dayEntries.set(st, dayLeads.filter((l: Lead) => l.stage === st).length);
      }
    });
    dayEntries.set('Total', dayLeads.length);
    days.push(Object.fromEntries(dayEntries) as { date: string; [stage: string]: number | string });
  }

  // WhatsApp delivery rate computation (WhatsApp outbound channel only; null when none sent)
  const waTotal = Number(waDeliveryRows[0]?.total ?? 0);
  const waDelivered = Number(waDeliveryRows[0]?.delivered ?? 0);
  const whatsappDeliveryRate = waTotal > 0 ? Math.round((waDelivered / waTotal) * 100) : null;

  // Hour-by-hour call activity (business hours 8 AM - 8 PM in tenant timezone)
  const hourlyMap: Record<number, { calls: number; conversions: number; followUps: number; missedFollowUps: number }> = {};
  for (let h = 8; h <= 20; h++) {
    hourlyMap[h] = { calls: 0, conversions: 0, followUps: 0, missedFollowUps: 0 };
  }

  callsObj.forEach((c: any) => {
    const ts = parseUtcTimestampMs(c.timestamp);
    if (!Number.isFinite(ts)) return;
    const hour = getHourInTimeZone(new Date(ts), tenantTz);
    if (hourlyMap[hour]) {
      hourlyMap[hour].calls += 1;
      if (c.outcome === 'Converted') hourlyMap[hour].conversions += 1;
      if (c.outcome === 'Follow-up') hourlyMap[hour].followUps += 1;
    }
  });

  // Calculate missed followups per hour in tenant timezone (excluding won/lost stage categories)
  leadsObj.forEach((l: Lead) => {
    if (l.callbackReminder) {
      const cbTime = parseUtcTimestampMs(l.callbackReminder);
      const cat = getStageCategory(l.stage);
      if (Number.isFinite(cbTime) && cbTime < now && cat === 'active') {
        const hour = getHourInTimeZone(new Date(cbTime), tenantTz);
        if (hourlyMap[hour]) {
          hourlyMap[hour].missedFollowUps += 1;
        }
      }
    }
  });

  const hourlyCallActivity: HourlyCallActivity[] = Object.entries(hourlyMap).map(([hStr, data]) => {
    const h = parseInt(hStr, 10);
    const period = h >= 12 ? 'PM' : 'AM';
    const displayH = h % 12 === 0 ? 12 : h % 12;
    return {
      hour: h,
      hourLabel: `${displayH} ${period}`,
      calls: data.calls,
      conversions: data.conversions,
      followUps: data.followUps,
      missedFollowUps: data.missedFollowUps
    };
  });

  // Real-time rep leaderboard
  const repLeaderboard: RepLeaderboardItem[] = repList.map((rep: User) => {
    const repCalls = callsObj.filter((c: any) => c.repId === rep.id);
    const repWon = leadsObj.filter((l: Lead) => l.assignedRepId === rep.id && getStageCategory(l.stage) === 'won').length;
    const repTotalLeads = leadsObj.filter((l: Lead) => l.assignedRepId === rep.id).length;
    const convRate = repTotalLeads > 0 ? Math.round((repWon / repTotalLeads) * 100) : 0;
    const totalSecs = repCalls.reduce((acc: number, c: any) => acc + (c.duration || 0), 0);
    return {
      repId: rep.id,
      repName: rep.name,
      calls: repCalls.length,
      conversions: repWon,
      talkTimeMin: Math.round(totalSecs / 60),
      conversionRate: convRate
    };
  }).sort((a: any, b: any) => b.calls - a.calls || b.conversions - a.conversions);

  return {
    totalLeads,
    callsMadeToday,
    conversionRate,
    leadsWon,
    leadsLost,
    whatsappDeliveryRate,
    leadsBySource,
    leadsByStage,
    callsPerRep,
    leadsOverTime: days,
    hourlyCallActivity,
    repLeaderboard
  };
}
