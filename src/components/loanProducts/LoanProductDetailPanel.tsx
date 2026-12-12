import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FileCheck2,
  GitBranch,
  History,
  Info,
  Plus,
  Power,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/Badge';
import { api } from '../../services/api';
import type {
  LoanCustomerCategory,
  LoanDocumentCategory,
  LoanEligibilityOperator,
  LoanEligibilityRuleType,
  LoanProductDetail,
  LoanProductPolicyRevision,
  LoanWorkflowOwnerRole,
  LoanWorkflowStageType,
} from '../../types';
import {
  CUSTOMER_CATEGORY_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  ELIGIBILITY_OPERATOR_LABELS,
  ELIGIBILITY_RULE_TYPE_LABELS,
  formatMinorCurrency,
  formatTenureRange,
  formatTimestamp,
  INTEREST_RATE_TYPE_LABELS,
  PRODUCT_CATEGORY_LABELS,
  WORKFLOW_OWNER_ROLE_LABELS,
  WORKFLOW_STAGE_TYPE_LABELS,
} from './loanProductFormatters';

type DetailTab = 'overview' | 'eligibility' | 'documents' | 'workflow' | 'revisions';

interface LoanProductDetailPanelProps {
  detail: LoanProductDetail;
  onClose: () => void;
  onEditMetadata: () => void;
  onDetailUpdated: (updated: LoanProductDetail) => void;
}

interface EditableEligibilityRule {
  ruleKey: string;
  label: string;
  ruleType: LoanEligibilityRuleType;
  operator: LoanEligibilityOperator;
  ruleValueText: string;
  unit: string;
  isMandatory: boolean;
  enabled: boolean;
  notes: string;
}

interface EditableDocumentItem {
  documentCode: string;
  documentName: string;
  category: LoanDocumentCategory;
  mandatory: boolean;
  applicableCustomerCategories: LoanCustomerCategory[];
  stageKey: string;
  description: string;
  enabled: boolean;
}

interface EditableWorkflowStage {
  stageKey: string;
  stageName: string;
  stageType: LoanWorkflowStageType;
  ownerRole: LoanWorkflowOwnerRole;
  slaHoursText: string;
  requiresApproval: boolean;
  enabled: boolean;
  description: string;
}

const RULE_TYPES = Object.keys(ELIGIBILITY_RULE_TYPE_LABELS) as LoanEligibilityRuleType[];
const OPERATORS = Object.keys(ELIGIBILITY_OPERATOR_LABELS) as LoanEligibilityOperator[];
const DOC_CATEGORIES = Object.keys(DOCUMENT_CATEGORY_LABELS) as LoanDocumentCategory[];
const STAGE_TYPES = Object.keys(WORKFLOW_STAGE_TYPE_LABELS) as LoanWorkflowStageType[];
const OWNER_ROLES = Object.keys(WORKFLOW_OWNER_ROLE_LABELS) as LoanWorkflowOwnerRole[];
const CUSTOMER_CATS = Object.keys(CUSTOMER_CATEGORY_LABELS) as LoanCustomerCategory[];

function serializeRuleValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (Array.isArray(val)) {
    return val.map((item) => String(item)).join(', ');
  }
  if (typeof val === 'object' && 'min' in val && 'max' in val) {
    const range = val as { min: unknown; max: unknown };
    return `${range.min}, ${range.max}`;
  }
  return JSON.stringify(val);
}

function parseRuleValueForOperator(rawText: string, operator: LoanEligibilityOperator): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  if (operator === 'boolean') {
    if (trimmed.toLowerCase() === 'true') return true;
    if (trimmed.toLowerCase() === 'false') return false;
    throw new Error('Boolean rule value must be "true", "false", or empty.');
  }
  if (operator === 'gt' || operator === 'gte' || operator === 'lt' || operator === 'lte') {
    const n = Number(trimmed);
    if (!Number.isFinite(n)) {
      throw new Error(`Numeric value required for operator "${operator}".`);
    }
    return n;
  }
  if (operator === 'between') {
    const parts = trimmed.split(/[-,]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length !== 2) {
      throw new Error('Between operator requires "min,max" (e.g. "21,65").');
    }
    const min = Number(parts[0]);
    const max = Number(parts[1]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
      throw new Error('Between range must contain two valid numbers with min <= max.');
    }
    return { min, max };
  }
  if (operator === 'in') {
    const list = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length === 0) return null;
    return list;
  }
  return trimmed;
}

export const LoanProductDetailPanel: React.FC<LoanProductDetailPanelProps> = ({
  detail,
  onClose,
  onEditMetadata,
  onDetailUpdated,
}) => {
  const { product, permissions } = detail;
  const canManage = permissions.canManage;

  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [revisions, setRevisions] = useState<LoanProductPolicyRevision[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Confirmation modal for activate/deactivate
  const [confirmStatusTarget, setConfirmStatusTarget] = useState<'active' | 'inactive' | null>(null);
  const [statusReason, setStatusReason] = useState('');

  // Editable states synced from detail
  const [rulesDraft, setRulesDraft] = useState<EditableEligibilityRule[]>([]);
  const [rulesNote, setRulesNote] = useState('');

  const [docsDraft, setDocsDraft] = useState<EditableDocumentItem[]>([]);
  const [docsNote, setDocsNote] = useState('');

  const [stagesDraft, setStagesDraft] = useState<EditableWorkflowStage[]>([]);
  const [stagesNote, setStagesNote] = useState('');

  useEffect(() => {
    setActionError(null);
    setActionSuccess(null);
    setConfirmStatusTarget(null);
  }, [product.id]);

  useEffect(() => {
    setActionError(null);
    setRulesDraft(
      detail.eligibilityRules.map((r) => ({
        ruleKey: r.ruleKey,
        label: r.label,
        ruleType: r.ruleType,
        operator: r.operator,
        ruleValueText: serializeRuleValue(r.ruleValue),
        unit: r.unit || '',
        isMandatory: r.isMandatory,
        enabled: r.enabled,
        notes: r.notes || '',
      }))
    );
    setDocsDraft(
      detail.documentRequirements.map((d) => ({
        documentCode: d.documentCode,
        documentName: d.documentName,
        category: d.category,
        mandatory: d.mandatory,
        applicableCustomerCategories: d.applicableCustomerCategories || [],
        stageKey: d.stageKey || '',
        description: d.description || '',
        enabled: d.enabled,
      }))
    );
    setStagesDraft(
      detail.workflowStages.map((s) => ({
        stageKey: s.stageKey,
        stageName: s.stageName,
        stageType: s.stageType,
        ownerRole: s.ownerRole,
        slaHoursText: s.slaHours != null ? String(s.slaHours) : '',
        requiresApproval: s.requiresApproval,
        enabled: s.enabled,
        description: s.description || '',
      }))
    );
  }, [detail]);

  useEffect(() => {
    if (activeTab !== 'revisions') return;
    let cancelled = false;
    setLoadingRevisions(true);
    api
      .getLoanProductRevisions(product.id)
      .then((res) => {
        if (!cancelled) setRevisions(res.revisions || []);
      })
      .catch((err) => {
        if (!cancelled) setActionError(err?.message || 'Failed to load policy revisions');
      })
      .finally(() => {
        if (!cancelled) setLoadingRevisions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, product.id, product.currentRevisionNumber]);

  const handleConfirmStatusChange = async () => {
    if (!confirmStatusTarget) return;
    setActionError(null);
    setActionSuccess(null);
    setSaving(true);
    try {
      const updated =
        confirmStatusTarget === 'active'
          ? await api.activateLoanProduct(product.id, product.version, statusReason)
          : await api.deactivateLoanProduct(product.id, product.version, statusReason);
      onDetailUpdated(updated);
      setActionSuccess(
        confirmStatusTarget === 'active'
          ? `${updated.product.name} is now active.`
          : `${updated.product.name} has been deactivated.`
      );
      setConfirmStatusTarget(null);
      setStatusReason('');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update product status.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEligibility = async () => {
    setActionError(null);
    setActionSuccess(null);
    setSaving(true);
    try {
      const payloadRules = rulesDraft.map((r, idx) => ({
        ruleKey: r.ruleKey.trim().toLowerCase(),
        label: r.label.trim(),
        ruleType: r.ruleType,
        operator: r.operator,
        ruleValue: parseRuleValueForOperator(r.ruleValueText, r.operator),
        unit: r.unit.trim() || null,
        isMandatory: r.isMandatory,
        enabled: r.enabled,
        sortOrder: idx,
        notes: r.notes.trim() || null,
      }));

      const updated = await api.updateLoanProductEligibility(product.id, {
        version: product.version,
        expectedRevisionNumber: product.currentRevisionNumber,
        changeSummary: rulesNote.trim() || 'Updated eligibility policy rules',
        eligibilityRules: payloadRules,
      });
      onDetailUpdated(updated);
      setRulesNote('');
      setActionSuccess(`Saved policy revision v${updated.product.currentRevisionNumber}.`);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save eligibility rules.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDocuments = async () => {
    setActionError(null);
    setActionSuccess(null);
    setSaving(true);
    try {
      const payloadDocs = docsDraft.map((d, idx) => ({
        documentCode: d.documentCode.trim().toUpperCase(),
        documentName: d.documentName.trim(),
        category: d.category,
        mandatory: d.mandatory,
        applicableCustomerCategories: d.applicableCustomerCategories,
        stageKey: d.stageKey.trim().toLowerCase() || null,
        description: d.description.trim() || null,
        enabled: d.enabled,
        sortOrder: idx,
      }));

      const updated = await api.updateLoanProductDocuments(product.id, {
        version: product.version,
        expectedRevisionNumber: product.currentRevisionNumber,
        changeSummary: docsNote.trim() || 'Updated required document checklist',
        documentRequirements: payloadDocs,
      });
      onDetailUpdated(updated);
      setDocsNote('');
      setActionSuccess(`Saved policy revision v${updated.product.currentRevisionNumber}.`);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save document checklist.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWorkflow = async () => {
    setActionError(null);
    setActionSuccess(null);
    setSaving(true);
    try {
      const payloadStages = stagesDraft.map((s, idx) => {
        let slaHours: number | null = null;
        if (s.slaHoursText.trim()) {
          if (!/^\d+$/.test(s.slaHoursText.trim())) {
            throw new Error(`Stage "${s.stageName || s.stageKey}" SLA must be a whole number of hours.`);
          }
          slaHours = Number(s.slaHoursText.trim());
        }
        return {
          stageKey: s.stageKey.trim().toLowerCase(),
          stageName: s.stageName.trim(),
          stageOrder: idx,
          stageType: s.stageType,
          ownerRole: s.ownerRole,
          slaHours,
          requiresApproval: s.requiresApproval,
          enabled: s.enabled,
          description: s.description.trim() || null,
        };
      });

      const updated = await api.updateLoanProductWorkflow(product.id, {
        version: product.version,
        expectedRevisionNumber: product.currentRevisionNumber,
        changeSummary: stagesNote.trim() || 'Updated product workflow stages',
        workflowStages: payloadStages,
      });
      onDetailUpdated(updated);
      setStagesNote('');
      setActionSuccess(`Saved policy revision v${updated.product.currentRevisionNumber}.`);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save workflow stages.');
    } finally {
      setSaving(false);
    }
  };

  const moveStage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= stagesDraft.length) return;
    setStagesDraft((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const tabs: { id: DetailTab; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = [
    { id: 'overview', label: 'Overview', icon: Info },
    { id: 'eligibility', label: 'Eligibility Policy', icon: ShieldCheck, count: detail.eligibilityRules.length },
    { id: 'documents', label: 'Document Checklist', icon: FileCheck2, count: detail.documentRequirements.length },
    { id: 'workflow', label: 'Workflow', icon: GitBranch, count: detail.workflowStages.length },
    { id: 'revisions', label: 'Version History', icon: History, count: detail.revisionCount },
  ];

  const compactInput =
    'w-full h-9 px-2.5 rounded-lg bg-[#FFFFFF] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4]';

  return (
    <div className="bg-[#FFFFFF] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-2xl overflow-hidden flex flex-col">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#334155] flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#00695C] dark:text-[#80D5C4]">
              {product.code}
            </span>
            <StatusBadge
              status={product.status === 'active' ? 'Active' : 'Inactive'}
              tone={product.status === 'active' ? 'success' : 'neutral'}
            />
            <span className="text-xs text-[#64748B] dark:text-[#94A3B8] tabular-nums">
              Policy Rev v{product.currentRevisionNumber}
            </span>
          </div>
          <h2 className="text-lg font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9] mt-1 truncate">
            {product.name}
          </h2>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            {PRODUCT_CATEGORY_LABELS[product.category]} · Updated {formatTimestamp(product.updatedAt)}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canManage && (
            <>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Edit3 className="w-3.5 h-3.5" />}
                onClick={onEditMetadata}
              >
                Edit
              </Button>
              <Button
                variant={product.status === 'active' ? 'secondary' : 'primary'}
                size="sm"
                leftIcon={<Power className="w-3.5 h-3.5" />}
                onClick={() => {
                  setStatusReason('');
                  setConfirmStatusTarget(product.status === 'active' ? 'inactive' : 'active');
                }}
              >
                {product.status === 'active' ? 'Deactivate' : 'Activate'}
              </Button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Material 3 Tab Strip */}
      <div
        role="tablist"
        aria-label="Loan product sections"
        tabIndex={0}
        className="flex items-center gap-1 px-4 border-b border-[#E2E8F0] dark:border-[#334155] overflow-x-auto bg-[#F8FAF9] dark:bg-[#111514] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00695C]"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => {
                setActiveTab(tab.id);
                setActionError(null);
                setActionSuccess(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#00695C] text-[#00695C] dark:border-[#80D5C4] dark:text-[#80D5C4]'
                  : 'border-transparent text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className="text-[11px] opacity-75 tabular-nums">({tab.count})</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Feedback Banners */}
      {actionError && (
        <div
          role="alert"
          className="mx-5 mt-4 flex items-start gap-2 p-3 rounded-xl bg-[#FFDAD6] dark:bg-[#93000A]/40 border border-[#FFB4AB] dark:border-[#93000A] text-[#410002] dark:text-[#FFDAD6] text-xs font-medium"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {actionSuccess && (
        <div
          role="status"
          className="mx-5 mt-4 flex items-center gap-2 p-3 rounded-xl bg-[#D1FAE5]/70 dark:bg-[#064E3B]/40 border border-[#A7F3D0] dark:border-[#065F46] text-[#065F46] dark:text-[#6EE7B7] text-xs font-medium"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="flex-1">{actionSuccess}</span>
          <button type="button" onClick={() => setActionSuccess(null)} aria-label="Dismiss notice">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Tab Body */}
      <div className="p-5 space-y-5">
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {/* Key Parameters Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pb-5 border-b border-[#E2E8F0] dark:border-[#334155]">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                  Loan Amount Range
                </p>
                <p className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-1 tabular-nums">
                  {formatMinorCurrency(product.minAmountMinor, product.currency)} –{' '}
                  {formatMinorCurrency(product.maxAmountMinor, product.currency)}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  Currency: {product.currency}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                  Tenure Range
                </p>
                <p className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-1 tabular-nums">
                  {formatTenureRange(product.minTenureMonths, product.maxTenureMonths)}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  Configurable repayment bounds
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                  Interest Rate Type
                </p>
                <p className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-1">
                  {INTEREST_RATE_TYPE_LABELS[product.interestRateType]}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  No lender rates pre-populated
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                  Policy Governance
                </p>
                <p className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-1 tabular-nums">
                  Revision v{product.currentRevisionNumber} · Row v{product.version}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                  Created {formatTimestamp(product.createdAt)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                  Product Description &amp; Operational Notes
                </h3>
                <p className="text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                  {product.description || 'No description configured yet.'}
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                  Applicable Customer Categories
                </h3>
                {product.applicableCustomerCategories.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    None restricted — configure applicable segments in product settings.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {product.applicableCustomerCategories.map((cat) => (
                      <span
                        key={cat}
                        className="px-2 py-1 rounded-md text-xs font-medium bg-[#F1F5F4] dark:bg-[#1E293B] text-[#334155] dark:text-[#CBD5E1] border border-[#E2E8F0] dark:border-[#334155]"
                      >
                        {CUSTOMER_CATEGORY_LABELS[cat] || cat}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Eligibility Rules Tab */}
        {activeTab === 'eligibility' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  Configurable Eligibility Conditions
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Unapproved underwriting rules default to disabled until configured and enabled by an authorized administrator.
                </p>
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant="tonal"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() =>
                    setRulesDraft((prev) => [
                      ...prev,
                      {
                        ruleKey: `rule_${prev.length + 1}`,
                        label: '',
                        ruleType: 'custom',
                        operator: 'manual_review',
                        ruleValueText: '',
                        unit: '',
                        isMandatory: true,
                        enabled: false,
                        notes: '',
                      },
                    ])
                  }
                >
                  Add Condition
                </Button>
              )}
            </div>

            {rulesDraft.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-[#CBD5E1] dark:border-[#334155] rounded-xl">
                <ShieldCheck className="w-7 h-7 mx-auto text-[#94A3B8] mb-2" />
                <p className="text-sm font-medium text-[#334155] dark:text-[#CBD5E1]">
                  No eligibility rules configured
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  Add tenant-approved eligibility conditions when lender criteria are finalized.
                </p>
              </div>
            ) : canManage ? (
              <div className="space-y-3">
                {rulesDraft.map((rule, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#111514] space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Rule Key *
                        </label>
                        <input
                          type="text"
                          value={rule.ruleKey}
                          onChange={(e) =>
                            setRulesDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, ruleKey: e.target.value } : item))
                            )
                          }
                          placeholder="min_applicant_age"
                          className={`${compactInput} font-mono`}
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Display Label *
                        </label>
                        <input
                          type="text"
                          value={rule.label}
                          onChange={(e) =>
                            setRulesDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                            )
                          }
                          placeholder="Applicant Age Requirement"
                          className={compactInput}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Rule Type
                        </label>
                        <select
                          value={rule.ruleType}
                          onChange={(e) =>
                            setRulesDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, ruleType: e.target.value as LoanEligibilityRuleType } : item
                              )
                            )
                          }
                          className={compactInput}
                        >
                          {RULE_TYPES.map((rt) => (
                            <option key={rt} value={rt}>
                              {ELIGIBILITY_RULE_TYPE_LABELS[rt]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Operator
                        </label>
                        <select
                          value={rule.operator}
                          onChange={(e) =>
                            setRulesDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, operator: e.target.value as LoanEligibilityOperator } : item
                              )
                            )
                          }
                          className={compactInput}
                        >
                          {OPERATORS.map((op) => (
                            <option key={op} value={op}>
                              {ELIGIBILITY_OPERATOR_LABELS[op]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Configured Value (optional)
                        </label>
                        <input
                          type="text"
                          value={rule.ruleValueText}
                          onChange={(e) =>
                            setRulesDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, ruleValueText: e.target.value } : item))
                            )
                          }
                          placeholder={
                            rule.operator === 'between'
                              ? 'e.g. 21,65'
                              : rule.operator === 'in'
                              ? 'e.g. salaried,business'
                              : 'Leave blank if unapproved'
                          }
                          className={compactInput}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Unit
                        </label>
                        <input
                          type="text"
                          value={rule.unit}
                          onChange={(e) =>
                            setRulesDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, unit: e.target.value } : item))
                            )
                          }
                          placeholder="years / INR / %"
                          className={compactInput}
                        />
                      </div>
                      <div className="sm:col-span-4 flex items-center gap-4 pt-4">
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={(e) =>
                              setRulesDraft((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item))
                              )
                            }
                            className="rounded border-[#CBD5E1] text-[#00695C] focus:ring-[#00695C]"
                          />
                          Enabled
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rule.isMandatory}
                            onChange={(e) =>
                              setRulesDraft((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, isMandatory: e.target.checked } : item))
                              )
                            }
                            className="rounded border-[#CBD5E1] text-[#00695C] focus:ring-[#00695C]"
                          />
                          Mandatory
                        </label>
                      </div>
                      <div className="sm:col-span-2 flex justify-end pt-4">
                        <button
                          type="button"
                          onClick={() => setRulesDraft((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove eligibility rule"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#BA1A1A] hover:underline"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Eligibility rules table"
                className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
              >
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#334155] text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2 pr-4 font-semibold">Condition</th>
                      <th className="py-2 pr-4 font-semibold">Type</th>
                      <th className="py-2 pr-4 font-semibold">Operator / Value</th>
                      <th className="py-2 font-semibold">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#334155]">
                    {detail.eligibilityRules.map((rule) => (
                      <tr key={rule.id}>
                        <td className="py-2.5 pr-4 font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          {rule.label}
                          <div className="text-[11px] font-mono text-[#64748B]">{rule.ruleKey}</div>
                        </td>
                        <td className="py-2.5 pr-4 text-[#475569] dark:text-[#94A3B8]">
                          {ELIGIBILITY_RULE_TYPE_LABELS[rule.ruleType]}
                        </td>
                        <td className="py-2.5 pr-4 text-[#334155] dark:text-[#CBD5E1] tabular-nums">
                          {ELIGIBILITY_OPERATOR_LABELS[rule.operator]}
                          {rule.ruleValue !== null && rule.ruleValue !== undefined
                            ? `: ${serializeRuleValue(rule.ruleValue)}${rule.unit ? ` ${rule.unit}` : ''}`
                            : ' (unconfigured)'}
                        </td>
                        <td className="py-2.5">
                          <StatusBadge
                            status={rule.enabled ? (rule.isMandatory ? 'Active · Mandatory' : 'Active · Advisory') : 'Disabled'}
                            tone={rule.enabled ? 'success' : 'neutral'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {canManage && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E2E8F0] dark:border-[#334155]">
                <input
                  type="text"
                  value={rulesNote}
                  onChange={(e) => setRulesNote(e.target.value)}
                  placeholder="Revision note (e.g. Added bureau review placeholder)..."
                  maxLength={300}
                  className="flex-1 min-w-[220px] h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9]"
                />
                <Button size="sm" variant="primary" isLoading={saving} onClick={handleSaveEligibility}>
                  Publish Eligibility Revision
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Document Checklist Tab */}
        {activeTab === 'documents' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  Required Document Checklist Definitions
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Defines checklist types required for this loan product only. Customer KYC files are never stored here.
                </p>
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant="tonal"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() =>
                    setDocsDraft((prev) => [
                      ...prev,
                      {
                        documentCode: `DOC_${prev.length + 1}`,
                        documentName: '',
                        category: 'identity',
                        mandatory: true,
                        applicableCustomerCategories: [],
                        stageKey: '',
                        description: '',
                        enabled: true,
                      },
                    ])
                  }
                >
                  Add Document Type
                </Button>
              )}
            </div>

            {docsDraft.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-[#CBD5E1] dark:border-[#334155] rounded-xl">
                <ClipboardList className="w-7 h-7 mx-auto text-[#94A3B8] mb-2" />
                <p className="text-sm font-medium text-[#334155] dark:text-[#CBD5E1]">
                  No document checklist items defined
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  Configure document type requirements such as Identity Proof, Bank Statements, or Vehicle RC Copy.
                </p>
              </div>
            ) : canManage ? (
              <div className="space-y-3">
                {docsDraft.map((doc, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#111514] space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Document Code *
                        </label>
                        <input
                          type="text"
                          value={doc.documentCode}
                          onChange={(e) =>
                            setDocsDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, documentCode: e.target.value.toUpperCase() } : item
                              )
                            )
                          }
                          placeholder="BANK_STMT_6M"
                          className={`${compactInput} font-mono uppercase`}
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Document Name *
                        </label>
                        <input
                          type="text"
                          value={doc.documentName}
                          onChange={(e) =>
                            setDocsDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, documentName: e.target.value } : item))
                            )
                          }
                          placeholder="6-Month Bank Statement"
                          className={compactInput}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Category
                        </label>
                        <select
                          value={doc.category}
                          onChange={(e) =>
                            setDocsDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, category: e.target.value as LoanDocumentCategory } : item
                              )
                            )
                          }
                          className={compactInput}
                        >
                          {DOC_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {DOCUMENT_CATEGORY_LABELS[c]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2 flex justify-end pb-1">
                        <button
                          type="button"
                          onClick={() => setDocsDraft((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove document item"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#BA1A1A] hover:underline"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={doc.mandatory}
                            onChange={(e) =>
                              setDocsDraft((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, mandatory: e.target.checked } : item))
                              )
                            }
                            className="rounded border-[#CBD5E1] text-[#00695C] focus:ring-[#00695C]"
                          />
                          Mandatory
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={doc.enabled}
                            onChange={(e) =>
                              setDocsDraft((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item))
                              )
                            }
                            className="rounded border-[#CBD5E1] text-[#00695C] focus:ring-[#00695C]"
                          />
                          Enabled
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-1">
                        {CUSTOMER_CATS.map((cc) => {
                          const active = doc.applicableCustomerCategories.includes(cc);
                          return (
                            <button
                              key={cc}
                              type="button"
                              onClick={() =>
                                setDocsDraft((prev) =>
                                  prev.map((item, i) => {
                                    if (i !== idx) return item;
                                    const next = active
                                      ? item.applicableCustomerCategories.filter((x) => x !== cc)
                                      : [...item.applicableCustomerCategories, cc];
                                    return { ...item, applicableCustomerCategories: next };
                                  })
                                )
                              }
                              className={`px-2 py-0.5 rounded text-[11px] border ${
                                active
                                  ? 'bg-[#CCE8E1] text-[#00201B] border-[#00695C]/40 dark:bg-[#004F46] dark:text-[#A3F2E4]'
                                  : 'bg-transparent text-[#64748B] border-[#CBD5E1] dark:border-[#334155]'
                              }`}
                            >
                              {CUSTOMER_CATEGORY_LABELS[cc]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Required document checklist table"
                className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
              >
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#334155] text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2 pr-4 font-semibold">Document</th>
                      <th className="py-2 pr-4 font-semibold">Category</th>
                      <th className="py-2 pr-4 font-semibold">Requirement</th>
                      <th className="py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#334155]">
                    {detail.documentRequirements.map((doc) => (
                      <tr key={doc.id}>
                        <td className="py-2.5 pr-4 font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          {doc.documentName}
                          <div className="text-[11px] font-mono text-[#64748B]">{doc.documentCode}</div>
                        </td>
                        <td className="py-2.5 pr-4 text-[#475569] dark:text-[#94A3B8]">
                          {DOCUMENT_CATEGORY_LABELS[doc.category]}
                        </td>
                        <td className="py-2.5 pr-4 text-[#334155] dark:text-[#CBD5E1]">
                          {doc.mandatory ? 'Mandatory' : 'Conditional / Optional'}
                        </td>
                        <td className="py-2.5">
                          <StatusBadge
                            status={doc.enabled ? 'Enabled' : 'Disabled'}
                            tone={doc.enabled ? 'success' : 'neutral'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {canManage && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E2E8F0] dark:border-[#334155]">
                <input
                  type="text"
                  value={docsNote}
                  onChange={(e) => setDocsNote(e.target.value)}
                  placeholder="Revision note (e.g. Added vehicle RC verification item)..."
                  maxLength={300}
                  className="flex-1 min-w-[220px] h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9]"
                />
                <Button size="sm" variant="primary" isLoading={saving} onClick={handleSaveDocuments}>
                  Publish Document Checklist
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Workflow Configuration Tab */}
        {activeTab === 'workflow' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  Product Processing Workflow Stages
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Define ordered operational stages, owning CRM role, optional SLA hours, and approval gates.
                </p>
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant="tonal"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() =>
                    setStagesDraft((prev) => [
                      ...prev,
                      {
                        stageKey: `stage_${prev.length + 1}`,
                        stageName: '',
                        stageType: 'intake',
                        ownerRole: 'telecaller',
                        slaHoursText: '',
                        requiresApproval: false,
                        enabled: true,
                        description: '',
                      },
                    ])
                  }
                >
                  Add Workflow Stage
                </Button>
              )}
            </div>

            {stagesDraft.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-[#CBD5E1] dark:border-[#334155] rounded-xl">
                <GitBranch className="w-7 h-7 mx-auto text-[#94A3B8] mb-2" />
                <p className="text-sm font-medium text-[#334155] dark:text-[#CBD5E1]">
                  No workflow stages configured
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  Configure ordered automotive finance stages (e.g., Intake, Profiling, Document Collection, Login, Sanction).
                </p>
              </div>
            ) : canManage ? (
              <div className="space-y-3">
                {stagesDraft.map((stage, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#111514] space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-1 flex items-center gap-1 pb-1">
                        <span className="text-xs font-bold text-[#00695C] dark:text-[#80D5C4] tabular-nums w-5">
                          #{idx + 1}
                        </span>
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveStage(idx, -1)}
                            aria-label="Move stage up"
                            className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded text-[#64748B] hover:text-[#0F172A] disabled:opacity-30"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === stagesDraft.length - 1}
                            onClick={() => moveStage(idx, 1)}
                            aria-label="Move stage down"
                            className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded text-[#64748B] hover:text-[#0F172A] disabled:opacity-30"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Stage Key *
                        </label>
                        <input
                          type="text"
                          value={stage.stageKey}
                          onChange={(e) =>
                            setStagesDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, stageKey: e.target.value } : item))
                            )
                          }
                          placeholder="doc_collection"
                          className={`${compactInput} font-mono`}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Stage Name *
                        </label>
                        <input
                          type="text"
                          value={stage.stageName}
                          onChange={(e) =>
                            setStagesDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, stageName: e.target.value } : item))
                            )
                          }
                          placeholder="Document Collection"
                          className={compactInput}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Stage Type
                        </label>
                        <select
                          value={stage.stageType}
                          onChange={(e) =>
                            setStagesDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, stageType: e.target.value as LoanWorkflowStageType } : item
                              )
                            )
                          }
                          className={compactInput}
                        >
                          {STAGE_TYPES.map((st) => (
                            <option key={st} value={st}>
                              {WORKFLOW_STAGE_TYPE_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          Owner Role
                        </label>
                        <select
                          value={stage.ownerRole}
                          onChange={(e) =>
                            setStagesDraft((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, ownerRole: e.target.value as LoanWorkflowOwnerRole } : item
                              )
                            )
                          }
                          className={compactInput}
                        >
                          {OWNER_ROLES.map((or) => (
                            <option key={or} value={or}>
                              {WORKFLOW_OWNER_ROLE_LABELS[or]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                          SLA (Hours)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={8760}
                          value={stage.slaHoursText}
                          onChange={(e) =>
                            setStagesDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, slaHoursText: e.target.value } : item))
                            )
                          }
                          placeholder="Optional"
                          className={`${compactInput} tabular-nums`}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-4">
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={stage.requiresApproval}
                            onChange={(e) =>
                              setStagesDraft((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, requiresApproval: e.target.checked } : item
                                )
                              )
                            }
                            className="rounded border-[#CBD5E1] text-[#00695C] focus:ring-[#00695C]"
                          />
                          Requires Approval Gate
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-xs text-[#334155] dark:text-[#CBD5E1] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={stage.enabled}
                            onChange={(e) =>
                              setStagesDraft((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item))
                              )
                            }
                            className="rounded border-[#CBD5E1] text-[#00695C] focus:ring-[#00695C]"
                          />
                          Enabled
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStagesDraft((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove workflow stage"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#BA1A1A] hover:underline"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Loan workflow stages table"
                className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
              >
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#334155] text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2 pr-4 font-semibold">Order</th>
                      <th className="py-2 pr-4 font-semibold">Stage</th>
                      <th className="py-2 pr-4 font-semibold">Type</th>
                      <th className="py-2 pr-4 font-semibold">Owner Role</th>
                      <th className="py-2 pr-4 font-semibold">SLA</th>
                      <th className="py-2 font-semibold">Gate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#334155]">
                    {detail.workflowStages.map((stage) => (
                      <tr key={stage.id}>
                        <td className="py-2.5 pr-4 font-mono font-semibold text-[#00695C] dark:text-[#80D5C4] tabular-nums">
                          {stage.stageOrder + 1}
                        </td>
                        <td className="py-2.5 pr-4 font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          {stage.stageName}
                        </td>
                        <td className="py-2.5 pr-4 text-[#475569] dark:text-[#94A3B8]">
                          {WORKFLOW_STAGE_TYPE_LABELS[stage.stageType]}
                        </td>
                        <td className="py-2.5 pr-4 text-[#334155] dark:text-[#CBD5E1]">
                          {WORKFLOW_OWNER_ROLE_LABELS[stage.ownerRole]}
                        </td>
                        <td className="py-2.5 pr-4 text-[#475569] dark:text-[#94A3B8] tabular-nums">
                          {stage.slaHours ? `${stage.slaHours}h` : '—'}
                        </td>
                        <td className="py-2.5">
                          <StatusBadge
                            status={stage.requiresApproval ? 'Approval Required' : 'Standard'}
                            tone={stage.requiresApproval ? 'warning' : 'neutral'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {canManage && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E2E8F0] dark:border-[#334155]">
                <input
                  type="text"
                  value={stagesNote}
                  onChange={(e) => setStagesNote(e.target.value)}
                  placeholder="Revision note (e.g. Configured 4-stage used car intake workflow)..."
                  maxLength={300}
                  className="flex-1 min-w-[220px] h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9]"
                />
                <Button size="sm" variant="primary" isLoading={saving} onClick={handleSaveWorkflow}>
                  Publish Workflow Revision
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Policy Version History Tab */}
        {activeTab === 'revisions' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                Immutable Policy Version History
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Every change to loan limits, tenure, eligibility rules, required documents, or workflow stages produces a traceable revision snapshot.
              </p>
            </div>

            {loadingRevisions ? (
              <div className="space-y-2 py-4">
                <div className="h-10 rounded-lg bg-[#F1F5F4] dark:bg-[#1E293B] animate-pulse" />
                <div className="h-10 rounded-lg bg-[#F1F5F4] dark:bg-[#1E293B] animate-pulse" />
              </div>
            ) : revisions.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4">No revisions found.</p>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Policy revision history table"
                className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
              >
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] dark:border-[#334155] text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2 pr-4 font-semibold">Revision</th>
                      <th className="py-2 pr-4 font-semibold">Summary</th>
                      <th className="py-2 pr-4 font-semibold">Amount / Tenure</th>
                      <th className="py-2 pr-4 font-semibold">Policy Items</th>
                      <th className="py-2 pr-4 font-semibold">Created</th>
                      <th className="py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#334155]">
                    {revisions.map((rev) => (
                      <tr key={rev.id}>
                        <td className="py-2.5 pr-4 font-mono font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                          v{rev.revisionNumber}
                        </td>
                        <td className="py-2.5 pr-4 text-[#334155] dark:text-[#CBD5E1] max-w-xs">
                          {rev.changeSummary || 'Policy update'}
                        </td>
                        <td className="py-2.5 pr-4 text-[#475569] dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
                          {formatMinorCurrency(rev.minAmountMinor, rev.currency)} –{' '}
                          {formatMinorCurrency(rev.maxAmountMinor, rev.currency)} ·{' '}
                          {formatTenureRange(rev.minTenureMonths, rev.maxTenureMonths)}
                        </td>
                        <td className="py-2.5 pr-4 text-[#475569] dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
                          {rev.eligibilityRulesCount ?? 0} rules · {rev.documentRequirementsCount ?? 0} docs ·{' '}
                          {rev.workflowStagesCount ?? 0} stages
                        </td>
                        <td className="py-2.5 pr-4 text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                          {formatTimestamp(rev.createdAt)}
                        </td>
                        <td className="py-2.5">
                          <StatusBadge
                            status={rev.status === 'active' ? 'Current' : 'Superseded'}
                            tone={rev.status === 'active' ? 'primary' : 'neutral'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Activate / Deactivate Confirmation Dialog */}
      {confirmStatusTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lp-status-confirm-title"
        >
          <div className="w-full max-w-md bg-[#FFFFFF] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-2xl shadow-xl p-6 space-y-4">
            <h3
              id="lp-status-confirm-title"
              className="text-base font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]"
            >
              {confirmStatusTarget === 'active' ? 'Activate Loan Product?' : 'Deactivate Loan Product?'}
            </h3>
            <p className="text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
              {confirmStatusTarget === 'active'
                ? `Activating "${product.name}" (${product.code}) makes it visible to operational teams and telecallers in this tenant.`
                : `Deactivating "${product.name}" (${product.code}) hides it from telecallers while preserving full policy revision history.`}
            </p>
            <div>
              <label
                htmlFor="lp-status-reason"
                className="block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5"
              >
                Audit Reason (optional)
              </label>
              <input
                id="lp-status-reason"
                type="text"
                maxLength={300}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder={
                  confirmStatusTarget === 'active'
                    ? 'e.g. Approved for retail telecalling rollout'
                    : 'e.g. Temporarily paused pending revised policy'
                }
                className="w-full h-9 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => setConfirmStatusTarget(null)}
              >
                Cancel
              </Button>
              <Button
                variant={confirmStatusTarget === 'active' ? 'primary' : 'destructive'}
                size="sm"
                isLoading={saving}
                onClick={handleConfirmStatusChange}
              >
                {confirmStatusTarget === 'active' ? 'Confirm Activation' : 'Confirm Deactivation'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
