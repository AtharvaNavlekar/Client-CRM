import React, { useState, useEffect } from 'react';
import { authFetch } from '../../services/api';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { Dialog } from '../ui/Dialog';
import {
  Building2,
  ShieldAlert,
  UserSquare2,
  CreditCard,
  ToggleRight,
  AlertTriangle,
  CheckCircle2,
  X
} from 'lucide-react';

interface TenantMetrics {
  id: string;
  name: string;
  slug: string;
  status: string;
  tier?: string;
  userCount: number;
  leadCount: number;
  callVolume30d: number;
}

interface SecurityAlertItem {
  id: string;
  timestamp: string;
  type: string;
  severity: string;
  tenantName?: string;
  sourceIp?: string;
  details?: string;
}

interface BillingInfo {
  totalMRR: number;
  tierCounts: { enterprise?: number; growth?: number; starter?: number };
  prioritizedInvoices?: any[];
  allInvoices?: any[];
}

type PendingAction =
  | { type: 'impersonate'; tenant: TenantMetrics }
  | { type: 'suspend'; tenant: TenantMetrics }
  | { type: 'reactivate'; tenant: TenantMetrics }
  | null;

export const PlatformDashboardView: React.FC = () => {
  const { currentUser } = useAuth();
  const { hasCapability } = usePolicy();
  const platformRole = String(currentUser?.role || '').toLowerCase();
  const isPlatformAdmin = platformRole === 'platform_admin' || hasCapability('managePlatform');
  const canViewSoc = isPlatformAdmin || platformRole === 'platform_security' || hasCapability('viewPlatformSecurity');
  const canImpersonate = isPlatformAdmin || platformRole === 'platform_support' || hasCapability('impersonateTenant');

  const [activeTab, setActiveTab] = useState<'tenants' | 'soc' | 'impersonate' | 'billing' | 'features'>(
    platformRole === 'platform_security' ? 'soc' : 'tenants'
  );

  const [tenants, setTenants] = useState<TenantMetrics[]>([]);
  const [alerts, setAlerts] = useState<SecurityAlertItem[]>([]);
  const [impersonationSessions, setImpersonationSessions] = useState<any[]>([]);
  const [billing, setBilling] = useState<BillingInfo | null>(null);
  const [features, setFeatures] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [actionReason, setActionReason] = useState('');
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);

  useEffect(() => {
    if (!currentUser?.isPlatformStaff) return;
    fetchData(activeTab);
  }, [activeTab, currentUser]);

  const fetchData = async (tab: string) => {
    try {
      if (tab === 'tenants') {
        const res = await authFetch('/api/platform/tenants');
        if (res.ok) setTenants(await res.json());
      } else if (tab === 'soc' || tab === 'impersonate') {
        const res = await authFetch('/api/platform/soc/alerts');
        if (res.ok) {
          const data = await res.json();
          setAlerts(data.alerts || []);
          setImpersonationSessions(data.impersonationSessions || []);
        }
      } else if (tab === 'billing') {
        const res = await authFetch('/api/platform/billing');
        if (res.ok) setBilling(await res.json());
      } else if (tab === 'features') {
        const res = await authFetch('/api/platform/features');
        if (res.ok) setFeatures(await res.json());
      }
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message || 'Unable to load platform data.' });
    }
  };

  const openActionDialog = (action: PendingAction) => {
    setPendingAction(action);
    setActionReason('');
    setFeedback(null);
  };

  const handleConfirmAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction) return;
    const requiresReason = pendingAction.type === 'impersonate' || pendingAction.type === 'suspend';
    if (requiresReason && !actionReason.trim()) {
      setFeedback({ tone: 'error', message: 'Please provide an audit reason before continuing.' });
      return;
    }

    setIsSubmittingAction(true);
    try {
      if (pendingAction.type === 'impersonate') {
        const res = await authFetch('/api/platform/impersonate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetTenantId: pendingAction.tenant.id,
            reason: actionReason.trim()
          })
        });
        if (res.ok) {
          setPendingAction(null);
          setFeedback({
            tone: 'success',
            message: `Impersonation session started for ${pendingAction.tenant.name}. Reloading workspace...`
          });
          window.setTimeout(() => window.location.reload(), 600);
        } else {
          const error = await res.json().catch(() => ({}));
          setFeedback({ tone: 'error', message: error.error || 'Failed to start impersonation session.' });
        }
      } else {
        const endpointAction = pendingAction.type === 'suspend' ? 'suspend' : 'reactivate';
        const res = await authFetch(`/api/platform/tenants/${pendingAction.tenant.id}/${endpointAction}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmed: true, reason: actionReason.trim() })
        });
        if (res.ok) {
          const tenantName = pendingAction.tenant.name;
          const verb = pendingAction.type === 'suspend' ? 'suspended' : 'reactivated';
          setPendingAction(null);
          setFeedback({ tone: 'success', message: `${tenantName} has been ${verb}.` });
          await fetchData('tenants');
        } else {
          const err = await res.json().catch(() => ({}));
          setFeedback({ tone: 'error', message: err.error || 'Tenant status update failed.' });
        }
      }
    } catch (err: any) {
      setFeedback({ tone: 'error', message: err?.message || 'Unable to reach platform service.' });
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const ALL_TABS = [
    { id: 'tenants' as const, label: 'Tenants', icon: Building2, visible: true },
    { id: 'soc' as const, label: 'Security (SOC)', icon: ShieldAlert, visible: canViewSoc },
    { id: 'impersonate' as const, label: 'Impersonation', icon: UserSquare2, visible: canViewSoc },
    { id: 'billing' as const, label: 'Billing', icon: CreditCard, visible: isPlatformAdmin },
    { id: 'features' as const, label: 'Features', icon: ToggleRight, visible: isPlatformAdmin }
  ];
  const TABS = ALL_TABS.filter((t) => t.visible);

  if (!currentUser?.isPlatformStaff) {
    return (
      <div className="p-8 flex flex-col items-center justify-center min-h-[50vh]">
        <AlertTriangle className="w-12 h-12 text-[#BA1A1A] mb-4" aria-hidden="true" />
        <h1 className="text-xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">Access restricted</h1>
        <p className="text-sm text-[#475569] dark:text-[#94A3B8]">
          Platform Control Plane is available only to authorized platform staff.
        </p>
      </div>
    );
  }

  const invoices = billing ? billing.allInvoices ?? billing.prioritizedInvoices ?? [] : [];
  const platformTitle =
    platformRole === 'platform_security'
      ? 'Platform Security Operations'
      : platformRole === 'platform_support'
      ? 'Platform Support Directory'
      : 'Platform Control Plane';
  const platformSubtitle =
    platformRole === 'platform_security'
      ? 'Cross-tenant security alerts, audit trail review, and read-only tenant posture.'
      : platformRole === 'platform_support'
      ? 'Tenant directory lookup and support assistance (isolated from tenant customer data).'
      : 'Manage tenant lifecycles, security alerts, impersonation history, billing, and feature flags.';

  return (
    <div id="platform-control-plane" data-platform-role={platformRole} className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">{platformTitle}</h1>
          <p className="text-sm text-[#475569] dark:text-[#94A3B8]">
            {platformSubtitle}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          aria-live={feedback.tone === 'error' ? 'assertive' : 'polite'}
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.tone === 'error'
              ? 'bg-[#FFDAD6] text-[#410002] border-[#BA1A1A]/40'
              : 'bg-[#D1FAE5] text-[#064E3B] border-[#047857]/40'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.tone === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center hover:bg-black/10"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Platform control plane sections"
        tabIndex={0}
        className="flex overflow-x-auto no-scrollbar gap-2 border-b border-[#CBD5E1] dark:border-[#334155] pb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] rounded-lg"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-t-lg transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#A3F2E4] border-b-2 border-[#00695C]'
                  : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="font-medium text-sm">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        {activeTab === 'tenants' && (
          <div className="bg-white dark:bg-[#161A19] rounded-xl shadow-xs border border-[#CBD5E1] dark:border-[#334155] overflow-hidden">
            <div
              tabIndex={0}
              role="region"
              aria-label="Tenant workspaces table"
              className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
            >
              <table className="w-full min-w-[680px] text-sm text-left tabular-nums">
                <thead className="bg-[#F1F5F4] dark:bg-[#1E293B] text-[#475569] dark:text-[#94A3B8] font-medium">
                  <tr>
                    <th className="px-6 py-4">Tenant Name</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4">Tier</th>
                    <th className="px-6 py-4 text-right">Users</th>
                    <th className="px-6 py-4 text-right">Leads</th>
                    <th className="px-6 py-4 text-right">Calls (30d)</th>
                    <th className="px-6 py-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#334155]">
                  {tenants.map((t) => (
                    <tr key={t.id} className="hover:bg-[#F8FAF9] dark:hover:bg-[#202423]">
                      <td className="px-6 py-4 font-medium text-[#0F172A] dark:text-[#F1F5F9]">{t.name}</td>
                      <td className="px-6 py-4">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${
                            t.status === 'active'
                              ? 'bg-[#D1FAE5] text-[#064E3B] dark:bg-[#065F46] dark:text-[#D1FAE5]'
                              : t.status === 'suspended'
                              ? 'bg-[#FFDAD6] text-[#410002] dark:bg-[#93000A] dark:text-[#FFDAD6]'
                              : 'bg-[#F1F5F4] text-[#475569] dark:bg-[#202726] dark:text-[#94A3B8]'
                          }`}
                        >
                          {t.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-6 py-4 capitalize">{t.tier || 'Starter'}</td>
                      <td className="px-6 py-4 text-right">{t.userCount}</td>
                      <td className="px-6 py-4 text-right">{t.leadCount}</td>
                      <td className="px-6 py-4 text-right">{t.callVolume30d}</td>
                      <td className="px-6 py-4 text-center whitespace-nowrap space-x-3">
                        {canImpersonate && (
                          <button
                            type="button"
                            onClick={() => openActionDialog({ type: 'impersonate', tenant: t })}
                            className="min-h-[36px] inline-flex items-center px-2 font-medium text-[#00695C] dark:text-[#80D5C4] hover:underline"
                          >
                            Impersonate
                          </button>
                        )}
                        {isPlatformAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              openActionDialog({
                                type: t.status === 'active' ? 'suspend' : 'reactivate',
                                tenant: t
                              })
                            }
                            className={`min-h-[36px] inline-flex items-center px-2 font-medium ${
                              t.status === 'active'
                                ? 'text-[#BA1A1A] dark:text-[#FFB4AB]'
                                : 'text-[#047857] dark:text-[#34D399]'
                            } hover:underline`}
                          >
                            {t.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        )}
                        {!canImpersonate && !isPlatformAdmin && (
                          <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">Read-only</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {tenants.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-6 py-8 text-center text-[#475569] dark:text-[#94A3B8]">
                        No tenants found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'soc' && (
          <div className="bg-white dark:bg-[#161A19] rounded-xl shadow-xs border border-[#CBD5E1] dark:border-[#334155] overflow-hidden p-4 sm:p-6">
            <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-4">
              Cross-Tenant Security Alerts
            </h2>
            <div className="space-y-4">
              {alerts.map((a) => (
                <div
                  key={a.id}
                  className="flex gap-4 p-4 rounded-lg bg-[#F8FAF9] dark:bg-[#1E293B] border border-[#BA1A1A]/40"
                >
                  <ShieldAlert className="w-5 h-5 text-[#BA1A1A] dark:text-[#FFB4AB] shrink-0" aria-hidden="true" />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{a.type}</span>
                      <span className="text-xs font-semibold text-[#410002] dark:text-[#FFDAD6] bg-[#FFDAD6] dark:bg-[#93000A] px-2 py-0.5 rounded-full uppercase">
                        {a.severity}
                      </span>
                    </div>
                    <p className="text-sm text-[#475569] dark:text-[#94A3B8] mt-1">
                      Tenant: {a.tenantName || 'Unknown'} | IP: {a.sourceIp || '—'}
                    </p>
                    {a.details && <p className="text-sm text-[#0F172A] dark:text-[#F1F5F9] mt-2">{a.details}</p>}
                  </div>
                </div>
              ))}
              {alerts.length === 0 && (
                <div className="text-center py-8 text-[#475569] dark:text-[#94A3B8]">
                  No security alerts detected.
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'impersonate' && (
          <div className="bg-white dark:bg-[#161A19] rounded-xl shadow-xs border border-[#CBD5E1] dark:border-[#334155] overflow-hidden p-6">
            <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-4">
              Impersonation Sessions
            </h2>
            <div className="space-y-4">
              {impersonationSessions.map((s) => (
                <div
                  key={s.id}
                  className={`p-4 rounded-lg border ${
                    s.active
                      ? 'border-[#B45309] bg-[#FEF3C7]/40 dark:bg-[#451A03]/30'
                      : 'border-[#CBD5E1] dark:border-[#334155] opacity-75'
                  }`}
                >
                  <div className="flex justify-between items-start gap-3">
                    <div>
                      <h3 className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        Platform User: {s.platformUserName}
                      </h3>
                      <p className="text-sm text-[#475569] dark:text-[#94A3B8] mt-1">
                        Target Tenant: {s.targetTenantName}
                      </p>
                      <p className="text-sm text-[#475569] dark:text-[#94A3B8]">Reason: {s.reason}</p>
                    </div>
                    <span
                      className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${
                        s.active
                          ? 'bg-[#FEF3C7] text-[#78350F] dark:bg-[#451A03] dark:text-[#FEF3C7]'
                          : 'bg-[#F1F5F4] text-[#475569] dark:bg-[#202726] dark:text-[#94A3B8]'
                      }`}
                    >
                      {s.active ? 'Active' : 'Ended'}
                    </span>
                  </div>
                </div>
              ))}
              {impersonationSessions.length === 0 && (
                <div className="text-center py-8 text-[#475569] dark:text-[#94A3B8]">
                  No impersonation history.
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'billing' && billing && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
              <div className="bg-white dark:bg-[#161A19] p-5 sm:p-6 rounded-xl border border-[#CBD5E1] dark:border-[#334155]">
                <div className="text-sm text-[#475569] dark:text-[#94A3B8] mb-1">Total MRR</div>
                <div className="text-3xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  ₹{(billing.totalMRR || 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="bg-white dark:bg-[#161A19] p-5 sm:p-6 rounded-xl border border-[#CBD5E1] dark:border-[#334155]">
                <div className="text-sm text-[#475569] dark:text-[#94A3B8] mb-1">Enterprise Tenants</div>
                <div className="text-3xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {billing.tierCounts?.enterprise ?? 0}
                </div>
              </div>
              <div className="bg-white dark:bg-[#161A19] p-5 sm:p-6 rounded-xl border border-[#CBD5E1] dark:border-[#334155]">
                <div className="text-sm text-[#475569] dark:text-[#94A3B8] mb-1">Growth Tenants</div>
                <div className="text-3xl font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {billing.tierCounts?.growth ?? 0}
                </div>
              </div>
              <div className="bg-white dark:bg-[#161A19] p-5 sm:p-6 rounded-xl border border-[#CBD5E1] dark:border-[#334155]">
                <div className="text-sm text-[#475569] dark:text-[#94A3B8] mb-1">Failed Invoices</div>
                <div className="text-3xl font-bold text-[#BA1A1A] dark:text-[#FFB4AB]">
                  {invoices.filter((i: any) => i.status === 'failed').length}
                </div>
              </div>
            </div>
            <div className="bg-white dark:bg-[#161A19] rounded-xl shadow-xs border border-[#CBD5E1] dark:border-[#334155] overflow-hidden p-4 sm:p-6">
              <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-4">Invoices</h2>
              <div
                tabIndex={0}
                role="region"
                aria-label="Tenant invoices table"
                className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
              >
                <table className="w-full min-w-[560px] text-sm text-left tabular-nums">
                  <thead className="bg-[#F1F5F4] dark:bg-[#1E293B] text-[#475569] dark:text-[#94A3B8] font-medium">
                    <tr>
                      <th className="px-4 py-3">Tenant</th>
                      <th className="px-4 py-3">Invoice ID</th>
                      <th className="px-4 py-3">Amount</th>
                      <th className="px-4 py-3">Due Date</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#334155]">
                    {invoices.map((inv: any) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-3 font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          {inv.tenantName}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">{inv.invoiceId}</td>
                        <td className="px-4 py-3">₹{(inv.amount || 0).toLocaleString('en-IN')}</td>
                        <td className="px-4 py-3">{new Date(inv.dueDate).toLocaleDateString()}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${
                              inv.status === 'paid'
                                ? 'bg-[#D1FAE5] text-[#064E3B]'
                                : inv.status === 'overdue' || inv.status === 'failed'
                                ? 'bg-[#FFDAD6] text-[#410002]'
                                : 'bg-[#FEF3C7] text-[#78350F]'
                            }`}
                          >
                            {String(inv.status || '').toUpperCase()}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {invoices.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-[#475569] dark:text-[#94A3B8]">
                          No invoices recorded.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'features' && (
          <div className="bg-white dark:bg-[#161A19] rounded-xl shadow-xs border border-[#CBD5E1] dark:border-[#334155] overflow-hidden p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Feature Flags</h2>
                <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                  Read-only inventory. Rollout changes are managed via deployment configuration.
                </p>
              </div>
            </div>
            <div className="space-y-4">
              {features.map((f) => (
                <div
                  key={f.id}
                  className="p-4 rounded-lg border border-[#CBD5E1] dark:border-[#334155] flex flex-wrap justify-between items-center gap-3"
                >
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{f.key}</h3>
                    <p className="text-sm text-[#475569] dark:text-[#94A3B8] mt-1">{f.description}</p>
                    <div className="flex flex-wrap gap-2 mt-3">
                      <span
                        className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                          f.enabledGlobally
                            ? 'bg-[#D1FAE5] text-[#064E3B]'
                            : 'bg-[#F1F5F4] text-[#475569] dark:bg-[#202726] dark:text-[#94A3B8]'
                        }`}
                      >
                        Global: {f.enabledGlobally ? 'ON' : 'OFF'}
                      </span>
                      <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[#E0F2FE] text-[#0C4A6E] tabular-nums">
                        Rollout: {f.rolloutPercentage}%
                      </span>
                      {f.enabledForTenantIds?.length > 0 && (
                        <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[#F1F5F4] text-[#0F172A] tabular-nums">
                          Specific Tenants: {f.enabledForTenantIds.length}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-xs font-medium px-3 py-1.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-[#475569] dark:text-[#94A3B8]">
                    Managed via config
                  </span>
                </div>
              ))}
              {features.length === 0 && (
                <div className="text-center py-8 text-[#475569] dark:text-[#94A3B8]">
                  No feature flags registered.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Accessible Confirmation / Reason Dialog */}
      <Dialog
        isOpen={pendingAction !== null}
        onClose={() => !isSubmittingAction && setPendingAction(null)}
        title={
          pendingAction?.type === 'impersonate'
            ? `Impersonate ${pendingAction.tenant.name}`
            : pendingAction?.type === 'suspend'
            ? `Suspend ${pendingAction.tenant.name}`
            : pendingAction?.type === 'reactivate'
            ? `Reactivate ${pendingAction.tenant.name}`
            : ''
        }
        description={
          pendingAction?.type === 'impersonate'
            ? 'All actions performed during impersonation are recorded in the platform audit log.'
            : pendingAction?.type === 'suspend'
            ? 'Suspending a tenant blocks sign-ins and API traffic for its users.'
            : 'Reactivating restores access for authorized users in this tenant.'
        }
        size="sm"
      >
        <form onSubmit={handleConfirmAction} className="space-y-4">
          {(pendingAction?.type === 'impersonate' || pendingAction?.type === 'suspend') && (
            <div>
              <label
                htmlFor="platform-action-reason"
                className="block text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1.5"
              >
                Audit reason (required)
              </label>
              <textarea
                id="platform-action-reason"
                rows={3}
                required
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="Enter ticket reference or operational justification..."
                className="w-full p-2.5 text-sm rounded-xl border border-[#64748B] dark:border-[#7E8FA6] bg-white dark:bg-[#111514] text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#00695C]"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isSubmittingAction}
              onClick={() => setPendingAction(null)}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold rounded-xl border border-[#CBD5E1] dark:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F1F5F4] dark:hover:bg-[#202726]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmittingAction}
              className={`min-h-[40px] px-4 py-2 text-xs font-semibold rounded-xl text-white transition-colors disabled:opacity-60 ${
                pendingAction?.type === 'suspend'
                  ? 'bg-[#BA1A1A] hover:bg-[#93000A]'
                  : 'bg-[#00695C] hover:bg-[#005248]'
              }`}
            >
              {isSubmittingAction
                ? 'Applying...'
                : pendingAction?.type === 'impersonate'
                ? 'Start Impersonation'
                : pendingAction?.type === 'suspend'
                ? 'Confirm Suspend'
                : 'Confirm Reactivate'}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
