import { DatabaseState, ReportStats, User, ContactFrequencyRules, HourlyCallActivity, RepLeaderboardItem, Lead, SecurityContext, ViewScope } from '../src/types';
import { auditRepository } from './repositories';
import { db } from './db/client';
import { leads, calls, messages, users} from './db/schema';
import { eq, and, inArray } from 'drizzle-orm';
import { parseUtcTimestampMs } from './security/utcTimestamp';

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
      whatsappDeliveryRate: 100,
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
  const leadsData = await db.select().from(leads).where(and(...leadConditions));
  const callsData = await db.select().from(calls).where(and(...callConditions));
  const usersData = await db.select().from(users).where(and(...userConditions));
  const pipelineStages = await tenantConfigService.getPipelineStages(tenantId);

  const leadsObj = leadsData as unknown as Lead[];
  const callsObj = callsData as any[];
  const usersObj = usersData as any[];

  const totalLeads = leadsObj.length;
  const leadsWon = leadsObj.filter((l: Lead) => l.stage === 'Won').length;
  const leadsLost = leadsObj.filter((l: Lead) => l.stage === 'Lost').length;
  const conversionRate = totalLeads > 0 ? Math.round((leadsWon / totalLeads) * 100) : 0;

  // Calls made today (last 24h)
  const oneDayAgo = Date.now() - 24 * 3600 * 1000;
  const callsMadeToday = callsObj.filter((c: any) => parseUtcTimestampMs(c.timestamp) >= oneDayAgo).length;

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

  // Leads over time (past 7 days)
  const days: { date: string; [stage: string]: number | string }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 3600 * 1000);
    const dateStr = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dayEnd = dayStart + 24 * 3600 * 1000;

    const dayLeads = leadsObj.filter((l: Lead) => {
      const t = parseUtcTimestampMs(l.createdDate);
      return t >= dayStart && t < dayEnd;
    });

    const forbiddenStageKeys = new Set(['__proto__', 'constructor', 'prototype']);
    const dayEntries = new Map<string, number | string>([['date', dateStr]]);
    stages.forEach(st => {
      if (!forbiddenStageKeys.has(st)) {
        dayEntries.set(st, dayLeads.filter((l: Lead) => l.stage === st).length);
      }
    });
    dayEntries.set('Total', dayLeads.length);
    days.push(Object.fromEntries(dayEntries) as { date: string; [stage: string]: number | string });
  }

  // WhatsApp delivery rate computation
  const allMessagesData = await db.select().from(messages).where(and(...messageConditions));
  const allMessages = allMessagesData as any[];
  const outboundMessages = allMessages.filter((m: any) => m.direction === 'outbound');
  const deliveredCount = outboundMessages.filter((m: any) => m.deliveryStatus === 'Delivered').length;
  const whatsappDeliveryRate = outboundMessages.length > 0
    ? Math.round((deliveredCount / outboundMessages.length) * 100)
    : 99;

  // Hour-by-hour call activity (0 to 23 hours, business hours peak 9 AM - 8 PM)
  const hourlyMap: Record<number, { calls: number; conversions: number; followUps: number; missedFollowUps: number }> = {};
  for (let h = 8; h <= 20; h++) {
    hourlyMap[h] = { calls: 0, conversions: 0, followUps: 0, missedFollowUps: 0 };
  }

  callsObj.forEach((c: any) => {
    const d = new Date(parseUtcTimestampMs(c.timestamp));
    const hour = d.getHours();
    if (hourlyMap[hour]) {
      hourlyMap[hour].calls += 1;
      if (c.outcome === 'Converted') hourlyMap[hour].conversions += 1;
      if (c.outcome === 'Follow-up') hourlyMap[hour].followUps += 1;
    }
  });

  // Calculate missed followups per hour
  const now = Date.now();
  leadsObj.forEach((l: Lead) => {
    if (l.callbackReminder) {
      const cbTime = parseUtcTimestampMs(l.callbackReminder);
      if (cbTime < now && l.stage !== 'Won' && l.stage !== 'Lost') {
        const hour = new Date(cbTime).getHours();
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
    const repWon = leadsObj.filter((l: Lead) => l.assignedRepId === rep.id && l.stage === 'Won').length;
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
