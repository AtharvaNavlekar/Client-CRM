import React, { useState, useEffect, useMemo } from 'react';
import { MaterialDropdown } from '../common/MaterialDropdown';
import { api } from '../../services/api';
import {
  ShieldCheck,
  PhoneCall,
  Sliders,
  GitFork,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Plus,
  ArrowRight,
  TrendingUp,
  Download,
  Phone,
  MessageSquare,
  Mail,
  Check,
  Eye,
  Lock
} from 'lucide-react';
import {
  CallerIdentityConfig,
  CallReasonTag,
  ContactFrequencyRules,
  ChannelRoutingRule,
  ComplianceWatchCategory,
  Lead,
  Call
} from '../../types';
import {
  DEFAULT_CALLER_IDENTITY,
  DEFAULT_CALL_REASONS,
  DEFAULT_FREQUENCY_RULES,
  DEFAULT_CHANNEL_ROUTING_RULES,
  DEFAULT_COMPLIANCE_WATCH
} from '../../constants/compliance';
import { LeadPreferencePortalModal } from './LeadPreferencePortalModal';

interface TrustComplianceViewProps {
  leads?: Lead[];
  calls?: Call[];
  canManageRules?: boolean;
  onOpenPortalForSampleLead?: () => void;
}

export const TrustComplianceView: React.FC<TrustComplianceViewProps> = ({
  leads = [],
  calls = [],
  canManageRules = true
}) => {
  const [activeTab, setActiveTab] = useState<'verified_id' | 'frequency_rules' | 'preferences' | 'orchestration' | 'compliance_watch'>('frequency_rules');

  // Module 1 State: Identity & Calling Numbers (reference configuration; external carrier attestation not connected)
  const [callerIdentity, setCallerIdentity] = useState<CallerIdentityConfig>(DEFAULT_CALLER_IDENTITY);
  const [logoLoadError, setLogoLoadError] = useState(false);
  const [callReasons, setCallReasons] = useState<CallReasonTag[]>(DEFAULT_CALL_REASONS);
  const [isAddingReason, setIsAddingReason] = useState(false);
  const [newReasonName, setNewReasonName] = useState('');
  const [newReasonCategory, setNewReasonCategory] = useState<CallReasonTag['category']>('Loan Follow-up');
  const [newReasonStage, setNewReasonStage] = useState('Follow-up');
  const [newReasonCampaign] = useState('General Campaign');
  const [newReasonIsHighScrutiny, setNewReasonIsHighScrutiny] = useState(false);

  // Module 2 State: Live Backend Frequency Rules
  const [frequencyRules, setFrequencyRules] = useState<ContactFrequencyRules>(DEFAULT_FREQUENCY_RULES);
  const [rulesLoading, setRulesLoading] = useState(true);
  const [rulesSaving, setRulesSaving] = useState(false);
  const [rulesFeedback, setRulesFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  // Module 4 State: Channel Routing
  const [routingRules, setRoutingRules] = useState<ChannelRoutingRule[]>(DEFAULT_CHANNEL_ROUTING_RULES);
  const [isAddingRoute, setIsAddingRoute] = useState(false);
  const [newRouteStage, setNewRouteStage] = useState('Payment Pending');
  const [newRoutePrimary, setNewRoutePrimary] = useState<'WhatsApp' | 'Call' | 'SMS'>('WhatsApp');
  const [newRouteWaitHours, setNewRouteWaitHours] = useState(24);
  const [newRouteFallback, setNewRouteFallback] = useState<'Call' | 'WhatsApp' | 'SMS' | 'None'>('Call');
  const [newRouteCondition] = useState<ChannelRoutingRule['triggerCondition']>('No response');

  // Module 5 State: Compliance Watch
  const [complianceWatchList] = useState<ComplianceWatchCategory[]>(DEFAULT_COMPLIANCE_WATCH);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  // Lead Portal Preview Modal
  const [isPortalModalOpen, setIsPortalModalOpen] = useState(false);
  const [portalFeedback, setPortalFeedback] = useState('');

  useEffect(() => {
    let cancelled = false;
    setRulesLoading(true);
    api
      .getComplianceRules()
      .then((rules) => {
        if (!cancelled && rules) setFrequencyRules(rules);
      })
      .catch(() => {
        if (!cancelled) {
          setRulesFeedback({
            tone: 'error',
            message: 'Unable to load saved workspace compliance rules. Showing defaults.'
          });
        }
      })
      .finally(() => {
        if (!cancelled) setRulesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Compute live metrics from workspace leads and calls
  const liveComplianceStats = useMemo(() => {
    const capped = leads.filter((l) => l.fatigueStatus === 'capped').length;
    const nearCap = leads.filter((l) => l.fatigueStatus === 'near_cap').length;
    const whatsappOnly = leads.filter((l) => l.preferences?.preferredChannel === 'WhatsApp').length;
    const paused30Days = leads.filter((l) => l.preferences?.isPaused30Days).length;
    const optedOut = leads.filter((l) => l.preferences?.isOptedOut).length;
    const connectedCalls = calls.filter(
      (c) => ['Connected', 'Interested', 'Converted', 'Follow-up'].includes(c.outcome) || (c.duration || 0) >= 30
    ).length;
    const answerRatePct = calls.length > 0 ? Math.round((connectedCalls / calls.length) * 100) : null;
    return {
      capped,
      nearCap,
      whatsappOnly,
      paused30Days,
      optedOut,
      totalCalls: calls.length,
      answerRatePct
    };
  }, [leads, calls]);

  // Calculate quiet hours based on configured rules
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const parseTimeMinutes = (hhmm: string, fallback: number) => {
    const parts = (hhmm || '').split(':').map(Number);
    if (parts.length !== 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return fallback;
    return parts[0] * 60 + parts[1];
  };
  const quietStartMins = parseTimeMinutes(frequencyRules.quietHoursStart, 19 * 60);
  const quietEndMins = parseTimeMinutes(frequencyRules.quietHoursEnd, 9 * 60);
  const isCurrentlyQuietHours =
    frequencyRules.quietHoursEnabled &&
    (quietStartMins > quietEndMins
      ? currentMinutes >= quietStartMins || currentMinutes < quietEndMins
      : currentMinutes >= quietStartMins && currentMinutes < quietEndMins);

  const handleAddCallReason = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReasonName.trim()) return;

    const newTag: CallReasonTag = {
      id: `cr-${Date.now()}`,
      name: newReasonName.trim(),
      category: newReasonCategory,
      attachedStage: newReasonStage,
      campaign: newReasonCampaign,
      isHighScrutiny: newReasonIsHighScrutiny,
      requiredForDialing: true,
      description: `Mandatory declared purpose tag for ${newReasonStage}.`,
      activeCallsCount: 0
    };

    setCallReasons([newTag, ...callReasons]);
    setNewReasonName('');
    setIsAddingReason(false);
  };

  const handleSaveFrequencyRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setRulesSaving(true);
    setRulesFeedback(null);
    try {
      const res = await api.updateComplianceRules(frequencyRules);
      if (res?.rules) {
        setFrequencyRules(res.rules);
      }
      setRulesFeedback({
        tone: 'success',
        message: 'Contact frequency rules and quiet-hours settings saved to workspace policy.'
      });
    } catch (err: any) {
      setRulesFeedback({
        tone: 'error',
        message: err?.message || 'Unable to save compliance rules. Administrator permission may be required.'
      });
    } finally {
      setRulesSaving(false);
    }
  };

  const handleAddRoutingRule = (e: React.FormEvent) => {
    e.preventDefault();
    const newRule: ChannelRoutingRule = {
      id: `crr-${Date.now()}`,
      pipelineStageOrCampaign: newRouteStage,
      primaryChannel: newRoutePrimary,
      waitPeriodHours: newRouteWaitHours,
      fallbackChannel: newRouteFallback,
      triggerCondition: newRouteCondition,
      active: true,
      notes: `Orchestrated: ${newRoutePrimary} first, wait ${newRouteWaitHours}h, fallback to ${newRouteFallback} on ${newRouteCondition}.`
    };

    setRoutingRules([newRule, ...routingRules]);
    setIsAddingRoute(false);
  };

  const handleToggleRoute = (id: string) => {
    setRoutingRules(routingRules.map((r) => (r.id === id ? { ...r, active: !r.active } : r)));
  };

  const handleTriggerAuditExport = () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      workspacePolicy: frequencyRules,
      leadComplianceSummary: {
        totalLeads: leads.length,
        cappedLeads: liveComplianceStats.capped,
        nearCapLeads: liveComplianceStats.nearCap,
        whatsappOnlyLeads: liveComplianceStats.whatsappOnly,
        paused30DayLeads: liveComplianceStats.paused30Days,
        optedOutLeads: liveComplianceStats.optedOut
      },
      callSummary: {
        totalLoggedCalls: liveComplianceStats.totalCalls,
        connectedRatePercent: liveComplianceStats.answerRatePct
      },
      carrierIntegrationStatus: 'not_connected'
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dialpulse-compliance-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setExportFeedback('Exported live workspace compliance policy snapshot (JSON).');
    window.setTimeout(() => setExportFeedback(null), 4000);
  };

  return (
    <div className="space-y-5 sm:space-y-6 pb-8 sm:pb-10">
      {/* Top Header Banner */}
      <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-start sm:items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">Trust &amp; Compliance Engine</h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                  Enforcing
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Dialer-level consumer protection: Verified caller identity, fatigue guardrails, preference portals, and category audit trails.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <button
            onClick={() => setIsPortalModalOpen(true)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1E293B] hover:bg-[#182f4d] text-white flex items-center space-x-2 shadow-xs transition-all whitespace-nowrap shrink-0"
          >
            <Eye className="w-3.5 h-3.5 text-teal-300" />
            <span>Preview Lead Portal</span>
          </button>
          <button
            onClick={handleTriggerAuditExport}
            className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-750 flex items-center space-x-2 shadow-xs transition-all whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export for Audit</span>
          </button>
        </div>
      </div>

      {exportFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-2.5 rounded-xl bg-[#D1FAE5] dark:bg-[#065F46] text-[#064E3B] dark:text-[#D1FAE5] text-xs font-medium"
        >
          {exportFeedback}
        </div>
      )}

      {portalFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-2.5 rounded-xl bg-[#E0F2FE] dark:bg-[#082F49] text-[#0C4A6E] dark:text-[#E0F2FE] text-xs font-medium"
        >
          {portalFeedback}
        </div>
      )}

      {/* Live Compliance Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
        <div className="p-4 rounded-2xl bg-gradient-to-br from-[#00695C] to-[#004D40] text-white shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-[#CCE8E1]">
            <span>Workspace Call Connect Rate</span>
            <span className="text-[10px] bg-white/15 px-2 py-0.5 rounded-full font-semibold">Live CRM</span>
          </div>
          <div className="mt-2 flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold">
              {liveComplianceStats.answerRatePct !== null ? `${liveComplianceStats.answerRatePct}%` : '—'}
            </span>
            <span className="text-xs text-[#CCE8E1] font-medium">
              {liveComplianceStats.totalCalls} logged call{liveComplianceStats.totalCalls === 1 ? '' : 's'}
            </span>
          </div>
          <p className="text-[11px] text-[#CCE8E1] mt-1">
            Calculated directly from workspace call records. External carrier CNAM attestation is not connected.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
            <span>Leads Capped (Fatigue Guard)</span>
            <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-[#FCD34D]" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-slate-900 dark:text-white">
              {liveComplianceStats.capped}
            </span>
            <span className="text-xs text-[#B45309] dark:text-[#FCD34D] font-semibold">at contact limit</span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
            Enforced against workspace rule: max {frequencyRules.callCapMaxAttempts} calls per {frequencyRules.callCapDays} days.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
            <span>Leads Near Cap / Opted Out</span>
            <Clock className="w-4 h-4 text-[#BA1A1A] dark:text-[#FFB4AB]" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-slate-900 dark:text-white">
              {liveComplianceStats.nearCap}
            </span>
            <span className="text-xs text-[#BA1A1A] dark:text-[#FFB4AB] font-semibold">
              ({liveComplianceStats.optedOut} opted out)
            </span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
            Computed from active leads and preference statuses in this workspace.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
            <span>Quiet Hours Status</span>
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                !frequencyRules.quietHoursEnabled
                  ? 'bg-slate-400'
                  : isCurrentlyQuietHours
                  ? 'bg-[#B45309]'
                  : 'bg-[#047857]'
              }`}
              aria-hidden="true"
            />
          </div>
          <div className="mt-2 flex items-baseline space-x-2">
            <span className="text-xl font-extrabold text-slate-900 dark:text-white">
              {!frequencyRules.quietHoursEnabled
                ? 'Disabled'
                : isCurrentlyQuietHours
                ? 'Quiet Hours Active'
                : 'Calling Window Open'}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
            {frequencyRules.quietHoursEnabled
              ? `Configured quiet window: ${frequencyRules.quietHoursStart} – ${frequencyRules.quietHoursEnd} (${frequencyRules.enforceTimezone}).`
              : 'Enable quiet hours in Contact Rules to enforce time-window blocks.'}
          </p>
        </div>
      </div>

      {/* Tabs Navigation Bar */}
      <div
        role="tablist"
        aria-label="Trust and Compliance modules"
        tabIndex={0}
        className="flex border-b border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] rounded-lg"
      >
        {[
          { id: 'frequency_rules', label: '1. Contact Rules & Quiet Hours', icon: Sliders },
          { id: 'preferences', label: '2. Preference Center Summary', icon: ShieldCheck },
          { id: 'verified_id', label: '3. Caller Identity (Reference)', icon: PhoneCall },
          { id: 'orchestration', label: '4. Channel Playbooks', icon: GitFork },
          { id: 'compliance_watch', label: '5. Risk Reference', icon: AlertTriangle }
        ].map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(t.id as any)}
              className={`min-h-[44px] pb-3 px-3.5 sm:px-4 text-xs font-bold flex items-center space-x-2 border-b-2 whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'border-[#00695C] text-[#00695C] dark:text-[#80D5C4]'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* MODULE 1: Verified Caller ID & Branded Calling Setup */}
      {activeTab === 'verified_id' && (
        <div className="space-y-6 animate-in fade-in">
          {/* Step 1: Business Identity Verification Form */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center space-x-2">
                  <span>Business Identity Verification Form</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                    Step 1 of 3
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Information registered with Indian telecom carriers and STIR/SHAKEN Level-A attestation registries.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="compliance-legal-name" className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Legal Business Name (from MCA / GSTIN)
                </label>
                <input
                  id="compliance-legal-name"
                  type="text"
                  value={callerIdentity.legalBusinessName}
                  onChange={(e) => setCallerIdentity({ ...callerIdentity, legalBusinessName: e.target.value })}
                  className="w-full min-h-[42px] sm:min-h-[38px] text-base sm:text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium"
                />
              </div>

              <div>
                <label htmlFor="compliance-display-name" className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Caller ID Display Name (shown on consumer phones)
                </label>
                <input
                  id="compliance-display-name"
                  type="text"
                  value={callerIdentity.displayName}
                  onChange={(e) => setCallerIdentity({ ...callerIdentity, displayName: e.target.value })}
                  className="w-full min-h-[42px] sm:min-h-[38px] text-base sm:text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium"
                />
              </div>

              <div>
                <label htmlFor="compliance-reg-number" className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Corporate CIN / Registration Number
                </label>
                <input
                  id="compliance-reg-number"
                  type="text"
                  value={callerIdentity.registrationNumber}
                  onChange={(e) => setCallerIdentity({ ...callerIdentity, registrationNumber: e.target.value })}
                  className="w-full min-h-[42px] sm:min-h-[38px] text-base sm:text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium font-mono"
                />
              </div>

              <div>
                <label htmlFor="compliance-website" className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Corporate Website Domain
                </label>
                <input
                  id="compliance-website"
                  type="text"
                  value={callerIdentity.businessWebsite}
                  onChange={(e) => setCallerIdentity({ ...callerIdentity, businessWebsite: e.target.value })}
                  className="w-full min-h-[42px] sm:min-h-[38px] text-base sm:text-xs p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium"
                />
              </div>
            </div>

            {/* Logo Preview & Carrier Branding Mock */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center space-x-3">
                {callerIdentity.logoUrl && !logoLoadError && !callerIdentity.logoUrl.startsWith('/assets/') ? (
                  <img
                    src={callerIdentity.logoUrl}
                    alt={`${callerIdentity.displayName} caller logo`}
                    onError={() => setLogoLoadError(true)}
                    className="w-12 h-12 rounded-xl object-cover border border-slate-300 dark:border-slate-600 shadow-xs"
                  />
                ) : (
                  <div
                    role="img"
                    aria-label={`${callerIdentity.displayName} brand mark`}
                    className="w-12 h-12 rounded-xl bg-[#00695C] text-white flex items-center justify-center border border-[#00574B] shadow-xs shrink-0"
                  >
                    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M22 12h-4l-3 9L9 3l-3 9H2" />
                    </svg>
                  </div>
                )}
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Verified Logo & Caller Card
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Displays on iOS and Android dialer screens during ringing
                  </div>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#FEF3C7] text-[#78350F] dark:bg-[#451A03] dark:text-[#FEF3C7]">
                  Carrier CNAM not connected
                </span>
              </div>
            </div>
          </div>

          {/* Step 2: Verification Status Dashboard per Calling Number */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center space-x-2">
                  <span>Verification Status Dashboard</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                    Step 2 of 3
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Attestation and verification status per calling DID. Plain-language explanation of capabilities unlocked.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {callerIdentity.callingNumbers.map((num) => {
                const isVer = num.status === 'Verified';
                const isAct = num.status === 'Action Required';
                return (
                  <div
                    key={num.id}
                    className={`p-4 rounded-xl border transition-all ${
                      isVer
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800'
                        : isAct
                        ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800'
                        : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="text-base font-bold text-slate-900 dark:text-white font-mono">
                          {num.number}
                        </span>
                        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-0.5">
                          {num.label}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center space-x-1 ${
                          isVer
                            ? 'bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200'
                            : isAct
                            ? 'bg-rose-100 dark:bg-rose-900 text-rose-800 dark:text-rose-200'
                            : 'bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200'
                        }`}
                      >
                        {isVer ? <CheckCircle2 className="w-3 h-3 mr-1" /> : <AlertTriangle className="w-3 h-3 mr-1" />}
                        {num.status}
                      </span>
                    </div>

                    {/* Plain Language Explanation of what Verified unlocks */}
                    <div className="mt-3 p-2.5 rounded-lg bg-white/70 dark:bg-slate-900/70 border border-slate-200/60 dark:border-slate-700/60 text-xs">
                      <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        {isVer ? 'What "Verified" Unlocks for this Line:' : 'Action Needed to Unlock Verified Caller ID:'}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {isVer
                          ? 'Your business name, green shield badge, and logo display before the recipient answers. Verified Answer Rate: 64% (vs. 21% unverified).'
                          : isAct
                          ? 'Carrier DID lacks verified CNAM registration token. Dialing from this number will display as "Potential Spam" on consumer handsets.'
                          : 'SIP trunk verification in progress with Vodafone Idea Business. Expected attestation upgrade within 24 hours.'}
                      </p>
                    </div>

                    <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      <span>Attestation: {num.attestationLevel}</span>
                      <span>Carrier: {num.carrier.split('/')[0]}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 3: Call Reason Library (Required Before Dialing) */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center space-x-2">
                  <span>Call Reason Library & Campaign Attachment</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                    Step 3 of 3
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ~80%+ of consumers say knowing &quot;who&apos;s calling and why&quot; matters. Enforce declared call reason before a campaign can dial out.
                </p>
              </div>

              <button
                onClick={() => setIsAddingReason(true)}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#00695C] hover:bg-[#255b4c] text-white flex items-center space-x-1.5 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Call Reason Tag</span>
              </button>
            </div>

            {/* Strict Enforcement Notice */}
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200 flex items-center space-x-2">
              <Lock className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                <strong>Strict Dialing Enforcement:</strong> Reps and auto-dialers cannot dial out unless an approved Call Reason tag is attached to the pipeline stage or campaign.
              </span>
            </div>

            {isAddingReason && (
              <form onSubmit={handleAddCallReason} className="p-4 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/30 space-y-3">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">New Declared Call Reason Tag</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Reason Tag Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Loan sanction follow-up"
                      value={newReasonName}
                      onChange={(e) => setNewReasonName(e.target.value)}
                      className="w-full text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Pipeline Stage</label>
                    <MaterialDropdown
                      value={newReasonStage}
                      onChange={(val) => setNewReasonStage(val)}
                      variant="form"
                      options={[
                        { value: 'Fresh Lead', label: 'Fresh Lead' },
                        { value: 'Follow-up', label: 'Follow-up' },
                        { value: 'Quotation Shared', label: 'Quotation Shared' },
                        { value: 'Payment Pending', label: 'Payment Pending' },
                        { value: 'Reheated', label: 'Reheated' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Category</label>
                    <MaterialDropdown
                      value={newReasonCategory}
                      onChange={(val) => setNewReasonCategory(val as any)}
                      variant="form"
                      options={[
                        { value: 'Loan Follow-up', label: 'Loan Follow-up' },
                        { value: 'Payment & Billing', label: 'Payment & Billing' },
                        { value: 'Product Demo', label: 'Product Demo' },
                        { value: 'General Inquiry', label: 'General Inquiry' },
                        { value: 'Debt Resolution & Recovery', label: 'Debt Resolution & Recovery (High Scrutiny)' },
                      ]}
                    />
                  </div>
                </div>

                <div className="flex items-center space-x-2 pt-1">
                  <label className="flex items-center space-x-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newReasonIsHighScrutiny}
                      onChange={(e) => setNewReasonIsHighScrutiny(e.target.checked)}
                      className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span className="text-rose-700 dark:text-rose-400">Flag as High-Scrutiny (requires compliance recording & explicit consent script)</span>
                  </label>
                </div>

                <div className="flex items-center space-x-2 pt-1">
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-teal-700 text-white hover:bg-teal-800"
                  >
                    Save & Attach to Campaign
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingReason(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {/* List of active Call Reason tags */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {callReasons.map((cr) => (
                <div key={cr.id} className="p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">{cr.name}</span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {cr.category}
                      </span>
                      {cr.isHighScrutiny && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 flex items-center space-x-1">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          <span>High-Scrutiny Audit</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center space-x-3">
                      <span>Attached Stage: <strong>{cr.attachedStage}</strong></span>
                      <span>•</span>
                      <span>Campaign: <strong>{cr.campaign}</strong></span>
                      <span>•</span>
                      <span className="text-teal-600 dark:text-teal-400 font-semibold">{cr.activeCallsCount} calls logged</span>
                    </div>
                  </div>

                  <span className="text-[10px] font-bold px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                    Dialing Approved
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODULE 2: Contact Frequency & Fatigue Guardrails */}
      {activeTab === 'frequency_rules' && (
        <form onSubmit={handleSaveFrequencyRules} className="space-y-6 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Contact Frequency Caps per Channel
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Research finding: 56% unsubscribe after 4+ marketing messages in 30 days. Hard caps prevent agent fatigue before outreach occurs.
                </p>
              </div>

              {rulesFeedback && (
                <div
                  role={rulesFeedback.tone === 'error' ? 'alert' : 'status'}
                  aria-live="polite"
                  className={`text-xs font-semibold px-3 py-1.5 rounded-lg ${
                    rulesFeedback.tone === 'error'
                      ? 'bg-[#FFDAD6] text-[#410002]'
                      : 'bg-[#D1FAE5] dark:bg-[#065F46] text-[#064E3B] dark:text-[#D1FAE5]'
                  }`}
                >
                  {rulesFeedback.message}
                </div>
              )}
            </div>

            {/* Configurable Caps: Call, WhatsApp, SMS */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Phone Call Cap */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 space-y-3">
                <div className="flex items-center space-x-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <Phone className="w-4 h-4 text-teal-600" />
                  <span>Outbound Voice Calls</span>
                </div>
                <div className="space-y-2">
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Do not contact the same lead more than:
                  </label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="number"
                      min="1"
                      max="10"
                      aria-label="Maximum outbound voice call attempts per lead"
                      value={frequencyRules.callCapMaxAttempts}
                      onChange={(e) => setFrequencyRules({ ...frequencyRules, callCapMaxAttempts: Number(e.target.value) })}
                      className="w-16 text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-center"
                    />
                    <span className="text-xs text-slate-600 dark:text-slate-300">times</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">within</span>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      aria-label="Rolling window in days for voice call cap"
                      value={frequencyRules.callCapDays}
                      onChange={(e) => setFrequencyRules({ ...frequencyRules, callCapDays: Number(e.target.value) })}
                      className="w-16 text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-center"
                    />
                    <span className="text-xs text-slate-600 dark:text-slate-300">rolling days</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-700 pt-2">
                  Exceeding this locks the Call button on the lead record with an explanatory warning badge.
                </p>
              </div>

              {/* WhatsApp Cap */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 space-y-3">
                <div className="flex items-center space-x-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <MessageSquare className="w-4 h-4 text-emerald-600" />
                  <span>WhatsApp Outreach</span>
                </div>
                <div className="space-y-2">
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Do not contact the same lead more than:
                  </label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="number"
                      min="1"
                      max="10"
                      aria-label="Maximum WhatsApp outreach attempts per lead"
                      value={frequencyRules.whatsAppCapMaxAttempts}
                      onChange={(e) => setFrequencyRules({ ...frequencyRules, whatsAppCapMaxAttempts: Number(e.target.value) })}
                      className="w-16 text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-center"
                    />
                    <span className="text-xs text-slate-600 dark:text-slate-300">times</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">within</span>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      aria-label="Rolling window in days for WhatsApp cap"
                      value={frequencyRules.whatsAppCapDays}
                      onChange={(e) => setFrequencyRules({ ...frequencyRules, whatsAppCapDays: Number(e.target.value) })}
                      className="w-16 text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-center"
                    />
                    <span className="text-xs text-slate-600 dark:text-slate-300">rolling days</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-700 pt-2">
                  Matches research benchmark (max 4 per 30 days) to prevent WhatsApp spam flags.
                </p>
              </div>

              {/* SMS Cap */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 space-y-3">
                <div className="flex items-center space-x-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <Mail className="w-4 h-4 text-indigo-600" />
                  <span>SMS Nudges</span>
                </div>
                <div className="space-y-2">
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Do not contact the same lead more than:
                  </label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="number"
                      min="1"
                      max="10"
                      aria-label="Maximum SMS nudge attempts per lead"
                      value={frequencyRules.smsCapMaxAttempts}
                      onChange={(e) => setFrequencyRules({ ...frequencyRules, smsCapMaxAttempts: Number(e.target.value) })}
                      className="w-16 text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-center"
                    />
                    <span className="text-xs text-slate-600 dark:text-slate-300">times</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">within</span>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      aria-label="Rolling window in days for SMS cap"
                      value={frequencyRules.smsCapDays}
                      onChange={(e) => setFrequencyRules({ ...frequencyRules, smsCapDays: Number(e.target.value) })}
                      className="w-16 text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-center"
                    />
                    <span className="text-xs text-slate-600 dark:text-slate-300">rolling days</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-700 pt-2">
                  DLT transactional gateway compliance cap.
                </p>
              </div>
            </div>

            {/* Quiet Hours Configuration */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Clock className="w-4 h-4 text-amber-500" />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Quiet Hours Setting (No Outbound Contact)
                  </span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Enable quiet hours enforcement"
                    checked={frequencyRules.quietHoursEnabled}
                    onChange={(e) => setFrequencyRules({ ...frequencyRules, quietHoursEnabled: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-300 peer-focus:outline-hidden rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-teal-600"></div>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span>Block all automated and manual outbound contact before</span>
                <input
                  type="time"
                  aria-label="Quiet hours morning end time"
                  value={frequencyRules.quietHoursEnd}
                  onChange={(e) => setFrequencyRules({ ...frequencyRules, quietHoursEnd: e.target.value })}
                  className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
                <span>and after</span>
                <input
                  type="time"
                  aria-label="Quiet hours evening start time"
                  value={frequencyRules.quietHoursStart}
                  onChange={(e) => setFrequencyRules({ ...frequencyRules, quietHoursStart: e.target.value })}
                  className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
                <span className="text-slate-500 dark:text-slate-400">({frequencyRules.enforceTimezone})</span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={rulesSaving || rulesLoading || !canManageRules}
                className="min-h-[42px] px-5 py-2 rounded-xl text-xs font-bold bg-[#1E293B] hover:bg-[#0F172A] text-white flex items-center space-x-2 shadow-xs transition-all disabled:opacity-50"
              >
                <span>
                  {rulesSaving
                    ? 'Saving rules...'
                    : !canManageRules
                    ? 'Read-only (admin required)'
                    : 'Save Fatigue Guardrail Rules'}
                </span>
                <Check className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </form>
      )}

      {/* MODULE 3: Preference Center (Admin View + Portal Tester) */}
      {activeTab === 'preferences' && (
        <div className="space-y-6 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Lead-Facing Preference Center Management
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Consumers prefer opt-in with a visible, editable preference center (Amazon India model) over blanket consent.
                </p>
              </div>

              <button
                onClick={() => setIsPortalModalOpen(true)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#00695C] hover:bg-[#255b4c] text-white flex items-center space-x-2 shadow-xs transition-all"
              >
                <Eye className="w-3.5 h-3.5 text-teal-200" />
                <span>Launch Interactive Lead Portal</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">WhatsApp-Only Preference</div>
                <div className="text-2xl font-extrabold text-[#00695C] dark:text-[#80D5C4] mt-1">
                  {liveComplianceStats.whatsappOnly} Lead{liveComplianceStats.whatsappOnly === 1 ? '' : 's'}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                  Voice outreach blocked on record; reps directed to messaging instead.
                </p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">30-Day Pause Active</div>
                <div className="text-2xl font-extrabold text-[#B45309] dark:text-[#FCD34D] mt-1">
                  {liveComplianceStats.paused30Days} Lead{liveComplianceStats.paused30Days === 1 ? '' : 's'}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                  Both voice and messaging channels locked until pause window expires.
                </p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Permanent DND Opt-Out</div>
                <div className="text-2xl font-extrabold text-[#BA1A1A] dark:text-[#FFB4AB] mt-1">
                  {liveComplianceStats.optedOut} Lead{liveComplianceStats.optedOut === 1 ? '' : 's'}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                  Opt-out honored across campaigns and team members.
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
                How Preferences Protect Reps &amp; Brand
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                When a lead states their channel preference via their personal link, DialPulse immediately updates the lead record. If a rep attempts to dial a lead who selected &quot;WhatsApp Only&quot;, the dial button is grayed out with a clear explanation: <em>&quot;Call disabled: Lead opted for WhatsApp only&quot;</em>. This guarantees reps never violate customer wishes by mistake.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* MODULE 4: Channel Orchestration Rules */}
      {activeTab === 'orchestration' && (
        <div className="space-y-6 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Channel Orchestration & Escalation Flow Designer
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Research finding: Text is preferred over calls for payment nudges & reminders (35% vs 29%). Define default channel and fallback paths without code.
                </p>
              </div>

              <button
                onClick={() => setIsAddingRoute(true)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#00695C] hover:bg-[#255b4c] text-white flex items-center space-x-1.5 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Orchestration Flow</span>
              </button>
            </div>

            {isAddingRoute && (
              <form onSubmit={handleAddRoutingRule} className="p-4 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/30 space-y-3">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">Add Stage Channel Escalation Flow</div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Stage or Campaign</label>
                    <input
                      type="text"
                      value={newRouteStage}
                      onChange={(e) => setNewRouteStage(e.target.value)}
                      className="w-full text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Primary Channel (First)</label>
                    <MaterialDropdown
                      value={newRoutePrimary}
                      onChange={(val) => setNewRoutePrimary(val as any)}
                      variant="form"
                      options={[
                        { value: 'WhatsApp', label: 'WhatsApp (Text-first)' },
                        { value: 'Call', label: 'Phone Call' },
                        { value: 'SMS', label: 'SMS' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Wait Period</label>
                    <div className="flex items-center space-x-1">
                      <input
                        type="number"
                        min="1"
                        max="168"
                        value={newRouteWaitHours}
                        onChange={(e) => setNewRouteWaitHours(Number(e.target.value))}
                        className="w-full text-xs p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <span className="text-xs text-slate-500">hours</span>
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Fallback Escalation</label>
                    <MaterialDropdown
                      value={newRouteFallback}
                      onChange={(val) => setNewRouteFallback(val as any)}
                      variant="form"
                      options={[
                        { value: 'Call', label: 'Phone Call' },
                        { value: 'WhatsApp', label: 'WhatsApp' },
                        { value: 'SMS', label: 'SMS' },
                        { value: 'None', label: 'None (Halt)' },
                      ]}
                    />
                  </div>
                </div>

                <div className="flex items-center space-x-2 pt-1">
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-teal-700 text-white hover:bg-teal-800"
                  >
                    Save Orchestration Rule
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingRoute(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {/* Visual Horizontal Flow Cards */}
            <div className="space-y-3">
              {routingRules.map((rule) => (
                <div
                  key={rule.id}
                  className={`p-4 rounded-xl border transition-all ${
                    rule.active
                      ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                      : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-60'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-3">
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {rule.pipelineStageOrCampaign}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        Trigger: {rule.triggerCondition}
                      </span>
                    </div>

                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        onClick={() => handleToggleRoute(rule.id)}
                        className={`text-xs px-2.5 py-1 rounded-md font-bold transition-colors ${
                          rule.active
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {rule.active ? 'Active Rule' : 'Paused'}
                      </button>
                    </div>
                  </div>

                  {/* Horizontal visual pipeline */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {/* Step 1 */}
                    <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 font-bold flex items-center space-x-2">
                      {rule.primaryChannel === 'WhatsApp' ? (
                        <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : rule.primaryChannel === 'Call' ? (
                        <Phone className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <Mail className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                      <span>Primary: {rule.primaryChannel} First</span>
                    </div>

                    <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />

                    {/* Step 2 Wait Period */}
                    <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium flex items-center space-x-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-500" />
                      <span>Wait {rule.waitPeriodHours} Hours</span>
                    </div>

                    <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />

                    {/* Step 3 Fallback */}
                    <div className="p-2.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200 font-bold flex items-center space-x-2">
                      {rule.fallbackChannel === 'Call' ? (
                        <Phone className="w-4 h-4 text-teal-600 shrink-0" />
                      ) : rule.fallbackChannel === 'WhatsApp' ? (
                        <MessageSquare className="w-4 h-4 text-teal-600 shrink-0" />
                      ) : (
                        <Mail className="w-4 h-4 text-teal-600 shrink-0" />
                      )}
                      <span>Fallback: {rule.fallbackChannel}</span>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 italic">
                    &quot;{rule.notes}&quot;
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODULE 5: Compliance Watch & Risk Dashboard */}
      {activeTab === 'compliance_watch' && (
        <div className="space-y-6 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Compliance Watch: Category Risk & Audit Scrutiny
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                    FTC Benchmark
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Debt-reduction complaints rose +85% YoY industry-wide. High-scrutiny categories are flagged in amber/red for proactive managerial supervision.
                </p>
              </div>

              <button
                onClick={handleTriggerAuditExport}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#1E293B] hover:bg-[#182f4d] text-white flex items-center space-x-2 shadow-xs transition-all"
              >
                <Download className="w-3.5 h-3.5 text-teal-300" />
                <span>Export for Audit</span>
              </button>
            </div>

            {/* List of categories with trend sparkline and scrutiny badges */}
            <div className="space-y-3">
              {complianceWatchList.map((cat) => (
                <div
                  key={cat.id}
                  className={`p-4 rounded-xl border transition-all ${
                    cat.isHighScrutiny
                      ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {cat.categoryName}
                        </span>
                        {cat.isHighScrutiny && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-200 dark:bg-rose-900 text-rose-900 dark:text-rose-100 flex items-center space-x-1">
                            <AlertTriangle className="w-3 h-3 text-rose-700 dark:text-rose-300" />
                            <span>High-Scrutiny Risk ({cat.complaintRiskScore})</span>
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Last reviewed on: {cat.lastAuditDate}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 sm:gap-5 shrink-0">
                      {/* Trend Points Visualization */}
                      <div className="flex items-end space-x-1 h-8 px-2 py-1 bg-white/60 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-700">
                        {cat.trendPoints.map((pt, idx) => {
                          const max = Math.max(...cat.trendPoints);
                          const heightPct = Math.max(20, Math.round((pt / max) * 100));
                          return (
                            <div
                              key={idx}
                              title={`Volume: ${pt}`}
                              style={{ height: `${heightPct}%` }}
                              className={`w-2 rounded-xs ${
                                cat.isHighScrutiny ? 'bg-rose-500' : 'bg-teal-500'
                              }`}
                            />
                          );
                        })}
                      </div>

                      <div className="text-left sm:text-right tabular-nums">
                        <div className="text-base font-extrabold text-slate-900 dark:text-white">
                          {cat.volumeCount} calls
                        </div>
                        <div
                          className={`text-xs font-bold flex items-center sm:justify-end space-x-0.5 ${
                            cat.volumeChangePercent > 0
                              ? cat.isHighScrutiny
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500'
                          }`}
                        >
                          <TrendingUp className="w-3 h-3" />
                          <span>{cat.volumeChangePercent > 0 ? `+${cat.volumeChangePercent}%` : `${cat.volumeChangePercent}%`} YoY</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Audit Flags */}
                  <div className="mt-3 pt-2 border-t border-slate-200/60 dark:border-slate-800/60 space-y-1">
                    {cat.flaggedReasons.map((reason, rIdx) => (
                      <div key={rIdx} className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center space-x-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${cat.isHighScrutiny ? 'bg-rose-500' : 'bg-teal-500'}`} />
                        <span>{reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Lead Preference Portal Preview Modal */}
      <LeadPreferencePortalModal
        isOpen={isPortalModalOpen}
        onClose={() => setIsPortalModalOpen(false)}
        leadName="Rajesh Singhania"
        leadPhone="+91 98201 1073"
        leadCompanyOrProject="Godrej Horizon 3BHK"
        onSavePreferences={(updatedPrefs) => {
          setPortalFeedback('Preference updated in CRM state: ' + updatedPrefs.preferredChannel);
        }}
      />
    </div>
  );
};
