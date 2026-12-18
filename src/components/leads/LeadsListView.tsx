import React, { useState, useMemo, useEffect } from 'react';
import { MaterialDropdown } from '../common/MaterialDropdown';
import {
  Search,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Star,
  Columns,
  MessageSquare,
  Edit3,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
  Download,
  Upload,
  Phone,
  CheckSquare,
  Square,
  X,
  Send,
  CheckCircle2,
  SlidersHorizontal,
  Eye,
  Plus,
  AlertCircle,
  RefreshCw
} from 'lucide-react';
import { Lead, LeadStage, LeadSource, User, PipelineStageConfig } from '../../types';
import { PIPELINE_STAGES, LEAD_SOURCES } from '../../constants/pipeline';
import { AvatarBadge } from '../common/AvatarBadge';
import { StatusPill } from '../common/StatusPill';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';
import { useIsMobile } from '../../utils/useBreakpoint';
import { LeadCardList } from './LeadCardList';
import { MobileFilterSheet } from './MobileFilterSheet';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { SavedViewSelector, type SavedViewOption } from '../ui/SavedViewSelector';
import { api, pollJobUntilDone } from '../../services/api';
import { normalizeStageCategory } from '../../utils/dashboardMetrics';

export type LeadSpecialFilterPreset =
  | 'all'
  | 'active'
  | 'overdue'
  | 'due_today'
  | 'unassigned'
  | 'new_uncontacted'
  | 'compliance_flagged';

type LeadsSavedViewId = 'all' | 'my_new' | 'callbacks_today' | 'uncontacted' | 'high_value';

const LEADS_VIEW_STATE_STORAGE_KEY = 'dialpulse_leads_view_state_v1';

interface LeadsListViewProps {
  leads: Lead[];
  users?: User[];
  pipelineStages?: PipelineStageConfig[];
  contactedLeadIds?: ReadonlySet<string>;
  partialLoadWarning?: string | null;
  initialStageFilter?: string;
  initialSpecialFilter?: LeadSpecialFilterPreset;
  onClearSpecialFilter?: () => void;
  externalSearchQuery?: string;
  isLoading?: boolean;
  isRefreshing?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onUpdateLead: (updated: Lead) => void;
  onBulkUpdate: (leadIds: string[], updates: Partial<Lead>) => Promise<void> | void;
  onInitiateCall?: (lead: Lead) => void;
  onOpenChat?: (lead: Lead) => void;
  onSelectLead?: (lead: Lead) => void;
  onOpenAddLead?: () => void;
  onOpenImport?: () => void;
}

type SortField = 'name' | 'rating' | 'createdDate' | 'value' | 'stage' | 'assignee' | 'source';
type SortOrder = 'asc' | 'desc';

export const LeadsListView: React.FC<LeadsListViewProps> = ({
  leads,
  users = [],
  pipelineStages = [],
  contactedLeadIds,
  partialLoadWarning = null,
  initialStageFilter,
  initialSpecialFilter = 'all',
  onClearSpecialFilter,
  externalSearchQuery,
  isLoading = false,
  isRefreshing = false,
  error = null,
  onRefresh,
  onUpdateLead,
  onBulkUpdate,
  onInitiateCall,
  onOpenChat,
  onSelectLead,
  onOpenAddLead,
  onOpenImport
}) => {
  const { currentUser } = useAuth();
  const { can, hasCapability } = usePolicy();
  const canExportLeads = hasCapability('export') || can('leads:export');
  const canImportLeads = hasCapability('import') || can('leads:import') || can('REASSIGN');
  const canEditLeads = hasCapability('edit');
  const canReassignLeads = hasCapability('reassign');

  const persistedState = useMemo(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem(LEADS_VIEW_STATE_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, []);

  const effectiveStageOptions = useMemo(() => {
    if (pipelineStages.length > 0) {
      return [...pipelineStages]
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ value: s.id, label: s.title || s.id }));
    }
    return PIPELINE_STAGES.map((st) => ({ value: st, label: st }));
  }, [pipelineStages]);

  // Saved operational view preset (UX-007)
  const [savedView, setSavedView] = useState<LeadsSavedViewId>(
    () => (persistedState?.savedView as LeadsSavedViewId) || 'all'
  );
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(
    () => Boolean(persistedState?.showAdvancedFilters)
  );

  // Search & Field Picker
  const [searchField, setSearchField] = useState<'name' | 'phone' | 'email' | 'company'>(
    () => persistedState?.searchField || 'name'
  );
  const [searchQuery, setSearchQuery] = useState(
    () => externalSearchQuery || persistedState?.searchQuery || ''
  );

  // Filter Chips: Stage, Assignee, Source, Date, Compliance
  const [stageFilter, setStageFilter] = useState<string>(
    () => initialStageFilter || persistedState?.stageFilter || 'all'
  );
  const [assigneeFilter, setAssigneeFilter] = useState<string>(
    () => persistedState?.assigneeFilter || 'all'
  );
  const [sourceFilter, setSourceFilter] = useState<string>(
    () => persistedState?.sourceFilter || 'all'
  );
  const [dateFilter, setDateFilter] = useState<string>(
    () => persistedState?.dateFilter || 'all'
  );
  const [complianceFilter, setComplianceFilter] = useState<
    'all' | 'capped' | 'at_risk' | 'whatsapp_only' | 'paused_opted_out'
  >(() => persistedState?.complianceFilter || 'all');
  const [specialFilter, setSpecialFilter] = useState<LeadSpecialFilterPreset>(
    initialSpecialFilter || 'all'
  );

  useEffect(() => {
    if (initialStageFilter !== undefined) {
      setStageFilter(initialStageFilter === 'All' ? 'all' : initialStageFilter);
      setCurrentPage(1);
    }
  }, [initialStageFilter]);

  useEffect(() => {
    setSpecialFilter(initialSpecialFilter || 'all');
    if (initialSpecialFilter && initialSpecialFilter !== 'all') {
      setSavedView('all');
    }
    setCurrentPage(1);
  }, [initialSpecialFilter]);

  useEffect(() => {
    if (externalSearchQuery !== undefined && externalSearchQuery !== '') {
      setSearchQuery(externalSearchQuery);
      setCurrentPage(1);
    }
  }, [externalSearchQuery]);

  // Sorting
  const [sortField, setSortField] = useState<SortField>(
    () => persistedState?.sortField || 'createdDate'
  );
  const [sortOrder, setSortOrder] = useState<SortOrder>(
    () => persistedState?.sortOrder || 'desc'
  );

  // Row Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Pagination (20 per page)
  const [pageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState<number>(
    () => Number(persistedState?.currentPage) || 1
  );

  // Persist operational view context across LeadProfileView round-trips (DPC-UXR-004)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(
        LEADS_VIEW_STATE_STORAGE_KEY,
        JSON.stringify({
          savedView,
          showAdvancedFilters,
          searchField,
          searchQuery,
          stageFilter,
          assigneeFilter,
          sourceFilter,
          dateFilter,
          complianceFilter,
          sortField,
          sortOrder,
          currentPage,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    savedView,
    showAdvancedFilters,
    searchField,
    searchQuery,
    stageFilter,
    assigneeFilter,
    sourceFilter,
    dateFilter,
    complianceFilter,
    sortField,
    sortOrder,
    currentPage,
  ]);

  // Column Visibility Config
  const [visibleColumns, setVisibleColumns] = useState({
    name: true,
    status: true,
    rating: true,
    assignee: true,
    source: true,
    createdOn: true,
    phone: false,
    company: false,
    value: true
  });
  const [isColumnDropdownOpen, setIsColumnDropdownOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);

  // Modals
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<string>('');
  const [bulkAssignee, setBulkAssignee] = useState<string>('');
  const [bulkEditError, setBulkEditError] = useState<string | null>(null);
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  const bulkEditTrapRef = useModalFocusTrap(isBulkEditOpen, () => setIsBulkEditOpen(false));

  const [isBulkWacaOpen, setIsBulkWacaOpen] = useState(false);
  const bulkWacaTrapRef = useModalFocusTrap(isBulkWacaOpen, () => setIsBulkWacaOpen(false));

  // Audited Server Export Dialog State
  const [exportDialog, setExportDialog] = useState<{
    open: boolean;
    phase: 'confirm' | 'processing' | 'done' | 'error';
    message: string;
    jobId?: string;
    deliverySupported?: boolean;
  }>({ open: false, phase: 'confirm', message: '' });
  const exportDialogTrapRef = useModalFocusTrap(exportDialog.open, () =>
    setExportDialog((prev) => (prev.phase === 'processing' ? prev : { ...prev, open: false }))
  );

  // Responsive: detect mobile breakpoint
  const isMobile = useIsMobile();
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  // Team members mapping from real users
  const teamMembers = useMemo(() => {
    if (users.length > 0) {
      return users.map((u) => ({ id: u.id, name: u.name, role: u.role }));
    }
    // Derive unique assignees from loaded leads if users array is empty
    const set = new Set<string>();
    leads.forEach((l) => {
      const name = l.assignedRepName || (l as any).assignee;
      if (name) set.add(name);
    });
    return Array.from(set).map((name) => ({ id: name, name, role: 'Agent' }));
  }, [users, leads]);

  // Dynamic available sources from loaded leads and constants
  const availableSources = useMemo(() => {
    const fromLeads = Array.from(new Set(leads.map((l) => l.source))).filter(Boolean);
    const combined = Array.from(new Set([...LEAD_SOURCES, ...fromLeads]));
    return combined;
  }, [leads]);

  // Filter & Search Logic
  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const name = (lead.name || '').toLowerCase();
        const phone = (lead.phone || '');
        const email = (lead.email || '').toLowerCase();
        const company = (lead.industry || (lead as any).companyOrProject || lead.notes || '').toLowerCase();

        if (searchField === 'name' && !name.includes(q)) return false;
        if (searchField === 'phone' && !phone.includes(q)) return false;
        if (searchField === 'email' && !email.includes(q)) return false;
        if (searchField === 'company' && !company.includes(q)) return false;
      }

      // Stage Filter
      if (stageFilter !== 'all') {
        const currentStage = lead.stage;
        if (currentStage !== stageFilter) return false;
      }

      // Assignee
      if (assigneeFilter !== 'all') {
        const repName = lead.assignedRepName || (lead as any).assignee;
        const repId = lead.assignedRepId;
        if (repName !== assigneeFilter && repId !== assigneeFilter) {
          return false;
        }
      }

      // Source Filter
      if (sourceFilter !== 'all' && lead.source !== sourceFilter) {
        return false;
      }

      // Date Filter based on real ISO createdDate
      if (dateFilter !== 'all' && lead.createdDate) {
        const leadTime = new Date(lead.createdDate).getTime();
        const now = Date.now();
        if (dateFilter === 'today' && now - leadTime > 24 * 60 * 60 * 1000) return false;
        if (dateFilter === 'week' && now - leadTime > 7 * 24 * 60 * 60 * 1000) return false;
        if (dateFilter === 'month' && now - leadTime > 30 * 24 * 60 * 60 * 1000) return false;
      }

      // Compliance / Fatigue Filter
      if (complianceFilter === 'capped') {
        if (lead.fatigueStatus !== 'capped') return false;
      } else if (complianceFilter === 'at_risk') {
        if (lead.fatigueStatus !== 'near_cap' && (lead.fatigueStatus as any) !== 'at_risk') return false;
      } else if (complianceFilter === 'whatsapp_only') {
        if (lead.preferences?.preferredChannel !== 'WhatsApp') return false;
      } else if (complianceFilter === 'paused_opted_out') {
        if (!lead.preferences?.isPaused30Days && !lead.preferences?.isOptedOut) return false;
      }

      // Operational preset filter handed off from Dashboard
      if (specialFilter !== 'all') {
        const lowerStage = (lead.stage || '').trim().toLowerCase();
        const isClosed = normalizeStageCategory(lead.stage) !== 'active';
        const isContacted = contactedLeadIds ? contactedLeadIds.has(lead.id) : false;
        const now = Date.now();
        const endOfDay = new Date();
        endOfDay.setHours(23, 59, 59, 999);
        const cbMs = lead.callbackReminder ? Date.parse(lead.callbackReminder) : NaN;

        if (specialFilter === 'active' && isClosed) return false;
        if (specialFilter === 'overdue' && (isClosed || !Number.isFinite(cbMs) || cbMs >= now)) return false;
        if (specialFilter === 'due_today' && (isClosed || !Number.isFinite(cbMs) || cbMs < now || cbMs > endOfDay.getTime())) return false;
        if (specialFilter === 'unassigned' && (isClosed || Boolean(lead.assignedRepId && lead.assignedRepId.trim()))) return false;
        if (specialFilter === 'new_uncontacted') {
          const isRestricted =
            Boolean(lead.preferences?.isOptedOut) ||
            Boolean(lead.preferences?.blockedReason) ||
            Boolean(lead.preferences?.isPaused30Days) ||
            lead.fatigueStatus === 'capped';
          if (lowerStage !== 'new' || isContacted || isRestricted) return false;
        }
        if (specialFilter === 'compliance_flagged') {
          const flagged =
            lead.fatigueStatus === 'capped' ||
            Boolean(lead.preferences?.isOptedOut) ||
            Boolean(lead.preferences?.blockedReason) ||
            Boolean(lead.preferences?.isPaused30Days);
          if (!flagged) return false;
        }
      }

      // Saved Operational View Preset (UX-007)
      if (savedView !== 'all') {
        const lowerStage = (lead.stage || '').trim().toLowerCase();
        const isClosed = normalizeStageCategory(lead.stage) !== 'active';
        const isContacted = contactedLeadIds ? contactedLeadIds.has(lead.id) : false;
        const endOfDay = new Date();
        endOfDay.setHours(23, 59, 59, 999);
        const cbMs = lead.callbackReminder ? Date.parse(lead.callbackReminder) : NaN;

        if (savedView === 'my_new') {
          const isMine =
            !currentUser ||
            lead.assignedRepId === currentUser.id ||
            lead.assignedRepName === currentUser.name;
          if (lowerStage !== 'new' || !isMine) return false;
        } else if (savedView === 'callbacks_today') {
          if (isClosed || !Number.isFinite(cbMs) || cbMs > endOfDay.getTime()) return false;
        } else if (savedView === 'uncontacted') {
          if (lowerStage !== 'new' || isContacted) return false;
        } else if (savedView === 'high_value') {
          if ((Number(lead.value) || 0) < 1500000) return false;
        }
      }

      return true;
    });
  }, [leads, searchQuery, searchField, stageFilter, assigneeFilter, sourceFilter, dateFilter, complianceFilter, specialFilter, savedView, currentUser, contactedLeadIds]);

  const savedViewOptions: SavedViewOption<LeadsSavedViewId>[] = useMemo(() => {
    const endOfDay = new Date();
    endOfDay.setHours(23, 59, 59, 999);
    const endMs = endOfDay.getTime();
    let myNewCount = 0;
    let callbacksCount = 0;
    let uncontactedCount = 0;
    let highValueCount = 0;
    for (const l of leads) {
      const lower = (l.stage || '').trim().toLowerCase();
      const closed = normalizeStageCategory(l.stage) !== 'active';
      const isContacted = contactedLeadIds ? contactedLeadIds.has(l.id) : false;
      if (lower === 'new') {
        if (!isContacted) {
          uncontactedCount += 1;
        }
        if (!currentUser || l.assignedRepId === currentUser.id || l.assignedRepName === currentUser.name) {
          myNewCount += 1;
        }
      }
      if (!closed && l.callbackReminder) {
        const cbMs = Date.parse(l.callbackReminder);
        if (Number.isFinite(cbMs) && cbMs <= endMs) callbacksCount += 1;
      }
      if ((Number(l.value) || 0) >= 1500000) highValueCount += 1;
    }
    return [
      { id: 'all', label: 'All Leads', count: leads.length },
      { id: 'my_new', label: 'My New Leads', count: myNewCount },
      { id: 'callbacks_today', label: 'Callbacks Due', count: callbacksCount },
      { id: 'uncontacted', label: 'Uncontacted', count: uncontactedCount },
      { id: 'high_value', label: 'High Value', count: highValueCount },
    ];
  }, [leads, currentUser, contactedLeadIds]);

  // Sorted Leads
  const sortedLeads = useMemo(() => {
    return [...filteredLeads].sort((a, b) => {
      let aVal: any;
      let bVal: any;

      if (sortField === 'name') {
        aVal = a.name || '';
        bVal = b.name || '';
      } else if (sortField === 'rating') {
        aVal = (a.customFields?.rating as number) ?? (a as any).rating ?? 0;
        bVal = (b.customFields?.rating as number) ?? (b as any).rating ?? 0;
        return sortOrder === 'asc' ? aVal - bVal : bVal - aVal;
      } else if (sortField === 'createdDate') {
        aVal = new Date(a.createdDate || 0).getTime();
        bVal = new Date(b.createdDate || 0).getTime();
        return sortOrder === 'asc' ? aVal - bVal : bVal - aVal;
      } else if (sortField === 'value') {
        aVal = Number(a.value) || 0;
        bVal = Number(b.value) || 0;
        return sortOrder === 'asc' ? aVal - bVal : bVal - aVal;
      } else if (sortField === 'stage') {
        aVal = a.stage || '';
        bVal = b.stage || '';
      } else if (sortField === 'assignee') {
        aVal = a.assignedRepName || (a as any).assignee || '';
        bVal = b.assignedRepName || (b as any).assignee || '';
      } else if (sortField === 'source') {
        aVal = a.source || '';
        bVal = b.source || '';
      } else {
        aVal = '';
        bVal = '';
      }

      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortOrder === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return 0;
    });
  }, [filteredLeads, sortField, sortOrder]);

  // Pagination Slicing
  const totalCount = sortedLeads.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalCount);
  const currentLeads = sortedLeads.slice(startIndex, endIndex);

  // Sorting Toggle
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // Row Selection Handlers
  const handleSelectAllOnPage = () => {
    const next = new Set(selectedIds);
    const allSelected = currentLeads.every((l) => next.has(l.id));
    if (allSelected) {
      currentLeads.forEach((l) => next.delete(l.id));
    } else {
      currentLeads.forEach((l) => next.add(l.id));
    }
    setSelectedIds(next);
  };

  const handleToggleRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  };

  // Inline Rating Toggle
  const handleRatingClick = (e: React.MouseEvent, lead: Lead, star: number) => {
    e.stopPropagation();
    const currentStar = (lead.customFields?.rating as number) ?? (lead as any).rating ?? 0;
    const nextRating = currentStar === star ? 0 : star;
    onUpdateLead({
      ...lead,
      customFields: {
        ...(lead.customFields || {}),
        rating: nextRating
      }
    });
  };

  // Bulk Edit Execution
  const handleApplyBulkEdit = async () => {
    if (selectedIds.size === 0 || isBulkSubmitting) return;
    const updates: Partial<Lead> = {};
    if (bulkStatus) updates.stage = bulkStatus as LeadStage;
    if (bulkAssignee) {
      const rep = teamMembers.find((m) => m.name === bulkAssignee || m.id === bulkAssignee);
      if (rep) {
        updates.assignedRepId = rep.id;
        updates.assignedRepName = rep.name;
      }
    }

    if (!updates.stage && !updates.assignedRepId) {
      setBulkEditError('Select a pipeline stage or a new lead owner before applying updates.');
      return;
    }

    setBulkEditError(null);
    setIsBulkSubmitting(true);
    try {
      await onBulkUpdate(Array.from(selectedIds), updates);
      setIsBulkEditOpen(false);
      setBulkStatus('');
      setBulkAssignee('');
    } catch (err: any) {
      setBulkEditError(err?.message || 'Bulk update could not be completed.');
    } finally {
      setIsBulkSubmitting(false);
    }
  };

  // Open individual message thread for the first selected lead
  const handleOpenSelectedChat = () => {
    const firstSelected = leads.find((l) => selectedIds.has(l.id));
    setIsBulkWacaOpen(false);
    if (firstSelected && onOpenChat) {
      onOpenChat(firstSelected);
    }
  };

  const isAllCurrentSelected =
    currentLeads.length > 0 && currentLeads.every((l) => selectedIds.has(l.id));

  // Count active filters for mobile badge
  const activeFilterCount = [
    stageFilter !== 'all',
    assigneeFilter !== 'all',
    sourceFilter !== 'all',
    complianceFilter !== 'all',
    dateFilter !== 'all'
  ].filter(Boolean).length;

  const handleResetAllFilters = () => {
    setSavedView('all');
    setStageFilter('all');
    setAssigneeFilter('all');
    setSourceFilter('all');
    setComplianceFilter('all');
    setDateFilter('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  // Audited Server CSV Export (removes un-audited client Blob download)
  const executeServerExport = async (confirmed: boolean) => {
    setExportDialog({
      open: true,
      phase: 'processing',
      message: confirmed
        ? 'Submitting audited export request...'
        : 'Checking export authorization and audit requirements...',
    });

    try {
      const res = await api.exportLeads('csv', confirmed);

      if (res instanceof Blob) {
        const url = URL.createObjectURL(res);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `dialpulse_leads_${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        setExportDialog({
          open: true,
          phase: 'done',
          message: 'Export completed and downloaded.',
          deliverySupported: true,
        });
        return;
      }

      if (res && !Array.isArray(res) && res.requiresApproval) {
        setExportDialog({
          open: true,
          phase: 'confirm',
          message:
            res.message ||
            'Bulk lead exports are audited server-side. Confirm to submit an export eligibility request.',
        });
        return;
      }

      if (res && !Array.isArray(res) && res.jobId) {
        setExportDialog({
          open: true,
          phase: 'processing',
          jobId: res.jobId,
          message: `Checking server export job (${res.jobId})...`,
        });

        const job = await pollJobUntilDone((id) => api.getJob(id), res.jobId, {
          intervalMs: 750,
          maxAttempts: 25,
        });
        const meta = job?.resultMetadata || {};
        if (meta.deliverySupported === false) {
          setExportDialog({
            open: true,
            phase: 'done',
            jobId: res.jobId,
            deliverySupported: false,
            message:
              meta.note ||
              meta.message ||
              'Export eligibility was verified and audit-logged on the server. Direct CSV file delivery is not enabled in this deployment yet.',
          });
          return;
        }
        setExportDialog({
          open: true,
          phase: 'done',
          jobId: res.jobId,
          deliverySupported: true,
          message: 'Server export job completed.',
        });
        return;
      }

      setExportDialog({
        open: true,
        phase: 'done',
        deliverySupported: false,
        message:
          (res && !Array.isArray(res) && res.message) ||
          'Export request was recorded by the server.',
      });
    } catch (err: any) {
      setExportDialog({
        open: true,
        phase: 'error',
        message: err?.message || 'Unable to process the server export request.',
      });
    }
  };

  const handleExportCsv = () => {
    setIsMoreMenuOpen(false);
    if (!canExportLeads) return;
    void executeServerExport(false);
  };

  const handleOpenImportModal = () => {
    setIsMoreMenuOpen(false);
    if (onOpenImport) {
      onOpenImport();
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#F7F9F8] dark:bg-[#101513] overflow-hidden">
      {/* Page Heading & Saved Operational Views (UX-007 & UX-017) */}
      <div className="bg-white dark:bg-[#171D1B] border-b border-[#D8E0DD] dark:border-[#34403C] px-3 sm:px-5 pt-3 pb-2 shrink-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#18211F] dark:text-[#F1F5F3] font-heading">
              Leads
            </h1>
            <span className="text-xs text-[#52605C] dark:text-[#AFBBB7] tabular-nums">
              {totalCount} matching · {leads.length} total
            </span>
          </div>
          {!isMobile && (
            <button
              type="button"
              id="btn-toggle-desktop-filters"
              aria-expanded={showAdvancedFilters || activeFilterCount > 0}
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
              className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                showAdvancedFilters || activeFilterCount > 0
                  ? 'bg-[#CCE8E1]/60 dark:bg-[#004F46]/60 border-[#00695C]/30 text-[#003830] dark:text-[#A3F2E4]'
                  : 'bg-[#F7F9F8] dark:bg-[#202825] border-[#D8E0DD] dark:border-[#34403C] text-[#18211F] dark:text-[#F1F5F3] hover:bg-[#F1F5F3]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#00695C] text-white text-[10px] font-mono tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>
          )}
        </div>
        <SavedViewSelector
          views={savedViewOptions}
          activeView={savedView}
          onSelect={(next) => {
            setSavedView(next);
            setCurrentPage(1);
          }}
          ariaLabel="Saved lead views"
        />
      </div>

      {/* Top Toolbar */}
      <div className={`bg-[#F7F9F8] dark:bg-[#101513] border-b border-[#D8E0DD]/70 dark:border-[#34403C]/70 shrink-0 ${isMobile ? 'p-3 space-y-2.5' : 'px-5 py-3 space-y-2.5'}`}>
        {partialLoadWarning && (
          <div
            role="status"
            className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{partialLoadWarning}</span>
          </div>
        )}
        {specialFilter !== 'all' && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#CCE8E1]/50 dark:bg-[#004F46]/40 border border-[#00695C]/30 text-xs text-[#00201B] dark:text-[#A3F2E4]"
          >
            <span className="font-medium">
              Filtered view:{' '}
              <strong>
                {specialFilter === 'active'
                  ? 'Active pipeline leads'
                  : specialFilter === 'overdue'
                  ? 'Overdue follow-ups'
                  : specialFilter === 'due_today'
                  ? 'Follow-ups due today'
                  : specialFilter === 'unassigned'
                  ? 'Unassigned leads'
                  : specialFilter === 'new_uncontacted'
                  ? 'New leads awaiting contact'
                  : 'Compliance exceptions'}
              </strong>{' '}
              ({filteredLeads.length} matching)
            </span>
            <button
              type="button"
              onClick={() => {
                setSpecialFilter('all');
                onClearSpecialFilter?.();
              }}
              className="px-2.5 py-1 rounded-md bg-white/80 dark:bg-[#161A19] text-[#00695C] dark:text-[#80D5C4] font-semibold hover:bg-white dark:hover:bg-[#1B2120] transition-colors"
            >
              Clear filter
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          {/* Left: Search with Field-Picker - Material Design 3 Pill Bar */}
          <div className="flex items-center space-x-2 basis-full lg:basis-auto lg:flex-1 min-w-0 lg:min-w-[260px] lg:max-w-lg">
            <div className="relative flex-1 flex items-center min-w-0 bg-[#F1F5F4] dark:bg-[#161A19] rounded-full border border-transparent hover:border-[#E2E8F0] dark:hover:border-[#475569] focus-within:border-[#00695C] focus-within:ring-2 focus-within:ring-[#00695C]/20 transition-all min-h-[46px] px-2">
              <MaterialDropdown
                value={searchField}
                onChange={(val) => setSearchField(val as any)}
                ariaLabel="Filter search by field"
                variant="chip"
                triggerClassName="h-8 pl-2 pr-1 border-r border-[#E2E8F0]/60 dark:border-[#334155]/60 shrink-0"
                options={[
                  { value: 'name', label: 'Name' },
                  { value: 'phone', label: 'Phone' },
                  { value: 'email', label: 'Email' },
                  { value: 'company', label: 'Company' },
                ]}
              />
              <div className="relative flex-1 flex items-center min-w-0">
                <Search className="w-4 h-4 text-[#475569] dark:text-[#94A3B8] ml-2.5 shrink-0" />
                <input
                  type="text"
                  placeholder={`Search leads by ${searchField}...`}
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full min-w-0 h-9 pl-2 pr-3 text-base sm:text-xs bg-transparent text-[#0F172A] dark:text-[#F1F5F9] placeholder-[#475569] dark:placeholder-[#94A3B8] focus:outline-none font-sans"
                />
              </div>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search text"
                  className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center p-1 text-[#475569] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] rounded-full shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Right: Primary Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Bulk Edit Button */}
            {canEditLeads && (
              <button
                type="button"
                id="btn-bulk-edit"
                disabled={selectedIds.size === 0}
                onClick={() => setIsBulkEditOpen(true)}
                className={`min-h-[44px] px-3 sm:px-4 text-xs font-medium rounded-full flex items-center space-x-1.5 sm:space-x-2 whitespace-nowrap shrink-0 transition-all ${
                  selectedIds.size > 0
                    ? 'bg-[#1E293B] text-white hover:bg-[#0F172A] shadow-sm'
                    : 'bg-[#F1F5F4] dark:bg-[#161A19] text-[#475569] dark:text-[#94A3B8] cursor-not-allowed border border-transparent'
                }`}
              >
                <Edit3 className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Bulk Edit</span>
                <span className="sm:hidden">Edit</span>
                {selectedIds.size > 0 && (
                  <span className="ml-1 px-2 py-0.5 rounded-full bg-[#CCE8E1] text-[#00201B] text-[10px] font-mono font-bold">
                    {selectedIds.size}
                  </span>
                )}
              </button>
            )}

            {/* Bulk WACA Message Button */}
            {canEditLeads && (
              <button
                type="button"
                id="btn-bulk-waca"
                disabled={selectedIds.size === 0}
                onClick={() => setIsBulkWacaOpen(true)}
                className={`min-h-[44px] px-3 sm:px-4 text-xs font-medium rounded-full flex items-center space-x-1.5 sm:space-x-2 whitespace-nowrap shrink-0 transition-all ${
                  selectedIds.size > 0
                    ? 'bg-[#00695C] text-white hover:bg-[#005449] shadow-sm'
                    : 'bg-[#F1F5F4] dark:bg-[#161A19] text-[#475569] dark:text-[#94A3B8] cursor-not-allowed border border-transparent'
                }`}
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">WhatsApp Broadcast</span>
                <span className="sm:hidden">Broadcast</span>
              </button>
            )}

            {/* Column Customizer Pill */}
            {!isMobile && (
              <div className="relative">
                <button
                  type="button"
                  id="btn-columns"
                  onClick={() => setIsColumnDropdownOpen(!isColumnDropdownOpen)}
                  className="min-h-[44px] px-3 rounded-full border border-[#E2E8F0]/60 dark:border-[#334155]/60 bg-[#F1F5F4] dark:bg-[#161A19] text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] text-xs flex items-center space-x-1.5 transition-colors"
                  title="Show/Hide Table Columns"
                >
                  <Columns className="w-4 h-4" />
                  <span>Columns</span>
                </button>

                {isColumnDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-52 max-w-[calc(100vw-1.5rem)] bg-[#F8FAF9] dark:bg-[#161A19] rounded-2xl shadow-xl border border-[#E2E8F0]/60 dark:border-[#334155]/60 p-3 z-30 space-y-2">
                    <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] px-1 mb-1">
                      Toggle Columns
                    </p>
                    {Object.keys(visibleColumns).map((colKey) => (
                      <label
                        key={colKey}
                        className="flex items-center space-x-2.5 text-xs text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer px-1 py-1 rounded-lg hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
                      >
                        <input
                          type="checkbox"
                          checked={(visibleColumns as any)[colKey]}
                          onChange={(e) =>
                            setVisibleColumns({
                              ...visibleColumns,
                              [colKey]: e.target.checked
                            })
                          }
                          className="rounded border-[#E2E8F0] text-[#00695C] focus:ring-[#00695C] w-4 h-4"
                        />
                        <span className="capitalize">{colKey.replace(/([A-Z])/g, ' $1')}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Mobile Filter Button (UX-002: accessible name starts with visible label "Filters") */}
            {isMobile && (
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(true)}
                className="min-h-[44px] px-3 rounded-full border border-[#D8E0DD] dark:border-[#34403C] bg-[#F1F5F3] dark:bg-[#171D1B] text-[#52605C] dark:text-[#AFBBB7] hover:text-[#18211F] dark:hover:text-white text-xs flex items-center space-x-1.5 transition-colors relative"
                aria-label={activeFilterCount > 0 ? `Filters (${activeFilterCount} active)` : 'Filters'}
              >
                <Filter className="w-4 h-4" aria-hidden="true" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span className="w-5 h-5 rounded-full bg-[#00695C] text-white text-[10px] font-bold flex items-center justify-center">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            )}

            {/* Overflow Actions */}
            <div className="relative">
              <button
                type="button"
                id="btn-more-actions"
                onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)}
                aria-label="More lead actions"
                aria-expanded={isMoreMenuOpen}
                aria-haspopup="menu"
                className="min-h-[44px] w-11 rounded-full border border-[#E2E8F0]/60 dark:border-[#334155]/60 bg-[#F1F5F4] dark:bg-[#161A19] text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] flex items-center justify-center transition-colors"
                title="More Actions"
              >
                <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
              </button>

              {isMoreMenuOpen && (
                <div role="menu" aria-label="Lead list actions" className="absolute right-0 mt-2 w-48 max-w-[calc(100vw-1.5rem)] bg-[#F8FAF9] dark:bg-[#161A19] rounded-2xl shadow-xl border border-[#E2E8F0]/60 dark:border-[#334155]/60 p-2 z-30 space-y-1">
                  {canExportLeads && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportCsv}
                      className="w-full text-left px-3 py-2 text-xs rounded-xl flex items-center space-x-2 text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B] transition-colors"
                    >
                      <Download className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                      <span>Export Leads CSV (Audited)</span>
                    </button>
                  )}
                  {canImportLeads && onOpenImport && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleOpenImportModal}
                      className="w-full text-left px-3 py-2 text-xs rounded-xl flex items-center space-x-2 text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B] transition-colors"
                    >
                      <Upload className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                      <span>Import Leads CSV</span>
                    </button>
                  )}
                  {onRefresh && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        onRefresh();
                      }}
                      className="w-full text-left px-3 py-2 text-xs rounded-xl flex items-center space-x-2 text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B] transition-colors"
                    >
                      <RefreshCw className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                      <span>Refresh Leads</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Desktop Filter Chips Row (UX-007: progressively disclosed when toggled or filters active) */}
        {!isMobile && (showAdvancedFilters || activeFilterCount > 0) && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {/* Stage Filter Chip */}
            <div className="inline-flex items-center rounded-full border border-[#E2E8F0]/60 dark:border-[#334155]/60 bg-[#F1F5F4] dark:bg-[#161A19] hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] px-3.5 py-1.5 min-h-[38px] transition-colors">
              <MaterialDropdown
                id="filter-stage"
                label="Stage:"
                value={stageFilter}
                onChange={(val) => {
                  setStageFilter(val);
                  setCurrentPage(1);
                }}
                variant="chip"
                options={[
                  { value: 'all', label: `All Stages (${effectiveStageOptions.length})` },
                  ...effectiveStageOptions,
                ]}
              />
            </div>

            {/* Assignee Filter Chip */}
            <div className="inline-flex items-center rounded-full border border-[#E2E8F0]/60 dark:border-[#334155]/60 bg-[#F1F5F4] dark:bg-[#161A19] hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] px-3.5 py-1.5 min-h-[38px] transition-colors">
              <MaterialDropdown
                id="filter-assignee"
                label="Assignee:"
                value={assigneeFilter}
                onChange={(val) => {
                  setAssigneeFilter(val);
                  setCurrentPage(1);
                }}
                variant="chip"
                options={[
                  { value: 'all', label: 'All Assignees' },
                  ...teamMembers.map((m) => ({ value: m.name, label: m.name })),
                ]}
              />
            </div>

            {/* Source Filter Chip */}
            <div className="inline-flex items-center rounded-full border border-[#E2E8F0]/60 dark:border-[#334155]/60 bg-[#F1F5F4] dark:bg-[#161A19] hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] px-3.5 py-1.5 min-h-[38px] transition-colors">
              <MaterialDropdown
                id="filter-source"
                label="Source:"
                value={sourceFilter}
                onChange={(val) => {
                  setSourceFilter(val);
                  setCurrentPage(1);
                }}
                variant="chip"
                options={[
                  { value: 'all', label: `All Sources (${availableSources.length})` },
                  ...availableSources.map((src) => ({ value: src, label: src })),
                ]}
              />
            </div>

            {/* Compliance Filter Chip */}
            <div className="inline-flex items-center rounded-full border border-[#E2E8F0]/60 dark:border-[#334155]/60 bg-[#F1F5F4] dark:bg-[#161A19] hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] px-3.5 py-1.5 min-h-[38px] transition-colors">
              <MaterialDropdown
                id="filter-compliance"
                label="Compliance:"
                value={complianceFilter}
                onChange={(val) => {
                  setComplianceFilter(val as any);
                  setCurrentPage(1);
                }}
                variant="chip"
                options={[
                  { value: 'all', label: 'All Leads' },
                  { value: 'capped', label: 'Capped (3/3 Calls)', icon: <span>🛑</span> },
                  { value: 'at_risk', label: 'Near Cap (2/3 Calls)', icon: <span>⚠️</span> },
                  { value: 'whatsapp_only', label: 'WhatsApp Only', icon: <span>💬</span> },
                  { value: 'paused_opted_out', label: 'Paused / Opted-out', icon: <span>⏸️</span> },
                ]}
              />
            </div>

            {/* Creation Date Filter Chip */}
            <div className="inline-flex items-center rounded-full border border-[#E2E8F0]/60 dark:border-[#334155]/60 bg-[#F1F5F4] dark:bg-[#161A19] hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] px-3.5 py-1.5 min-h-[38px] transition-colors">
              <MaterialDropdown
                id="filter-date"
                label="Created:"
                value={dateFilter}
                onChange={(val) => {
                  setDateFilter(val);
                  setCurrentPage(1);
                }}
                variant="chip"
                options={[
                  { value: 'all', label: 'All Time' },
                  { value: 'today', label: 'Today (< 24h)' },
                  { value: 'week', label: 'Past Week' },
                  { value: 'month', label: 'Past Month' },
                ]}
              />
            </div>

            {/* Active filters reset button */}
            {(stageFilter !== 'all' || assigneeFilter !== 'all' || sourceFilter !== 'all' || complianceFilter !== 'all' || dateFilter !== 'all' || searchQuery) && (
              <button
                type="button"
                id="btn-reset-filters"
                onClick={handleResetAllFilters}
                className="text-xs font-medium text-[#00695C] dark:text-[#80D5C4] hover:underline flex items-center space-x-1 ml-auto min-h-[36px] px-2.5 rounded-full hover:bg-[#CCE8E1]/40"
              >
                <span>Reset All Filters</span>
              </button>
            )}
          </div>
        )}

        {/* Row 2: Material Design 3 Segmented Button for Sorting (Desktop) */}
        {!isMobile && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0]/30 dark:border-[#334155]/30">
            <div className="flex items-center space-x-2.5 min-w-0 max-w-full">
              <div className="flex items-center space-x-1.5 text-[#475569] dark:text-[#94A3B8] text-xs font-medium shrink-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" />
                <span>Sort by:</span>
              </div>

              {/* M3 Segmented Button Group (horizontally scrollable on narrow tablets, keyboard focusable UX-003) */}
              <div
                tabIndex={0}
                role="region"
                aria-label="Sort leads options"
                className="overflow-x-auto max-w-full scrollbar-none"
              >
                <div className="inline-flex w-max items-center p-1 rounded-full bg-[#F1F5F4] dark:bg-[#161A19] border border-[#E2E8F0]/50 dark:border-[#334155]/50">
                  {[
                    { id: 'stage' as SortField, label: 'Stage' },
                    { id: 'assignee' as SortField, label: 'Assignee' },
                    { id: 'source' as SortField, label: 'Source' },
                    { id: 'value' as SortField, label: 'Deal Value' },
                    { id: 'rating' as SortField, label: 'Rating' },
                    { id: 'createdDate' as SortField, label: 'Recent' }
                  ].map((s) => {
                    const isCur = sortField === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleSort(s.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all flex items-center space-x-1.5 min-h-[32px] whitespace-nowrap shrink-0 ${
                          isCur
                            ? 'bg-[#00695C] text-white shadow-xs'
                            : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                        }`}
                      >
                        <span>{s.label}</span>
                        {isCur && (
                          sortOrder === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Real Filtered Records Count */}
            <div className="text-xs text-[#475569] dark:text-[#94A3B8] font-medium shrink-0 tabular-nums">
              Showing <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{totalCount > 0 ? startIndex + 1 : 0}</span> to <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{endIndex}</span> of <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{totalCount}</span> filtered leads
            </div>
          </div>
        )}
      </div>

      {/* Error State Banner */}
      {error && (
        <div className="mx-4 mt-3 p-3.5 rounded-2xl bg-[#FFDAD6] border border-[#BA1A1A]/30 text-[#410002] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#BA1A1A]" />
            <span>{error}</span>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="text-xs font-semibold px-3 py-1 rounded-full bg-[#BA1A1A] text-white hover:bg-[#93000A] transition-colors shrink-0"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Initial Loading Skeleton */}
      {isLoading && (
        <div className="flex-1 p-6 space-y-3">
          <div className="h-10 bg-[#F1F5F4] dark:bg-[#161A19] rounded-2xl animate-pulse" />
          <div className="h-14 bg-[#F1F5F4] dark:bg-[#161A19] rounded-2xl animate-pulse" />
          <div className="h-14 bg-[#F1F5F4] dark:bg-[#161A19] rounded-2xl animate-pulse" />
          <div className="h-14 bg-[#F1F5F4] dark:bg-[#161A19] rounded-2xl animate-pulse" />
          <div className="h-14 bg-[#F1F5F4] dark:bg-[#161A19] rounded-2xl animate-pulse" />
        </div>
      )}

      {/* Empty State: Workspace has 0 leads */}
      {!isLoading && leads.length === 0 && !error && (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-16 h-16 rounded-full bg-[#CCE8E1] dark:bg-[#004F46] flex items-center justify-center mb-4">
            <Plus className="w-8 h-8 text-[#00695C] dark:text-[#80D5C4]" />
          </div>
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9] m3-title-medium">
            No leads in workspace
          </h3>
          <p className="text-xs text-[#475569] dark:text-[#94A3B8] mt-1 max-w-sm mb-6">
            Get started by adding your first lead manually or uploading a bulk CSV list.
          </p>
          <div className="flex items-center gap-3">
            {onOpenAddLead && (
              <button
                type="button"
                onClick={onOpenAddLead}
                className="px-5 py-2.5 rounded-full bg-[#00695C] text-white text-xs font-semibold hover:bg-[#005449] transition-all"
              >
                Add First Lead
              </button>
            )}
            {canImportLeads && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="px-5 py-2.5 rounded-full bg-[#F1F5F4] dark:bg-[#161A19] text-[#0F172A] dark:text-[#F1F5F9] text-xs font-semibold hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] border border-[#E2E8F0]/50 transition-all"
              >
                Import CSV
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area (UX-003: keyboard-focusable scroll region) */}
      {!isLoading && leads.length > 0 && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Leads directory list"
          className="flex-1 min-h-0 overflow-auto"
        >
          {/* Mobile View: LeadCardList */}
          {isMobile ? (
            <LeadCardList
              leads={currentLeads}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleRow}
              onSelectLead={onSelectLead}
              onUpdateLead={onUpdateLead}
              onInitiateCall={onInitiateCall}
              onOpenChat={onOpenChat}
            />
          ) : (
            /* Desktop & Tablet Data Table */
            <table className="w-full min-w-[780px] text-left border-collapse">
              {/* Table Header */}
              <thead className="sticky top-0 z-10 bg-[#F8FAF9] dark:bg-[#111514] border-b border-[#E2E8F0]/50 dark:border-[#334155]/50 text-[#475569] dark:text-[#94A3B8] text-xs font-semibold uppercase tracking-wider select-none shadow-xs">
                <tr>
                  <th className="w-12 px-3 py-3.5 text-center">
                    <button
                      type="button"
                      aria-label="Select all leads on this page"
                      onClick={handleSelectAllOnPage}
                      className="w-10 h-10 rounded-full inline-flex items-center justify-center text-[#475569] hover:text-[#0F172A]"
                    >
                      {isAllCurrentSelected ? (
                        <CheckSquare className="w-5 h-5 text-[#00695C] dark:text-[#80D5C4]" />
                      ) : (
                        <Square className="w-5 h-5 text-[#E2E8F0] dark:text-[#475569]" />
                      )}
                    </button>
                  </th>

                  {visibleColumns.name && (
                    <th
                      aria-sort={sortField === 'name' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="px-4 py-3.5 min-w-[200px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort('name')}
                        className="flex items-center space-x-1.5 uppercase tracking-wider font-semibold hover:text-[#0F172A] dark:hover:text-white transition-colors"
                      >
                        <span className="m3-label-medium">Lead Name</span>
                        {sortField === 'name' ? (
                          sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" /> : <ArrowDown className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-[#475569] opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  )}

                  {visibleColumns.status && (
                    <th
                      aria-sort={sortField === 'stage' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="px-4 py-3.5 min-w-[170px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort('stage')}
                        className="flex items-center space-x-1.5 uppercase tracking-wider font-semibold hover:text-[#0F172A] dark:hover:text-white transition-colors"
                      >
                        <span className="m3-label-medium">Stage &amp; Status</span>
                        {sortField === 'stage' ? (
                          sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" /> : <ArrowDown className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-[#475569] opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  )}

                  {visibleColumns.rating && (
                    <th
                      aria-sort={sortField === 'rating' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="px-4 py-3.5 min-w-[130px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort('rating')}
                        className="flex items-center space-x-1.5 uppercase tracking-wider font-semibold hover:text-[#0F172A] dark:hover:text-white transition-colors"
                      >
                        <span className="m3-label-medium">Priority</span>
                        {sortField === 'rating' ? (
                          sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" /> : <ArrowDown className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-[#475569] opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  )}

                  {visibleColumns.assignee && (
                    <th
                      aria-sort={sortField === 'assignee' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="px-4 py-3.5 min-w-[160px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort('assignee')}
                        className="flex items-center space-x-1.5 uppercase tracking-wider font-semibold hover:text-[#0F172A] dark:hover:text-white transition-colors"
                      >
                        <span className="m3-label-medium">Owner</span>
                        {sortField === 'assignee' ? (
                          sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" /> : <ArrowDown className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-[#475569] opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  )}

                  {visibleColumns.source && (
                    <th
                      aria-sort={sortField === 'source' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="px-4 py-3.5 min-w-[120px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort('source')}
                        className="flex items-center space-x-1.5 uppercase tracking-wider font-semibold hover:text-[#0F172A] dark:hover:text-white transition-colors"
                      >
                        <span className="m3-label-medium">Source</span>
                        {sortField === 'source' ? (
                          sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" /> : <ArrowDown className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-[#475569] opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  )}

                  {visibleColumns.createdOn && (
                    <th
                      aria-sort={sortField === 'createdDate' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="px-4 py-3.5 min-w-[110px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort('createdDate')}
                        className="flex items-center space-x-1.5 uppercase tracking-wider font-semibold hover:text-[#0F172A] dark:hover:text-white transition-colors"
                      >
                        <span className="m3-label-medium">Created</span>
                        {sortField === 'createdDate' ? (
                          sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" /> : <ArrowDown className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-[#475569] opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  )}

                  {visibleColumns.phone && (
                    <th className="px-4 py-3.5 min-w-[130px] m3-label-medium">Phone</th>
                  )}

                  {visibleColumns.company && (
                    <th className="px-4 py-3.5 min-w-[160px] m3-label-medium">Company</th>
                  )}

                  {visibleColumns.value && (
                    <th
                      aria-sort={sortField === 'value' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="px-4 py-3.5 min-w-[120px]"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort('value')}
                        className="flex items-center space-x-1.5 uppercase tracking-wider font-semibold hover:text-[#0F172A] dark:hover:text-white transition-colors"
                      >
                        <span className="m3-label-medium">Value</span>
                        {sortField === 'value' ? (
                          sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" /> : <ArrowDown className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                        ) : (
                          <ArrowUpDown className="w-3.5 h-3.5 text-[#475569] opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    </th>
                  )}

                  <th className="w-28 px-4 py-3.5 text-right m3-label-medium">Actions</th>
                </tr>
              </thead>

              {/* Table Body */}
              <tbody className="divide-y divide-[#E2E8F0]/30 dark:divide-[#475569]/30 text-xs">
                {currentLeads.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-16 text-center text-[#475569]">
                      <p className="font-medium text-sm">No leads match your current search or filters.</p>
                      <button
                        type="button"
                        onClick={handleResetAllFilters}
                        className="mt-2 text-xs font-semibold text-[#00695C] dark:text-[#80D5C4] hover:underline"
                      >
                        Reset filters
                      </button>
                    </td>
                  </tr>
                ) : (
                  currentLeads.map((lead) => {
                    const isSelected = selectedIds.has(lead.id);
                    const val = Number(lead.value) || 0;
                    const formattedValue = val >= 100000 ? `₹ ${(val / 100000).toFixed(1)} L` : `₹ ${val.toLocaleString('en-IN')}`;
                    const rating = (lead.customFields?.rating as number) ?? (lead as any).rating ?? 0;
                    const assignee = lead.assignedRepName || (lead as any).assignee || 'Unassigned';
                    const company = lead.industry || (lead as any).companyOrProject;
                    const dateFormatted = lead.createdDate
                      ? new Date(lead.createdDate).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })
                      : '—';

                    return (
                      <tr
                        key={lead.id}
                        onClick={() => onSelectLead?.(lead)}
                        className={`group cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#CCE8E1]/35 dark:bg-[#004F46]/30 ring-1 ring-inset ring-[#00695C]/40'
                            : 'hover:bg-[#F1F5F4]/60 dark:hover:bg-[#161A19]/70'
                        }`}
                      >
                        {/* Checkbox */}
                        <td
                          className="px-3 py-3 text-center"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleRow(lead.id);
                          }}
                        >
                          <button type="button" aria-label={`Select lead ${lead.name}`} className="w-10 h-10 rounded-full inline-flex items-center justify-center text-[#475569] hover:text-[#0F172A]">
                            {isSelected ? (
                              <CheckSquare className="w-5 h-5 text-[#00695C] dark:text-[#80D5C4]" />
                            ) : (
                              <Square className="w-5 h-5 text-[#E2E8F0] dark:text-[#475569]" />
                            )}
                          </button>
                        </td>

                        {/* Name */}
                        {visibleColumns.name && (
                          <td className="px-4 py-3.5 text-[#0F172A] dark:text-[#F1F5F9]">
                            <div className="flex flex-col">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectLead?.(lead);
                                }}
                                className="text-left font-semibold text-sm tracking-tight text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#00695C] dark:hover:text-[#80D5C4] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00695C] rounded"
                              >
                                {lead.name}
                              </button>
                              <span className="text-xs text-[#475569] dark:text-[#94A3B8] font-normal font-mono mt-0.5">
                                {lead.phone} {company ? `• ${company}` : ''}
                              </span>
                            </div>
                          </td>
                        )}

                        {/* Status */}
                        {visibleColumns.status && (
                          <td className="px-4 py-3.5">
                            <div className="flex flex-col space-y-1 items-start">
                              <StatusPill status={lead.stage} />
                              {lead.fatigueStatus === 'capped' && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#FFDAD6] text-[#410002]">
                                  🛑 Capped (3/3)
                                </span>
                              )}
                              {(lead.fatigueStatus === 'near_cap' || (lead.fatigueStatus as any) === 'at_risk') && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
                                  ⚠️ Near Cap (2/3)
                                </span>
                              )}
                              {lead.preferences?.preferredChannel === 'WhatsApp' && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#CCE8E1] text-[#00201B]">
                                  💬 WA Only
                                </span>
                              )}
                              {lead.preferences?.isPaused30Days && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-orange-100 text-orange-900">
                                  ⏸️ Paused 30d
                                </span>
                              )}
                            </div>
                          </td>
                        )}

                        {/* Rating */}
                        {visibleColumns.rating && (
                          <td className="px-4 py-3.5">
                            <div
                              className="flex items-center space-x-1"
                              title={`Rating: ${rating}/5 stars. Click to toggle.`}
                            >
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  type="button"
                                  aria-label={`Set rating to ${star} stars`}
                                  onClick={(e) => handleRatingClick(e, lead, star)}
                                  className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[#DAE5E1] dark:hover:bg-[#1E293B] transition-colors"
                                >
                                  <Star
                                    className={`w-4 h-4 ${
                                      star <= rating
                                        ? 'text-amber-500 fill-amber-500'
                                        : 'text-[#E2E8F0] dark:text-[#475569]'
                                    }`}
                                  />
                                </button>
                              ))}
                            </div>
                          </td>
                        )}

                        {/* Assignee */}
                        {visibleColumns.assignee && (
                          <td className="px-4 py-3.5">
                            <div className="flex items-center space-x-2.5 min-w-0">
                              <AvatarBadge name={assignee} size="sm" />
                              <span className="text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                                {assignee}
                              </span>
                            </div>
                          </td>
                        )}

                        {/* Source */}
                        {visibleColumns.source && (
                          <td className="px-4 py-3.5 text-[#475569] dark:text-[#94A3B8]">
                            <span className="inline-flex items-center px-2 py-1 rounded-full bg-[#F1F5F4] dark:bg-[#161A19] text-[11px] font-medium">
                              {lead.source}
                            </span>
                          </td>
                        )}

                        {/* Created Date */}
                        {visibleColumns.createdOn && (
                          <td className="px-4 py-3.5 text-[#475569] dark:text-[#94A3B8] font-mono text-[11px]">
                            {dateFormatted}
                          </td>
                        )}

                        {/* Phone */}
                        {visibleColumns.phone && (
                          <td className="px-4 py-3.5 font-mono text-[#0F172A] dark:text-[#F1F5F9]">
                            {lead.phone}
                          </td>
                        )}

                        {/* Company */}
                        {visibleColumns.company && (
                          <td className="px-4 py-3.5 text-[#475569] dark:text-[#94A3B8] truncate max-w-[180px]">
                            {company || '—'}
                          </td>
                        )}

                        {/* Value */}
                        {visibleColumns.value && (
                          <td className="px-4 py-3.5 font-mono font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                            {formattedValue}
                          </td>
                        )}

                        {/* Actions */}
                        <td className="px-4 py-3.5 text-right">
                          <div
                            className="flex items-center justify-end space-x-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {/* View Detail Trigger */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectLead?.(lead);
                              }}
                              aria-label={`View details for ${lead.name}`}
                              title="Inspect lead record & timeline"
                              className="px-2.5 py-1 rounded-lg flex items-center space-x-1 text-xs font-medium text-[#00695C] dark:text-[#80D5C4] hover:bg-[#CCE8E1]/50 dark:hover:bg-[#004F46]/50 transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>

                            {/* Call Button */}
                            {(() => {
                              const isBlocked =
                                lead.fatigueStatus === 'capped' ||
                                lead.preferences?.preferredChannel === 'WhatsApp' ||
                                lead.preferences?.isOptedOut;

                              return (
                                <button
                                  type="button"
                                  disabled={isBlocked}
                                  onClick={() => onInitiateCall?.(lead)}
                                  aria-label={`Call ${lead.name}`}
                                  title={
                                    isBlocked
                                      ? 'Calling restricted by frequency policy'
                                      : `Start instant outbound dial to ${lead.name}`
                                  }
                                  className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                                    isBlocked
                                      ? 'text-[#E2E8F0] dark:text-[#475569] cursor-not-allowed'
                                      : 'text-[#00695C] dark:text-[#80D5C4] hover:bg-[#CCE8E1] dark:hover:bg-[#005046]'
                                  }`}
                                >
                                  <Phone className="w-4 h-4" />
                                </button>
                              );
                            })()}

                            {/* WhatsApp Button */}
                            <button
                              type="button"
                              onClick={() => onOpenChat?.(lead)}
                              aria-label={`Chat with ${lead.name}`}
                              title={`Open WhatsApp console for ${lead.name}`}
                              className="w-8 h-8 rounded-full flex items-center justify-center text-[#00695C] dark:text-[#80D5C4] hover:bg-[#CCE8E1] dark:hover:bg-[#005046] transition-colors"
                            >
                              <MessageSquare className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Pagination Footer */}
      {!isLoading && leads.length > 0 && (
        <div className="bg-[#F8FAF9] dark:bg-[#111514] border-t border-[#E2E8F0]/40 dark:border-[#334155]/40 px-3 sm:px-4 py-2 sm:py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center space-x-2 text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
            <span>Page {currentPage} of {totalPages}</span>
            <span className="hidden sm:inline">•</span>
            <span className="hidden sm:inline">{pageSize} rows per page</span>
          </div>

          <div className="flex items-center space-x-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                currentPage <= 1
                  ? 'text-[#E2E8F0] dark:text-[#475569] cursor-not-allowed'
                  : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#161A19]'
              }`}
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>

            {Array.from({ length: totalPages }).map((_, idx) => {
              const p = idx + 1;
              if (totalPages > 5 && Math.abs(p - currentPage) > 2 && p !== 1 && p !== totalPages) {
                return null;
              }
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setCurrentPage(p)}
                  aria-label={`Page ${p}`}
                  aria-current={currentPage === p ? 'page' : undefined}
                  className={`w-8 h-8 rounded-full text-xs font-medium transition-all ${
                    currentPage === p
                      ? 'bg-[#00695C] text-white shadow-xs'
                      : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#161A19]'
                  }`}
                >
                  {p}
                </button>
              );
            })}

            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                currentPage >= totalPages
                  ? 'text-[#E2E8F0] dark:text-[#475569] cursor-not-allowed'
                  : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#161A19]'
              }`}
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Filter Sheet */}
      <MobileFilterSheet
        isOpen={isMobileFilterOpen}
        onClose={() => setIsMobileFilterOpen(false)}
        stageFilter={stageFilter}
        assigneeFilter={assigneeFilter}
        sourceFilter={sourceFilter}
        complianceFilter={complianceFilter}
        dateFilter={dateFilter}
        availableSources={availableSources}
        teamMembers={teamMembers}
        onStageChange={(val) => {
          setStageFilter(val);
          setCurrentPage(1);
        }}
        onAssigneeChange={(val) => {
          setAssigneeFilter(val);
          setCurrentPage(1);
        }}
        onSourceChange={(val) => {
          setSourceFilter(val);
          setCurrentPage(1);
        }}
        onComplianceChange={(val) => {
          setComplianceFilter(val as any);
          setCurrentPage(1);
        }}
        onDateChange={(val) => {
          setDateFilter(val);
          setCurrentPage(1);
        }}
        onResetAll={handleResetAllFilters}
        activeFilterCount={activeFilterCount}
      />

      {/* Bulk Edit Modal */}
      {isBulkEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div
            ref={bulkEditTrapRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-edit-title"
            className="bg-[#F8FAF9] dark:bg-[#161A19] rounded-3xl p-5 sm:p-6 max-w-md w-full max-h-[90dvh] overflow-y-auto border border-[#E2E8F0]/60 dark:border-[#334155]/60 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E2E8F0]/30">
              <h3 id="bulk-edit-title" className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-2 m3-title-medium">
                <Edit3 className="w-5 h-5 text-[#00695C] dark:text-[#80D5C4]" />
                <span>Bulk Update {selectedIds.size} Leads</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsBulkEditOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#475569] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 pt-1">
              {bulkEditError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{bulkEditError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#475569] dark:text-[#94A3B8] mb-1.5 uppercase tracking-wider">
                  Update Lead Stage
                </label>
                <MaterialDropdown
                  id="bulk-edit-stage"
                  value={bulkStatus}
                  onChange={(val) => setBulkStatus(val)}
                  variant="form"
                  options={[
                    { value: '', label: 'Leave Unchanged' },
                    ...effectiveStageOptions,
                  ]}
                />
              </div>

              {canReassignLeads && (
                <div>
                  <label className="block text-xs font-medium text-[#475569] dark:text-[#94A3B8] mb-1.5 uppercase tracking-wider">
                    Reassign Lead Owner
                  </label>
                  <MaterialDropdown
                    id="bulk-edit-assignee"
                    value={bulkAssignee}
                    onChange={(val) => setBulkAssignee(val)}
                    variant="form"
                    options={[
                      { value: '', label: 'Leave Unchanged' },
                      ...teamMembers.map((m) => ({ value: m.name, label: m.name })),
                    ]}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#475569] dark:text-[#94A3B8] mb-1.5 uppercase tracking-wider">
                  Update Priority Stars
                </label>
                <div className="flex items-center space-x-2 pt-1 opacity-50" aria-disabled="true">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      disabled
                      aria-label={`Priority star ${star} (unsupported in bulk edit)`}
                      className="w-9 h-9 rounded-full flex items-center justify-center cursor-not-allowed"
                    >
                      <Star className="w-6 h-6 text-[#CBD5E1] dark:text-[#475569]" aria-hidden="true" />
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                  Bulk priority rating is not supported yet. Update stars individually from the table or lead profile.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-4 border-t border-[#E2E8F0]/30">
              <button
                type="button"
                onClick={() => setIsBulkEditOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-full text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBulkSubmitting || (!bulkStatus && !bulkAssignee)}
                onClick={handleApplyBulkEdit}
                className="px-5 py-2 text-xs font-semibold rounded-full bg-[#00695C] text-white hover:bg-[#005449] shadow-xs disabled:opacity-50"
              >
                {isBulkSubmitting ? 'Applying...' : 'Apply Updates'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audited Server Export Dialog */}
      {exportDialog.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && exportDialog.phase !== 'processing') {
              setExportDialog((prev) => ({ ...prev, open: false }));
            }
          }}
        >
          <div
            ref={exportDialogTrapRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-dialog-title"
            className="bg-[#F8FAF9] dark:bg-[#161A19] rounded-3xl p-5 sm:p-6 max-w-md w-full border border-[#CBD5E1] dark:border-[#334155] shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#CBD5E1]/60 dark:border-[#334155]">
              <h3 id="export-dialog-title" className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-2 m3-title-medium">
                <Download className="w-5 h-5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                <span>
                  {exportDialog.phase === 'confirm'
                    ? 'Confirm Audited Export'
                    : exportDialog.phase === 'processing'
                    ? 'Processing Export Request'
                    : exportDialog.phase === 'error'
                    ? 'Export Request Failed'
                    : 'Export Request Status'}
                </span>
              </h3>
              {exportDialog.phase !== 'processing' && (
                <button
                  type="button"
                  aria-label="Close export dialog"
                  onClick={() => setExportDialog((prev) => ({ ...prev, open: false }))}
                  className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center text-[#475569] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div
              className={`p-3.5 rounded-2xl border text-xs leading-relaxed flex items-start gap-2.5 ${
                exportDialog.phase === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : exportDialog.phase === 'done' && exportDialog.deliverySupported === false
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  : exportDialog.phase === 'done'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-white dark:bg-[#101513] border-[#CBD5E1]/80 dark:border-[#334155] text-[#334155] dark:text-[#CBD5E1]'
              }`}
            >
              {exportDialog.phase === 'processing' ? (
                <div className="w-4 h-4 border-2 border-[#00695C] border-t-transparent rounded-full animate-spin shrink-0 mt-0.5" />
              ) : exportDialog.phase === 'error' || exportDialog.deliverySupported === false ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : exportDialog.phase === 'done' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : null}
              <div className="space-y-1">
                <p>{exportDialog.message}</p>
                {exportDialog.jobId && (
                  <p className="font-mono text-[11px] opacity-80">Job ID: {exportDialog.jobId}</p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-[#CBD5E1]/60 dark:border-[#334155]">
              {exportDialog.phase === 'confirm' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setExportDialog((prev) => ({ ...prev, open: false }))}
                    className="min-h-[40px] px-4 py-2 text-xs font-medium rounded-full text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void executeServerExport(true)}
                    className="min-h-[40px] px-5 py-2 text-xs font-semibold rounded-full bg-[#00695C] text-white hover:bg-[#005449] shadow-xs"
                  >
                    Confirm &amp; Request Export
                  </button>
                </>
              ) : exportDialog.phase !== 'processing' ? (
                <button
                  type="button"
                  onClick={() => setExportDialog((prev) => ({ ...prev, open: false }))}
                  className="min-h-[40px] px-5 py-2 text-xs font-semibold rounded-full bg-[#00695C] text-white hover:bg-[#005449] shadow-xs"
                >
                  Close
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Bulk Messaging Availability Modal */}
      {isBulkWacaOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsBulkWacaOpen(false);
          }}
        >
          <div
            ref={bulkWacaTrapRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-waca-title"
            className="bg-[#F8FAF9] dark:bg-[#161A19] rounded-3xl p-5 sm:p-6 max-w-md w-full max-h-[90dvh] overflow-y-auto border border-[#CBD5E1] dark:border-[#334155] shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#CBD5E1]/60 dark:border-[#334155]">
              <h3 id="bulk-waca-title" className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-2 m3-title-medium">
                <MessageSquare className="w-5 h-5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                <span>Bulk Messaging Not Enabled</span>
              </h3>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setIsBulkWacaOpen(false)}
                className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-[#475569] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FEF3C7] dark:bg-[#451A03]/60 border border-[#B45309]/30 text-xs text-[#78350F] dark:text-[#FEF3C7] space-y-1.5">
              <p className="font-semibold">
                Bulk WhatsApp Cloud API broadcasts are not connected in this workspace.
              </p>
              <p className="leading-relaxed">
                You selected <span className="font-semibold">{selectedIds.size}</span> lead{selectedIds.size === 1 ? '' : 's'}. To keep compliance checks and consent history accurate, send messages individually from the Messages workspace.
              </p>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-[#CBD5E1]/60 dark:border-[#334155]">
              <button
                type="button"
                onClick={() => setIsBulkWacaOpen(false)}
                className="min-h-[40px] px-4 py-2 text-xs font-medium rounded-full text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
              >
                Close
              </button>
              {onOpenChat && selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleOpenSelectedChat}
                  className="min-h-[40px] px-5 py-2 text-xs font-semibold rounded-full bg-[#00695C] text-white hover:bg-[#005449] shadow-xs flex items-center space-x-1.5"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open 1-to-1 Messages</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
