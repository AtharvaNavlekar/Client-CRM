import React from 'react';
import {
  FileSpreadsheet,
  BarChart2,
  Sliders,
  Users2,
  ChevronRight,
  Table,
  CheckCircle2,
  Circle,
  Smartphone,
  Headphones,
  Landmark,
  ShieldCheck,
  Info,
  ArrowRight
} from 'lucide-react';
import { CustomField, PipelineStageConfig } from '../../types';

interface GettingStartedViewProps {
  onNavigateToLeads: () => void;
  onNavigateToDashboard: () => void;
  onNavigateToLeaderboard: () => void;
  onNavigateToSettings?: () => void;
  onNavigateToSupport?: () => void;
  onNavigateToLoanProducts?: () => void;
  onNavigateToCompliance?: () => void;
  onOpenBulkImport?: () => void;
  leadsCount?: number;
  callsCount?: number;
  customFields?: CustomField[];
  pipelineStages?: PipelineStageConfig[];
  canImportLeads?: boolean;
  canManageSettings?: boolean;
  canViewLoanProducts?: boolean;
}

export const GettingStartedView: React.FC<GettingStartedViewProps> = ({
  onNavigateToLeads,
  onNavigateToDashboard,
  onNavigateToLeaderboard,
  onNavigateToSettings,
  onNavigateToSupport,
  onNavigateToLoanProducts,
  onNavigateToCompliance,
  onOpenBulkImport,
  leadsCount = 0,
  callsCount = 0,
  customFields = [],
  pipelineStages = [],
  canImportLeads = true,
  canManageSettings = true,
  canViewLoanProducts = true
}) => {
  const checklist = [
    {
      id: 'leads',
      title: 'Load workspace leads',
      description:
        leadsCount > 0
          ? `${leadsCount} lead record${leadsCount === 1 ? '' : 's'} currently available in this workspace.`
          : 'Import a CSV roster or create your first lead to begin outbound follow-ups.',
      completed: leadsCount > 0,
      actionLabel: canImportLeads && onOpenBulkImport ? 'Open CSV import' : 'Open leads',
      onAction: canImportLeads && onOpenBulkImport ? onOpenBulkImport : onNavigateToLeads
    },
    {
      id: 'stages',
      title: 'Review pipeline stages',
      description:
        pipelineStages.length > 0
          ? `${pipelineStages.length} pipeline stage${pipelineStages.length === 1 ? '' : 's'} configured for deal progression.`
          : 'Configure lead progression stages in Settings.',
      completed: pipelineStages.length > 0,
      actionLabel: canManageSettings && onNavigateToSettings ? 'Configure stages' : 'View leads',
      onAction: canManageSettings && onNavigateToSettings ? onNavigateToSettings : onNavigateToLeads
    },
    {
      id: 'fields',
      title: 'Verify custom lead fields',
      description:
        customFields.length > 0
          ? `${customFields.length} custom field${customFields.length === 1 ? '' : 's'} active (${customFields
              .slice(0, 3)
              .map((f) => f.label)
              .join(', ')}${customFields.length > 3 ? ', …' : ''}).`
          : 'Add tenant-specific fields in Settings to capture qualification attributes.',
      completed: customFields.length > 0,
      actionLabel: canManageSettings && onNavigateToSettings ? 'Manage fields' : 'Open leads',
      onAction: canManageSettings && onNavigateToSettings ? onNavigateToSettings : onNavigateToLeads
    },
    {
      id: 'calls',
      title: 'Log outbound call activity',
      description:
        callsCount > 0
          ? `${callsCount} call record${callsCount === 1 ? '' : 's'} logged and tracked against compliance rules.`
          : 'Open a lead record to log your first compliance-checked call.',
      completed: callsCount > 0,
      actionLabel: 'Go to leads',
      onAction: onNavigateToLeads
    }
  ];

  const completedCount = checklist.filter((item) => item.completed).length;

  return (
    <div className="flex-1 flex flex-col lg:flex-row h-full bg-[#F8FAF9] dark:bg-[#111514] overflow-y-auto">
      {/* Main Content Area */}
      <div className="flex-1 min-w-0 p-4 sm:p-6 space-y-6 max-w-6xl">
        {/* Welcome Header */}
        <header className="space-y-1.5">
          <div className="inline-flex items-center space-x-1.5 text-xs font-semibold text-[#00695C] dark:text-[#80D5C4] uppercase tracking-wider bg-[#CCE8E1]/60 dark:bg-[#004F46]/40 px-2.5 py-1 rounded-md border border-[#00695C]/20">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Workspace Setup</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A] dark:text-[#F1F5F9] tracking-tight font-heading">
            Getting Started with DialPulse CRM
          </h1>
          <p className="text-sm text-[#475569] dark:text-[#94A3B8]">
            Verify your live workspace configuration, open operational workflows, and review external integration availability.
          </p>
        </header>

        {/* Live Workspace Readiness Checklist */}
        <section
          aria-labelledby="setup-checklist-heading"
          className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#181E1D] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="setup-checklist-heading"
                className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]"
              >
                Workspace readiness checklist
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-0.5">
                Calculated from your live workspace records ({completedCount} of {checklist.length} ready)
              </p>
            </div>
            <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#A3F2E4]">
              {completedCount}/{checklist.length} ready
            </span>
          </div>

          <ul className="divide-y divide-[#E2E8F0] dark:divide-[#334155]">
            {checklist.map((item) => (
              <li
                key={item.id}
                className="py-3 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start space-x-3 min-w-0">
                  {item.completed ? (
                    <CheckCircle2
                      className="w-5 h-5 text-[#047857] dark:text-[#34D399] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className="w-5 h-5 text-[#64748B] dark:text-[#94A3B8] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                      {item.title}
                      <span className="sr-only">
                        {item.completed ? ' — completed' : ' — pending'}
                      </span>
                    </p>
                    <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-0.5">
                      {item.description}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={item.onAction}
                  className="min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#202726] hover:bg-[#F1F5F4] dark:hover:bg-[#293230] text-[#0F172A] dark:text-[#F1F5F9] transition-colors inline-flex items-center justify-center space-x-1.5 shrink-0"
                >
                  <span>{item.actionLabel}</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Quick Action Modules */}
        <section aria-labelledby="quick-modules-heading" className="space-y-3">
          <h2
            id="quick-modules-heading"
            className="text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]"
          >
            Core Workspace Modules
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {canImportLeads && onOpenBulkImport && (
              <div className="p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#181E1D] flex flex-col justify-between gap-4">
                <div>
                  <div className="w-10 h-10 rounded-xl bg-[#CCE8E1]/60 dark:bg-[#004F46]/60 text-[#00695C] dark:text-[#80D5C4] flex items-center justify-center mb-3">
                    <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">CSV Lead Import</h3>
                  <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-1">
                    Upload a CSV roster with validation and column mapping.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenBulkImport}
                  className="w-full min-h-[40px] py-2 px-3 text-xs font-semibold rounded-xl bg-[#00695C] text-white hover:bg-[#005248] transition-colors flex items-center justify-center space-x-1.5"
                >
                  <span>Import CSV</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#181E1D] flex flex-col justify-between gap-4">
              <div>
                <div className="w-10 h-10 rounded-xl bg-[#E0F2FE] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8] flex items-center justify-center mb-3">
                  <BarChart2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Executive Dashboard</h3>
                <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-1">
                  Inspect live pipeline totals, stage conversions, and call volumes.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateToDashboard}
                className="w-full min-h-[40px] py-2 px-3 text-xs font-semibold rounded-xl bg-[#1E293B] dark:bg-[#F1F5F9] text-white dark:text-[#0F172A] hover:bg-[#0F172A] dark:hover:bg-white transition-colors flex items-center justify-center space-x-1.5"
              >
                <span>Open Dashboard</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {canViewLoanProducts && onNavigateToLoanProducts && (
              <div className="p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#181E1D] flex flex-col justify-between gap-4">
                <div>
                  <div className="w-10 h-10 rounded-xl bg-[#CCE8E1]/60 dark:bg-[#004F46]/60 text-[#00695C] dark:text-[#80D5C4] flex items-center justify-center mb-3">
                    <Landmark className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Loan Products</h3>
                  <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-1">
                    Review tenant-configured automotive finance products and guardrails.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onNavigateToLoanProducts}
                  className="w-full min-h-[40px] py-2 px-3 text-xs font-semibold rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#202726] hover:bg-[#F1F5F4] dark:hover:bg-[#293230] text-[#0F172A] dark:text-[#F1F5F9] transition-colors flex items-center justify-center space-x-1.5"
                >
                  <span>Open Loan Products</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#181E1D] flex flex-col justify-between gap-4">
              <div>
                <div className="w-10 h-10 rounded-xl bg-[#FEF3C7] dark:bg-[#451A03] text-[#B45309] dark:text-[#FCD34D] flex items-center justify-center mb-3">
                  <Users2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Team Leaderboard</h3>
                <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-1">
                  Compare rep call activity, talk duration, and won deals from live CRM records.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateToLeaderboard}
                className="w-full min-h-[40px] py-2 px-3 text-xs font-semibold rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#202726] hover:bg-[#F1F5F4] dark:hover:bg-[#293230] text-[#0F172A] dark:text-[#F1F5F9] transition-colors flex items-center justify-center space-x-1.5"
              >
                <span>Open Leaderboard</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* External Integrations — Truthful Status */}
        <section aria-labelledby="integrations-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="integrations-heading"
              className="text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]"
            >
              External Lead Connectors
            </h2>
            {canManageSettings && onNavigateToSettings && (
              <button
                type="button"
                onClick={onNavigateToSettings}
                className="text-xs font-semibold text-[#00695C] dark:text-[#80D5C4] hover:underline inline-flex items-center space-x-1"
              >
                <span>Workspace settings</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#181E1D] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F1F5F4] dark:bg-[#202726] text-[#0F172A] dark:text-[#F1F5F9] flex items-center justify-center border border-[#CBD5E1] dark:border-[#334155] font-bold text-sm">
                    M
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Meta Lead Ads</h3>
                    <p className="text-xs text-[#475569] dark:text-[#94A3B8]">Webhook ingestion from ad forms</p>
                  </div>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F1F5F4] dark:bg-[#202726] text-[#475569] dark:text-[#94A3B8] border border-[#CBD5E1] dark:border-[#334155]">
                  Not configured
                </span>
              </div>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                External Meta OAuth and webhook connectors are not provisioned in this workspace. Use CSV Lead Import to load campaign leads.
              </p>
            </div>

            <div className="p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#181E1D] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F1F5F4] dark:bg-[#202726] text-[#0F172A] dark:text-[#F1F5F9] flex items-center justify-center border border-[#CBD5E1] dark:border-[#334155]">
                    <Table className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Google Sheets Sync</h3>
                    <p className="text-xs text-[#475569] dark:text-[#94A3B8]">Scheduled spreadsheet import</p>
                  </div>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F1F5F4] dark:bg-[#202726] text-[#475569] dark:text-[#94A3B8] border border-[#CBD5E1] dark:border-[#334155]">
                  Not configured
                </span>
              </div>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                Two-way spreadsheet sync requires an external Google Workspace integration. Export your sheet as CSV and import it directly into Leads.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Side Panel: Mobile Companion Status & Real Support */}
      <aside className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-[#CBD5E1] dark:border-[#334155] p-4 sm:p-5 bg-white dark:bg-[#181E1D] shrink-0 space-y-5">
        <div className="space-y-3">
          <div className="flex items-center space-x-2">
            <Smartphone className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] dark:text-[#F1F5F9]">
              Mobile &amp; Field Access
            </h2>
          </div>
          <div className="p-3.5 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#202726] space-y-2">
            <div className="flex items-center space-x-2 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              <Info className="w-4 h-4 text-[#0369A1] dark:text-[#38BDF8] shrink-0" aria-hidden="true" />
              <span>Responsive web workspace</span>
            </div>
            <p className="text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
              Native Android APK and iOS dialer packages are not distributed from this workspace. Sales representatives can access leads, pipeline stages, and call logging from any mobile browser.
            </p>
          </div>
        </div>

        {onNavigateToCompliance && (
          <div className="p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#202726] space-y-2.5">
            <div className="flex items-center space-x-2">
              <Sliders className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
              <h3 className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                Compliance &amp; Quiet Hours
              </h3>
            </div>
            <p className="text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
              Review tenant calling frequency limits, DND blocks, and opt-out rules before launching outreach.
            </p>
            <button
              type="button"
              onClick={onNavigateToCompliance}
              className="w-full min-h-[40px] py-2 px-3 text-xs font-semibold rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#181E1D] hover:bg-[#F1F5F4] dark:hover:bg-[#293230] text-[#0F172A] dark:text-[#F1F5F9] transition-colors"
            >
              Open Trust &amp; Compliance
            </button>
          </div>
        )}

        <div className="p-4 rounded-2xl bg-[#CCE8E1]/40 dark:bg-[#004F46]/30 border border-[#00695C]/25 space-y-3">
          <div className="w-9 h-9 rounded-xl bg-[#00695C] text-white flex items-center justify-center">
            <Headphones className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Need workspace assistance?
            </h3>
            <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-1 leading-relaxed">
              Create and track real support tickets with your tenant operations team in the Support Desk.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateToSupport || onNavigateToLeads}
            className="w-full min-h-[42px] py-2 px-3 text-xs font-semibold rounded-xl bg-[#00695C] text-white hover:bg-[#005248] transition-colors"
          >
            {onNavigateToSupport ? 'Open Support Desk' : 'Go to Leads'}
          </button>
        </div>
      </aside>
    </div>
  );
};
