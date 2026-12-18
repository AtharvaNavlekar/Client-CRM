import React, { useState, useMemo } from 'react';
import { AvatarBadge } from '../common/AvatarBadge';
import { Lead, Call, Message, User } from '../../types';
import { CONNECTED_CALL_OUTCOMES, normalizeStageCategory } from '../../utils/dashboardMetrics';
import {
  Search,
  Download,
  PhoneCall,
  CheckCircle2,
  MessageSquare,
  Users,
  Check
} from 'lucide-react';

interface LeaderboardViewProps {
  users: User[];
  leads: Lead[];
  calls: Call[];
  messages: Message[];
}

interface ComputedMemberStats {
  id: string;
  rank: number;
  name: string;
  role: string;
  calls: number;
  durationSeconds: number;
  durationFormatted: string;
  sales: number;
  salesFormatted: string;
  wonLeads: number;
  assignedLeads: number;
  firstCallTime: string;
  lastCallTime: string;
  callsDetail: {
    allCalls: number;
    incoming: number;
    outgoing: number;
    missed: number;
    connected60sPlus: number;
    attemptedCalls: number;
  };
  followUpDetail: {
    overdue: number;
    upcoming: number;
    won: number;
    totalAssigned: number;
  };
  whatsAppDetail: {
    incoming: number;
    outgoing: number;
    delivered: number;
    deliveryRate: string;
  };
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${mins.toString().padStart(2, '0')}m`;
  }
  const secs = safe % 60;
  return mins > 0 ? `${mins}m ${secs.toString().padStart(2, '0')}s` : `${secs}s`;
}

function formatCurrencyInr(amount: number): string {
  if (amount >= 100000) {
    return `₹ ${(amount / 100000).toFixed(1)} L`;
  }
  return `₹ ${Math.round(amount).toLocaleString('en-IN')}`;
}

function formatTimeOfDay(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function sanitizeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const escaped = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${escaped.replace(/"/g, '""')}"`;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  users = [],
  leads = [],
  calls = [],
  messages = []
}) => {
  const [periodTab, setPeriodTab] = useState<'All' | 'Day' | 'Week' | 'Month'>('All');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [teammateSearch, setTeammateSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const periodCutoff = useMemo(() => {
    if (periodTab === 'All') return null;
    const now = Date.now();
    const days = periodTab === 'Day' ? 1 : periodTab === 'Week' ? 7 : 30;
    return now - days * 24 * 60 * 60 * 1000;
  }, [periodTab]);

  const filteredCalls = useMemo(() => {
    if (!periodCutoff) return calls;
    return calls.filter((c) => {
      const ts = new Date(c.timestamp).getTime();
      return !Number.isNaN(ts) && ts >= periodCutoff;
    });
  }, [calls, periodCutoff]);

  const filteredMessages = useMemo(() => {
    if (!periodCutoff) return messages;
    return messages.filter((m) => {
      const ts = new Date(m.timestamp).getTime();
      return !Number.isNaN(ts) && ts >= periodCutoff;
    });
  }, [messages, periodCutoff]);

  const availableRoles = useMemo(() => {
    const set = new Set<string>();
    users.forEach((u) => {
      if (u.role) set.add(u.role);
    });
    return Array.from(set).sort();
  }, [users]);

  const computedMembers = useMemo<ComputedMemberStats[]>(() => {
    const now = Date.now();
    const leadOwnerById = new Map<string, string>();
    leads.forEach((l) => {
      if (l.assignedRepId) leadOwnerById.set(l.id, l.assignedRepId);
    });

    const query = teammateSearch.trim().toLowerCase();

    const rows = users
      .filter((u) => {
        if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
        if (!query) return true;
        return (
          (u.name || '').toLowerCase().includes(query) ||
          (u.role || '').toLowerCase().includes(query)
        );
      })
      .map((u) => {
        const memberCalls = filteredCalls.filter((c) => c.repId === u.id);
        const memberLeads = leads.filter((l) => l.assignedRepId === u.id);
        const memberMessages = filteredMessages.filter(
          (m) => (m.repId && m.repId.trim() ? m.repId.trim() : leadOwnerById.get(m.leadId)) === u.id
        );

        const durationSeconds = memberCalls.reduce(
          (sum, c) => sum + (Number(c.duration) || 0),
          0
        );
        const incoming = 0;
        const outgoing = memberCalls.length;
        const missed = memberCalls.filter((c) =>
          ['NO ANSWER', 'BUSY', 'MISSED'].includes((c.outcome || '').toUpperCase())
        ).length;
        const connected60sPlus = memberCalls.filter(
          (c) =>
            (Number(c.duration) || 0) >= 60 &&
            CONNECTED_CALL_OUTCOMES.has((c.outcome || '').trim().toLowerCase())
        ).length;

        const sortedCallTimes = memberCalls
          .map((c) => ({ ts: new Date(c.timestamp).getTime(), iso: c.timestamp }))
          .filter((item) => !Number.isNaN(item.ts))
          .sort((a, b) => a.ts - b.ts);

        const wonLeads = memberLeads.filter((l) => {
          if (normalizeStageCategory(l.stage) !== 'won') return false;
          if (periodCutoff === null) return true;
          const ts = Date.parse(l.updatedAt || l.createdDate || '');
          return Number.isFinite(ts) && ts >= periodCutoff;
        });
        const sales = wonLeads.reduce((sum, l) => sum + (Number(l.value) || 0), 0);

        let overdue = 0;
        let upcoming = 0;
        memberLeads.forEach((l) => {
          if (!l.callbackReminder) return;
          const ts = new Date(l.callbackReminder).getTime();
          if (Number.isNaN(ts)) return;
          if (ts < now) overdue += 1;
          else upcoming += 1;
        });

        const waIncoming = memberMessages.filter((m) => m.direction === 'inbound').length;
        const waOutgoing = memberMessages.filter((m) => m.direction === 'outbound').length;
        const waDelivered = memberMessages.filter(
          (m) => m.direction === 'outbound' && m.deliveryStatus === 'Delivered'
        ).length;
        const deliveryRate =
          waOutgoing > 0 ? `${Math.round((waDelivered / waOutgoing) * 100)}%` : '—';

        return {
          id: u.id,
          rank: 0,
          name: u.name,
          role: u.role.replace(/_/g, ' '),
          calls: memberCalls.length,
          durationSeconds,
          durationFormatted: formatDuration(durationSeconds),
          sales,
          salesFormatted: formatCurrencyInr(sales),
          wonLeads: wonLeads.length,
          assignedLeads: memberLeads.length,
          firstCallTime: sortedCallTimes.length > 0 ? formatTimeOfDay(sortedCallTimes[0].iso) : '—',
          lastCallTime:
            sortedCallTimes.length > 0
              ? formatTimeOfDay(sortedCallTimes[sortedCallTimes.length - 1].iso)
              : '—',
          callsDetail: {
            allCalls: memberCalls.length,
            incoming,
            outgoing,
            missed,
            connected60sPlus,
            attemptedCalls: memberCalls.length
          },
          followUpDetail: {
            overdue,
            upcoming,
            won: wonLeads.length,
            totalAssigned: memberLeads.length
          },
          whatsAppDetail: {
            incoming: waIncoming,
            outgoing: waOutgoing,
            delivered: waDelivered,
            deliveryRate
          }
        };
      })
      .sort((a, b) => b.sales - a.sales || b.calls - a.calls || b.durationSeconds - a.durationSeconds);

    return rows.map((row, idx) => ({ ...row, rank: idx + 1 }));
  }, [users, leads, filteredCalls, filteredMessages, periodCutoff, roleFilter, teammateSearch]);

  const selectedMember = useMemo(() => {
    if (!selectedMemberId) return null;
    return computedMembers.find((m) => m.id === selectedMemberId) || null;
  }, [selectedMemberId, computedMembers]);

  const teamStats = useMemo(() => {
    const totalCalls = computedMembers.reduce((acc, m) => acc + m.calls, 0);
    const totalSales = computedMembers.reduce((acc, m) => acc + m.sales, 0);
    const totalDurationSecs = computedMembers.reduce((acc, m) => acc + m.durationSeconds, 0);
    const incoming = computedMembers.reduce((acc, m) => acc + m.callsDetail.incoming, 0);
    const outgoing = computedMembers.reduce((acc, m) => acc + m.callsDetail.outgoing, 0);
    const missed = computedMembers.reduce((acc, m) => acc + m.callsDetail.missed, 0);
    const connected60sPlus = computedMembers.reduce(
      (acc, m) => acc + m.callsDetail.connected60sPlus,
      0
    );

    const overdue = computedMembers.reduce((acc, m) => acc + m.followUpDetail.overdue, 0);
    const upcoming = computedMembers.reduce((acc, m) => acc + m.followUpDetail.upcoming, 0);
    const won = computedMembers.reduce((acc, m) => acc + m.followUpDetail.won, 0);
    const totalAssigned = computedMembers.reduce(
      (acc, m) => acc + m.followUpDetail.totalAssigned,
      0
    );

    const waIncoming = computedMembers.reduce((acc, m) => acc + m.whatsAppDetail.incoming, 0);
    const waOutgoing = computedMembers.reduce((acc, m) => acc + m.whatsAppDetail.outgoing, 0);
    const waDelivered = computedMembers.reduce((acc, m) => acc + m.whatsAppDetail.delivered, 0);
    const deliveryRate =
      waOutgoing > 0 ? `${Math.round((waDelivered / waOutgoing) * 100)}%` : '—';

    const allCallTimes = filteredCalls
      .map((c) => ({ ts: new Date(c.timestamp).getTime(), iso: c.timestamp }))
      .filter((item) => !Number.isNaN(item.ts))
      .sort((a, b) => a.ts - b.ts);

    return {
      totalCalls,
      distinctRepsCount: computedMembers.length,
      totalDurationFormatted: formatDuration(totalDurationSecs),
      totalSalesFormatted: formatCurrencyInr(totalSales),
      firstCallTime: allCallTimes.length > 0 ? formatTimeOfDay(allCallTimes[0].iso) : '—',
      lastCallTime:
        allCallTimes.length > 0
          ? formatTimeOfDay(allCallTimes[allCallTimes.length - 1].iso)
          : '—',
      incomingCalls: incoming,
      outgoingCalls: outgoing,
      missedCalls: missed,
      connected60sPlus,
      attemptedCalls: totalCalls,
      followUps: {
        overdue,
        upcoming,
        won,
        totalAssigned
      },
      whatsApp: {
        incoming: waIncoming,
        outgoing: waOutgoing,
        deliveryRate
      }
    };
  }, [computedMembers, filteredCalls]);

  const handleExportCsv = () => {
    const headers = [
      'Rank',
      'Rep Name',
      'Role',
      'Calls',
      'Duration',
      'Won Value (INR)',
      'Won Deals',
      'Assigned Leads',
      'Messages Sent',
      'Messages Received'
    ];
    const lines = [
      headers.map(sanitizeCsvCell).join(','),
      ...computedMembers.map((m) =>
        [
          m.rank,
          m.name,
          m.role,
          m.calls,
          m.durationFormatted,
          m.sales,
          m.wonLeads,
          m.assignedLeads,
          m.whatsAppDetail.outgoing,
          m.whatsAppDetail.incoming
        ]
          .map(sanitizeCsvCell)
          .join(',')
      )
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dialpulse-leaderboard-${periodTab.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExportNotice(`Exported ${computedMembers.length} rep row${computedMembers.length === 1 ? '' : 's'} (${periodTab}).`);
    window.setTimeout(() => setExportNotice(null), 4000);
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 h-full bg-[#F8FAF9] dark:bg-[#111514] overflow-y-auto lg:overflow-hidden rounded-[24px] lg:rounded-[28px] border border-[#CBD5E1]/70 dark:border-[#334155]/70 shadow-xs">
      {/* LEFT PANEL: Filters, Summary & Ranked Team Member List */}
      <div className="w-full lg:w-[58%] border-b lg:border-b-0 lg:border-r border-[#CBD5E1]/60 dark:border-[#334155]/60 flex flex-col lg:h-full bg-[#F8FAF9] dark:bg-[#161A19] lg:shrink-0">
        {/* Top Controls Toolbar */}
        <div className="p-3.5 sm:p-4 border-b border-[#CBD5E1]/60 dark:border-[#334155]/60 space-y-3 bg-[#F8FAF9] dark:bg-[#161A19]">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#18211F] dark:text-[#F1F5F3] font-heading">
              Team Leaderboard
            </h1>
            <span className="text-[11px] font-medium text-[#52605C] dark:text-[#AFBBB7] tabular-nums">
              {computedMembers.length} rep{computedMembers.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Period Tabs */}
            <div
              role="group"
              aria-label="Leaderboard time period"
              className="flex items-center p-1 bg-[#F1F5F4] dark:bg-[#1E293B] rounded-full space-x-1"
            >
              {(['All', 'Day', 'Week', 'Month'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={periodTab === tab}
                  onClick={() => setPeriodTab(tab)}
                  className={`px-3.5 min-h-[36px] sm:min-h-[32px] text-xs font-medium rounded-full transition-all whitespace-nowrap ${
                    periodTab === tab
                      ? 'bg-[#00695C] text-white shadow-xs'
                      : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {tab === 'All' ? 'All Time' : tab === 'Day' ? '24h' : tab === 'Week' ? '7d' : '30d'}
                </button>
              ))}
            </div>

            {/* Role Filter */}
            <div className="flex items-center gap-2">
              <select
                aria-label="Filter leaderboard by role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="min-h-[40px] sm:h-8 px-3 text-sm sm:text-xs font-medium rounded-full m3-select"
              >
                <option value="ALL">All Roles</option>
                {availableRoles.map((role) => (
                  <option key={role} value={role}>
                    {role.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Search by teammate field */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-[#475569] dark:text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search teammate by name or role"
              placeholder="Search teammate by name or role..."
              value={teammateSearch}
              onChange={(e) => setTeammateSearch(e.target.value)}
              className="w-full min-h-[42px] sm:h-9 pl-9 pr-3.5 text-sm sm:text-xs rounded-full bg-white dark:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] placeholder-[#64748B] dark:placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C]"
            />
          </div>

          {/* Total Team Summary Button */}
          <button
            type="button"
            onClick={() => setSelectedMemberId(null)}
            aria-pressed={selectedMemberId === null}
            className={`w-full text-left p-4 rounded-[22px] border transition-all ${
              selectedMemberId === null
                ? 'bg-[#CCE8E1]/60 dark:bg-[#004F46]/30 border-[#00695C] shadow-xs'
                : 'bg-white dark:bg-[#181E1D] border-[#CBD5E1] dark:border-[#334155] hover:border-[#00695C]/60'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center space-x-2">
                <div className="p-1.5 rounded-full bg-[#00695C] text-white">
                  <Users className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] m3-title-small">
                    Total Team Performance
                  </span>
                  <span className="text-[11px] text-[#475569] dark:text-[#94A3B8] ml-2 font-mono">
                    {computedMembers.length} rep{computedMembers.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>
              {selectedMemberId === null && (
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#00201B] dark:text-[#A3F2E4] bg-[#CCE8E1] dark:bg-[#004F46] px-2.5 py-0.5 rounded-full">
                  Active View
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-[#CBD5E1]/60 dark:border-[#334155]/60 font-mono tabular-nums">
              <div>
                <div className="text-[10px] uppercase font-medium text-[#475569] dark:text-[#94A3B8]">
                  Calls
                </div>
                <div className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {teamStats.totalCalls}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase font-medium text-[#475569] dark:text-[#94A3B8]">
                  Duration
                </div>
                <div className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {teamStats.totalDurationFormatted}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase font-medium text-[#475569] dark:text-[#94A3B8]">
                  Won Value
                </div>
                <div className="text-xs font-bold text-[#00695C] dark:text-[#80D5C4]">
                  {teamStats.totalSalesFormatted}
                </div>
              </div>
            </div>
          </button>
        </div>

        {/* Ranked List of Team Members */}
        <div className="lg:flex-1 lg:overflow-y-auto p-2 space-y-1">
          {computedMembers.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#475569] dark:text-[#94A3B8]">
              No workspace members match the current filters.
            </div>
          ) : (
            computedMembers.map((member) => {
              const isSelected = selectedMemberId === member.id;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => setSelectedMemberId(member.id)}
                  aria-pressed={isSelected}
                  className={`w-full text-left p-3 rounded-[20px] flex items-center justify-between transition-all ${
                    isSelected
                      ? 'bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#F1F5F9] shadow-xs'
                      : 'hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]/60 text-[#0F172A] dark:text-[#F1F5F9]'
                  }`}
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="w-7 text-center shrink-0">
                      <span
                        className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-mono font-bold ${
                          member.rank === 1
                            ? 'bg-[#FEF3C7] text-[#78350F] border border-[#B45309]/40'
                            : member.rank === 2
                            ? 'bg-[#E2E8F0] text-[#0F172A]'
                            : member.rank === 3
                            ? 'bg-[#FDE68A] text-[#78350F] dark:bg-[#78350F] dark:text-[#FEF3C7]'
                            : 'text-[#475569] dark:text-[#94A3B8]'
                        }`}
                      >
                        #{member.rank}
                      </span>
                    </div>

                    <AvatarBadge name={member.name} size="md" />

                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{member.name}</p>
                      <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] truncate">
                        {member.role}
                      </p>
                      <div className="flex items-center space-x-2 mt-0.5 text-[10px] text-[#475569] dark:text-[#94A3B8] font-mono">
                        <span>First: {member.firstCallTime}</span>
                        <span aria-hidden="true">•</span>
                        <span>Last: {member.lastCallTime}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 pl-3 font-mono tabular-nums space-y-0.5">
                    <div className="text-xs font-bold">{member.calls} calls</div>
                    <div className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
                      {member.durationFormatted}
                    </div>
                    <div
                      className={`text-[11px] font-semibold ${
                        isSelected ? 'text-inherit font-bold' : 'text-[#00695C] dark:text-[#80D5C4]'
                      }`}
                    >
                      {member.salesFormatted}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT PANEL: Grouped Detail View */}
      <div className="w-full lg:w-[42%] flex flex-col lg:h-full bg-[#F8FAF9] dark:bg-[#111514] lg:overflow-y-auto">
        <div className="p-4 border-b border-[#CBD5E1]/60 dark:border-[#334155]/60 flex items-center justify-between gap-2 bg-[#F8FAF9] dark:bg-[#161A19]">
          <div className="min-w-0">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
              Live CRM Activity Breakdown
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex flex-wrap items-center gap-2 mt-0.5 m3-title-medium">
              <span className="truncate">{selectedMember ? selectedMember.name : 'Total Team Stats'}</span>
              {selectedMember && (
                <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#F1F5F4] dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9]">
                  Rank #{selectedMember.rank}
                </span>
              )}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            aria-label="Export leaderboard data as CSV"
            className="min-w-[44px] min-h-[44px] sm:w-9 sm:h-9 rounded-full flex items-center justify-center bg-[#F1F5F4] dark:bg-[#1E293B] hover:bg-[#CCE8E1] dark:hover:bg-[#004F46] text-[#0F172A] dark:text-[#F1F5F9] transition-colors shrink-0"
            title="Export leaderboard as CSV"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {exportNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mx-4 mt-3 px-3 py-2 rounded-xl bg-[#D1FAE5] dark:bg-[#065F46] text-[#064E3B] dark:text-[#D1FAE5] text-xs font-medium flex items-center space-x-2"
          >
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{exportNotice}</span>
          </div>
        )}

        <div className="p-4 space-y-4 text-xs">
          {/* Section 1: Calls */}
          <div className="bg-white dark:bg-[#181E1D] rounded-[24px] border border-[#CBD5E1]/70 dark:border-[#334155]/70 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#334155] pb-2">
              <h3 className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center space-x-1.5 m3-title-small">
                <PhoneCall className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                <span>Call Activity</span>
              </h3>
              <span className="text-[11px] font-mono text-[#475569] dark:text-[#94A3B8]">
                Duration: {selectedMember ? selectedMember.durationFormatted : teamStats.totalDurationFormatted}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-2.5 rounded-[16px] bg-[#F1F5F4] dark:bg-[#202726]">
                <span className="text-[#475569] dark:text-[#94A3B8] block text-[10px] uppercase">
                  First Call
                </span>
                <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {selectedMember ? selectedMember.firstCallTime : teamStats.firstCallTime}
                </span>
              </div>
              <div className="p-2.5 rounded-[16px] bg-[#F1F5F4] dark:bg-[#202726]">
                <span className="text-[#475569] dark:text-[#94A3B8] block text-[10px] uppercase">
                  Last Call
                </span>
                <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {selectedMember ? selectedMember.lastCallTime : teamStats.lastCallTime}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono tabular-nums">
              <div className="p-3 rounded-[16px] bg-[#F1F5F4] dark:bg-[#202726]">
                <span className="text-[#475569] dark:text-[#94A3B8] block text-[10px] uppercase font-medium">
                  All Calls
                </span>
                <div className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {selectedMember ? selectedMember.callsDetail.allCalls : teamStats.totalCalls}
                </div>
              </div>

              <div className="p-3 rounded-[16px] bg-[#F1F5F4] dark:bg-[#202726]">
                <span className="text-[#475569] dark:text-[#94A3B8] block text-[10px] uppercase font-medium">
                  Inbound
                </span>
                <div className="text-sm font-bold text-[#0369A1] dark:text-[#38BDF8]">
                  {selectedMember ? selectedMember.callsDetail.incoming : teamStats.incomingCalls}
                </div>
              </div>

              <div className="p-3 rounded-[16px] bg-[#F1F5F4] dark:bg-[#202726]">
                <span className="text-[#475569] dark:text-[#94A3B8] block text-[10px] uppercase font-medium">
                  Outbound
                </span>
                <div className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {selectedMember ? selectedMember.callsDetail.outgoing : teamStats.outgoingCalls}
                </div>
              </div>

              <div className="p-3 rounded-[16px] bg-[#FFDAD6]/60 dark:bg-[#93000A]/30">
                <span className="text-[#BA1A1A] dark:text-[#FFB4AB] block text-[10px] uppercase font-medium">
                  Missed / No Answer
                </span>
                <div className="text-sm font-bold text-[#BA1A1A] dark:text-[#FFB4AB]">
                  {selectedMember ? selectedMember.callsDetail.missed : teamStats.missedCalls}
                </div>
              </div>

              <div className="p-3 rounded-[16px] bg-[#CCE8E1]/50 dark:bg-[#004F46]/40 col-span-2">
                <span className="text-[#00201B] dark:text-[#A3F2E4] block text-[10px] uppercase font-medium">
                  Connected Calls (≥60 sec)
                </span>
                <div className="text-sm font-bold text-[#00201B] dark:text-[#A3F2E4] flex items-center justify-between">
                  <span>
                    {selectedMember
                      ? selectedMember.callsDetail.connected60sPlus
                      : teamStats.connected60sPlus}
                  </span>
                  <span className="text-[11px] font-normal">
                    of {selectedMember ? selectedMember.callsDetail.attemptedCalls : teamStats.attemptedCalls} logged
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Lead Follow-ups & Pipeline */}
          <div className="bg-white dark:bg-[#181E1D] rounded-[24px] border border-[#CBD5E1]/70 dark:border-[#334155]/70 p-4 space-y-3">
            <h3 className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center space-x-1.5 border-b border-[#E2E8F0] dark:border-[#334155] pb-2 m3-title-small">
              <CheckCircle2 className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
              <span>Lead Follow-ups &amp; Outcomes</span>
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-center tabular-nums">
              <div className="p-2.5 rounded-[16px] bg-[#FFDAD6]/60 dark:bg-[#93000A]/30">
                <span className="text-[10px] uppercase font-medium text-[#BA1A1A] dark:text-[#FFB4AB]">
                  Overdue
                </span>
                <div className="text-sm font-bold text-[#BA1A1A] dark:text-[#FFB4AB]">
                  {selectedMember ? selectedMember.followUpDetail.overdue : teamStats.followUps.overdue}
                </div>
              </div>

              <div className="p-2.5 rounded-[16px] bg-[#FEF3C7] dark:bg-[#451A03]/60">
                <span className="text-[10px] uppercase font-medium text-[#78350F] dark:text-[#FEF3C7]">
                  Scheduled
                </span>
                <div className="text-sm font-bold text-[#78350F] dark:text-[#FEF3C7]">
                  {selectedMember ? selectedMember.followUpDetail.upcoming : teamStats.followUps.upcoming}
                </div>
              </div>

              <div className="p-2.5 rounded-[16px] bg-[#D1FAE5] dark:bg-[#065F46]/50">
                <span className="text-[10px] uppercase font-medium text-[#064E3B] dark:text-[#D1FAE5]">
                  Won Deals
                </span>
                <div className="text-sm font-bold text-[#064E3B] dark:text-[#D1FAE5]">
                  {selectedMember ? selectedMember.followUpDetail.won : teamStats.followUps.won}
                </div>
              </div>

              <div className="p-2.5 rounded-[16px] bg-[#F1F5F4] dark:bg-[#202726]">
                <span className="text-[10px] uppercase font-medium text-[#475569] dark:text-[#94A3B8]">
                  Assigned
                </span>
                <div className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {selectedMember
                    ? selectedMember.followUpDetail.totalAssigned
                    : teamStats.followUps.totalAssigned}
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Messaging */}
          <div className="bg-white dark:bg-[#181E1D] rounded-[24px] border border-[#CBD5E1]/70 dark:border-[#334155]/70 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#334155] pb-2">
              <h3 className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center space-x-1.5 m3-title-small">
                <MessageSquare className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                <span>Messaging Activity</span>
              </h3>
              <span className="text-[11px] font-mono text-[#00201B] dark:text-[#A3F2E4] font-medium bg-[#CCE8E1] dark:bg-[#004F46] px-2.5 py-0.5 rounded-full">
                Delivered: {selectedMember ? selectedMember.whatsAppDetail.deliveryRate : teamStats.whatsApp.deliveryRate}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
              <div className="p-3.5 rounded-[16px] bg-[#F1F5F4] dark:bg-[#202726]">
                <span className="text-[#475569] dark:text-[#94A3B8] block text-[10px] uppercase font-medium">
                  Inbound Replies
                </span>
                <div className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {selectedMember ? selectedMember.whatsAppDetail.incoming : teamStats.whatsApp.incoming}
                </div>
              </div>

              <div className="p-3.5 rounded-[16px] bg-[#F1F5F4] dark:bg-[#202726]">
                <span className="text-[#475569] dark:text-[#94A3B8] block text-[10px] uppercase font-medium">
                  Outbound Messages
                </span>
                <div className="text-base font-bold text-[#00695C] dark:text-[#80D5C4]">
                  {selectedMember ? selectedMember.whatsAppDetail.outgoing : teamStats.whatsApp.outgoing}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
