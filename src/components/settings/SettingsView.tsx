import React, { useState, useEffect } from 'react';
import { MaterialDropdown } from '../common/MaterialDropdown';
import {
  Settings,
  Shield,
  Database,
  FileText,
  UserPlus,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Download,
  Calendar,
  Lock,
  Search,
  HardDrive,
  Users,
  Zap,
  Layers,
  Sliders,
  Plus,
  Trash2,
  Save,
  Check,
  Sun,
  Moon,
  Info,
  ShieldAlert,
  Key,
  ArrowUp,
  ArrowDown
} from 'lucide-react';
import {
  User,
  AuditLog,
  UserRole,
  CustomField,
  RolePermission,
  PipelineStageConfig,
  LeadStage,
  ViewScope,
  Action,
  Team
} from '../../types';
import { api } from '../../services/api';
import { sessionSnapshot } from '../../services/browserSession';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { useTheme, type UiDensity } from '../../context/ThemeContext';
import { AccountSecurity } from '../auth/AccountSecurity';

interface SettingsViewProps {
  onDataReset: () => void;
  onSettingsUpdated?: () => void;
}

const ALL_AVAILABLE_ACTIONS: { id: Action; label: string; short: string; description: string }[] = [
  { id: 'VIEW', label: 'View customer records', short: 'View records', description: 'Read lead records within the role data scope' },
  { id: 'EDIT', label: 'Edit customer details', short: 'Edit records', description: 'Update stages, follow-ups, notes, and record details' },
  { id: 'REASSIGN', label: 'Transfer customer ownership', short: 'Reassign', description: 'Transfer lead ownership to another sales rep' },
  { id: 'EXPORT', label: 'Export customer data', short: 'Export', description: 'Export lead datasets to CSV or JSON formats' },
  { id: 'DELETE', label: 'Delete customer records', short: 'Delete', description: 'Permanently remove lead records' },
  { id: 'MANAGE_USERS', label: 'Manage employee accounts', short: 'Users', description: 'Provision and manage employee accounts and team assignments' },
  { id: 'MANAGE_POLICY', label: 'Configure workspace policies', short: 'Policies', description: 'Configure role permissions, pipeline stages, and custom fields' },
  { id: 'financial:edit', label: 'Delegate financial loan enquiry editing', short: 'Financial enquiries', description: 'Owner-only delegation for protected enquiry amounts and terms; Owner has scoped authority by default and callers cannot receive this access' },
  { id: 'MANAGE_COMPLIANCE_RULES', label: 'Manage outreach governance', short: 'Compliance', description: 'Configure calling frequency caps and quiet hours' },
];

const ROLE_BUSINESS_LABELS: Record<string, { title: string; subtitle: string }> = {
  owner: { title: 'Owner', subtitle: 'Company-wide executive & financial authority' },
  cto: { title: 'CTO', subtitle: 'Technical architecture & workspace governance' },
  it: { title: 'IT Admin', subtitle: 'User provisioning & operational support' },
  tl_head: { title: 'Manager', subtitle: 'Cross-team sales operations & capacity' },
  tl: { title: 'Team Leader', subtitle: 'Team coaching & daily execution' },
  telecaller: { title: 'Telecaller', subtitle: 'Personal outreach & follow-up queue' },
};

const SCOPE_BUSINESS_LABELS: Record<string, string> = {
  SELF: 'Own Records',
  TEAM: 'Own Team',
  ALL_TEAMS: 'Managed Teams',
  SYSTEM: 'Technical Only',
  COMPANY: 'Whole Company',
};

export const SettingsView: React.FC<SettingsViewProps> = ({ onDataReset, onSettingsUpdated }) => {
  const { currentUser, users, permissions: actorPermissions, refreshUsers, refreshPermissions, securityContext } = useAuth();
  const { hasCapability, effectiveAccess } = usePolicy();
  const { theme, setTheme, density, setDensity } = useTheme();

  const canConfigureWorkspace = hasCapability('configure');
  const canManageRoles = hasCapability('manageTenantRoles');
  const canManageUsers = hasCapability('manageUsers');
  const canViewAudit = hasCapability('viewAudit');
  const canAccessRbacTab = canManageRoles || canManageUsers;

  const getDefaultTab = (): 'automation' | 'pipeline' | 'fields' | 'rbac' | 'security' | 'audit' => {
    if (canConfigureWorkspace) return 'pipeline';
    if (canAccessRbacTab) return 'rbac';
    return 'security';
  };

  const [activeTab, setActiveTab] = useState<'automation' | 'pipeline' | 'fields' | 'rbac' | 'security' | 'audit'>(getDefaultTab);
  const [previewRole, setPreviewRole] = useState<string>('telecaller');

  // Pipeline Stages State
  const [pipelineStages, setPipelineStages] = useState<PipelineStageConfig[]>([]);
  const [newStageTitle, setNewStageTitle] = useState('');
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [isSavingPipeline, setIsSavingPipeline] = useState(false);

  // Custom Fields State
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [isSavingFields, setIsSavingFields] = useState(false);
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldType, setNewFieldType] = useState<'text' | 'number' | 'select' | 'date'>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');
  const [newFieldRequired, setNewFieldRequired] = useState(false);

  // Teams & Multi-Tier RBAC State
  const [teams, setTeams] = useState<Team[]>([]);
  const [rolePermissions, setRolePermissions] = useState<RolePermission[]>([]);
  const [isSavingRoles, setIsSavingRoles] = useState(false);

  // RBAC User Add State
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('telecaller');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserTeamId, setNewUserTeamId] = useState<string>('');
  const [newUserManagesTeams, setNewUserManagesTeams] = useState<string[]>([]);
  const [newUserPassword, setNewUserPassword] = useState('');

  // Backups State
  // Audit Logs State
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditFilter, setAuditFilter] = useState('');

  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 3000);
  };

  const canFetchTenantSettings = Boolean(
    currentUser &&
      !securityContext?.mfaSetupOnly &&
      !(securityContext?.isPlatformStaff && !securityContext?.impersonating) &&
      sessionSnapshot().token
  );

  const fetchSettings = async () => {
    if (!canFetchTenantSettings) return;
    try {
      const [data, teamsData] = await Promise.all([
        api.getSettings(),
        api.getTeams().catch(() => [])
      ]);

      if (teamsData && Array.isArray(teamsData)) {
        setTeams(teamsData);
        setNewUserTeamId(prev => teamsData.some(t => t.id === prev) ? prev : (teamsData[0]?.id || ''));
        setNewUserManagesTeams(prev => prev.filter(id => teamsData.some(t => t.id === id)));
      }

      if (data) {
        if (data.pipelineStages) setPipelineStages(data.pipelineStages);
        if (data.customFields) setCustomFields(data.customFields);
        if (data.rolePermissions) setRolePermissions(data.rolePermissions);
      }
    } catch (e: any) {
      if (e?.status === 401 && !sessionSnapshot().token) return;
      console.error('Failed to load settings:', e);
    }
  };

  const fetchAuditLogs = async () => {
    if (!canFetchTenantSettings) return;
    try {
      const data = await api.getAuditLogs();
      setAuditLogs(Array.isArray(data) ? data : []);
    } catch {
      // Non-fatal if current user does not have permission to view audit logs
      setAuditLogs([]);
    }
  };

  useEffect(() => {
    if (
      (activeTab === 'pipeline' && !canConfigureWorkspace) ||
      (activeTab === 'fields' && !canConfigureWorkspace) ||
      (activeTab === 'rbac' && !canAccessRbacTab) ||
      (activeTab === 'audit' && !canViewAudit)
    ) {
      setActiveTab(getDefaultTab());
    }
  }, [activeTab, canConfigureWorkspace, canAccessRbacTab, canViewAudit]);

  useEffect(() => {
    if (!canFetchTenantSettings) return;
    fetchSettings();
    if (activeTab === 'audit' && canViewAudit) {
      fetchAuditLogs();
    }
  }, [activeTab, canFetchTenantSettings, canViewAudit]);

  // Handler: Save Custom Fields
  const handleAddCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFieldName.trim()) return;

    const newField: CustomField = {
      id: `cf_${Date.now()}`,
      name: newFieldName.trim(),
      type: newFieldType,
      required: newFieldRequired,
      options: newFieldType === 'select' ? newFieldOptions.split(',').map((o) => o.trim()).filter(Boolean) : undefined
    };

    const updated = [...customFields, newField];
    setIsSavingFields(true);
    try {
      const saved = await api.updateCustomFields(updated);
      setCustomFields(saved.customFields || updated);
      setNewFieldName('');
      setNewFieldOptions('');
      setNewFieldRequired(false);
      onSettingsUpdated?.();
      showNotification('Custom field added successfully!');
    } catch (e: any) {
      showNotification(e?.message || 'Failed to add custom field', 'error');
    } finally {
      setIsSavingFields(false);
    }
  };

  const handleDeleteCustomField = async (id: string) => {
    const updated = customFields.filter((f) => f.id !== id);
    setIsSavingFields(true);
    try {
      const saved = await api.updateCustomFields(updated);
      setCustomFields(saved.customFields || updated);
      onSettingsUpdated?.();
      showNotification('Custom field removed.');
    } catch (e: any) {
      showNotification(e?.message || 'Failed to remove custom field', 'error');
    } finally {
      setIsSavingFields(false);
    }
  };

  // RBAC Matrix Action Handlers
  const handleToggleAction = (role: string, action: Action) => {
    setRolePermissions((prev) =>
      prev.map((rp) => {
        if (rp.role === role) {
          const currentActions = rp.actions || (rp as any).permissions || [];
          const has = currentActions.includes(action);
          const nextActions = has ? currentActions.filter((a) => a !== action) : [...currentActions, action];
          return {
            ...rp,
            actions: nextActions,
            canExportData: nextActions.includes('EXPORT'),
            canManageTemplates: nextActions.includes('MANAGE_POLICY')
          };
        }
        return rp;
      })
    );
  };

  const handleToggleRequiresApproval = (role: string, action: Action) => {
    setRolePermissions((prev) =>
      prev.map((rp) => {
        if (rp.role === role) {
          const req = rp.requiresApproval || [];
          const nextReq = req.includes(action) ? req.filter((a) => a !== action) : [...req, action];
          return { ...rp, requiresApproval: nextReq };
        }
        return rp;
      })
    );
  };

  const handleChangeScope = (role: string, scope: ViewScope) => {
    setRolePermissions((prev) =>
      prev.map((rp) => {
        if (rp.role === role) {
          return {
            ...rp,
            scope,
            canViewAllLeads: scope === 'ALL_TEAMS' || scope === 'COMPANY'
          };
        }
        return rp;
      })
    );
  };

  const handleSaveRolePermissions = async () => {
    setIsSavingRoles(true);
    try {
      await api.updateRolePermissions(rolePermissions);
      await refreshPermissions();
      showNotification('Role access policies updated and applied.');
      if (canViewAudit) fetchAuditLogs();
    } catch (e: any) {
      showNotification(e.message || 'Unable to save role policies. Check delegation permissions.', 'error');
    } finally {
      setIsSavingRoles(false);
    }
  };

  // Handler: Pipeline Stages CRUD & Reordering
  const handleStageTitleChange = (stageId: LeadStage, newTitle: string) => {
    setPipelineStages((prev) =>
      prev.map((s) => (s.id === stageId ? { ...s, title: newTitle } : s))
    );
  };

  const handleAddPipelineStage = () => {
    const title = newStageTitle.trim();
    if (!title) return;
    setPipelineError(null);
    const id = title;
    if (pipelineStages.some((s) => s.id.toLowerCase() === id.toLowerCase())) {
      setPipelineError(`A pipeline stage named "${title}" already exists.`);
      return;
    }
    const nextStage: PipelineStageConfig = {
      id,
      title,
      order: pipelineStages.length + 1,
      color: 'text-teal-700 dark:text-teal-300',
      dotBg: 'bg-teal-500'
    };
    setPipelineStages((prev) => [...prev, nextStage]);
    setNewStageTitle('');
  };

  const handleMoveStage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= pipelineStages.length) return;
    setPipelineStages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy.map((s, idx) => ({ ...s, order: idx + 1 }));
    });
  };

  const handleRemoveStage = (stageId: LeadStage) => {
    if (pipelineStages.length <= 1) {
      setPipelineError('At least one pipeline stage is required.');
      return;
    }
    setPipelineError(null);
    setPipelineStages((prev) =>
      prev.filter((s) => s.id !== stageId).map((s, idx) => ({ ...s, order: idx + 1 }))
    );
  };

  const handleSavePipelineStages = async () => {
    setIsSavingPipeline(true);
    setPipelineError(null);
    try {
      const normalized = pipelineStages.map((s, idx) => ({ ...s, order: idx + 1 }));
      const saved = await api.updatePipelineStages(normalized);
      setPipelineStages(saved.pipelineStages || normalized);
      onSettingsUpdated?.();
      showNotification('Pipeline stages configuration saved!');
    } catch (e: any) {
      const msg = e?.message || 'Failed to save pipeline configuration';
      setPipelineError(msg);
      showNotification(msg, 'error');
    } finally {
      setIsSavingPipeline(false);
    }
  };

  // RBAC User Add
  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim()) return;

    try {
      const payload: any = {
        name: newUserName.trim(),
        email: newUserEmail.trim(),
        role: newUserRole,
        phone: newUserPhone.trim() || undefined,
        password: newUserPassword.trim() || undefined
      };

      if (newUserRole === 'telecaller' || newUserRole === 'tl') {
        payload.teamId = newUserTeamId;
      } else if (newUserRole === 'tl_head') {
        payload.managesTeamIds = newUserManagesTeams;
      }

      await api.createUser(payload);
      await refreshUsers();
      setIsAddingUser(false);
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPhone('');
      setNewUserPassword('');
      showNotification('New team member registered successfully with assigned scope!');
      fetchAuditLogs();
    } catch (e: any) {
      showNotification(e.message || 'Failed to register user. Check permissions.', 'error');
    }
  };

  const handleResetDefaults = async () => {
    try {
      onDataReset();
      await Promise.all([fetchAuditLogs(), fetchSettings()]);
      showNotification('Workspace settings and records refreshed from server.');
    } catch {
      showNotification('Could not refresh workspace data. Please try again.', 'error');
    }
  };

  const filteredLogs = auditLogs.filter(
    (log) =>
      ((log as any).eventType || '').toLowerCase().includes(auditFilter.toLowerCase()) ||
      (log.reason || '').toLowerCase().includes(auditFilter.toLowerCase()) ||
      (log.actorUserId || '').toLowerCase().includes(auditFilter.toLowerCase())
  );

  return (
    <div className="space-y-5">
      {/* Toast Notification */}
      {notification && (
        <div
          className={`fixed top-4 right-4 left-4 sm:left-auto max-w-sm z-50 px-4 py-2.5 rounded-xl shadow-lg border text-xs font-bold flex items-center space-x-2 animate-in fade-in slide-in-from-top-2 ${
            notification.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-300 dark:bg-rose-950 dark:text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{notification.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-center space-x-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#1E293B] text-white flex items-center justify-center font-bold shrink-0">
            <Settings className="w-5 h-5 text-teal-300" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-[#18211F] dark:text-[#F1F5F3] font-heading tracking-tight">
              System Settings &amp; CRM Configurations
            </h1>
            <p className="text-xs text-[#52605C] dark:text-[#AFBBB7]">
              Personal security preferences alongside workspace pipeline stages, custom fields, roles and permissions, and audit trail
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetDefaults}
          className="px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-[#18211F] dark:text-[#F1F5F3] bg-[#F1F5F3] dark:bg-[#202825] hover:bg-[#E7F2EF] dark:hover:bg-[#26302C] border border-[#D8E0DD] dark:border-[#34403C] transition-colors flex items-center space-x-1.5 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh Workspace Data</span>
        </button>
      </div>

      {/* Hierarchical Settings Layout: Personal vs Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)] gap-5 items-start">
        <aside
          aria-label="Settings navigation"
          className="bg-white dark:bg-[#171D1B] rounded-2xl border border-[#D8E0DD] dark:border-[#34403C] p-2.5 lg:sticky lg:top-4 shadow-xs"
        >
          <div
            role="tablist"
            aria-label="Settings sections"
            tabIndex={0}
            className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-visible no-scrollbar focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] rounded-xl"
          >
            <div className="hidden lg:block px-2.5 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#52605C] dark:text-[#AFBBB7]">
              Personal
            </div>
            <button
              id="tab-security"
              type="button"
              role="tab"
              aria-selected={activeTab === 'security'}
              onClick={() => setActiveTab('security')}
              className={`min-h-[44px] lg:min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 flex items-center space-x-2.5 text-left ${
                activeTab === 'security'
                  ? 'bg-[#E7F2EF] dark:bg-[#143731] text-[#00695C] dark:text-[#7FD1C2] font-bold'
                  : 'text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3]'
              }`}
            >
              <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Account Security</span>
            </button>

            <button
              id="tab-automation"
              type="button"
              role="tab"
              aria-selected={activeTab === 'automation'}
              onClick={() => setActiveTab('automation')}
              className={`min-h-[44px] lg:min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 flex items-center space-x-2.5 text-left ${
                activeTab === 'automation'
                  ? 'bg-[#E7F2EF] dark:bg-[#143731] text-[#00695C] dark:text-[#7FD1C2] font-bold'
                  : 'text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3]'
              }`}
            >
              <Zap className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>Display &amp; Density</span>
            </button>

            {(canConfigureWorkspace || canAccessRbacTab || canViewAudit) && (
              <div className="hidden lg:block px-2.5 pt-3 pb-1 mt-1 border-t border-[#D8E0DD]/70 dark:border-[#34403C]/70 text-[10px] font-bold uppercase tracking-wider text-[#52605C] dark:text-[#AFBBB7]">
                Workspace
              </div>
            )}

            {canConfigureWorkspace && (
              <button
                id="tab-pipeline"
                type="button"
                role="tab"
                aria-selected={activeTab === 'pipeline'}
                onClick={() => setActiveTab('pipeline')}
                className={`min-h-[44px] lg:min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 flex items-center space-x-2.5 text-left ${
                  activeTab === 'pipeline'
                    ? 'bg-[#E7F2EF] dark:bg-[#143731] text-[#00695C] dark:text-[#7FD1C2] font-bold'
                    : 'text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3]'
                }`}
              >
                <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Pipeline Stages</span>
              </button>
            )}

            {canConfigureWorkspace && (
              <button
                id="tab-fields"
                type="button"
                role="tab"
                aria-selected={activeTab === 'fields'}
                onClick={() => setActiveTab('fields')}
                className={`min-h-[44px] lg:min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 flex items-center justify-between gap-2 text-left ${
                  activeTab === 'fields'
                    ? 'bg-[#E7F2EF] dark:bg-[#143731] text-[#00695C] dark:text-[#7FD1C2] font-bold'
                    : 'text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3]'
                }`}
              >
                <span className="flex items-center space-x-2.5">
                  <Sliders className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Custom Fields</span>
                </span>
                <span className="text-[11px] font-bold tabular-nums opacity-80">{customFields.length}</span>
              </button>
            )}

            {canAccessRbacTab && (
              <button
                id="tab-rbac"
                type="button"
                role="tab"
                aria-selected={activeTab === 'rbac'}
                onClick={() => setActiveTab('rbac')}
                className={`min-h-[44px] lg:min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 flex items-center space-x-2.5 text-left ${
                  activeTab === 'rbac'
                    ? 'bg-[#E7F2EF] dark:bg-[#143731] text-[#00695C] dark:text-[#7FD1C2] font-bold'
                    : 'text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3]'
                }`}
              >
                <Shield className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>{canManageRoles ? 'Roles & Users' : 'Users & Access'}</span>
              </button>
            )}

            {canViewAudit && (
              <button
                id="tab-audit"
                type="button"
                role="tab"
                aria-selected={activeTab === 'audit'}
                onClick={() => setActiveTab('audit')}
                className={`min-h-[44px] lg:min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 flex items-center justify-between gap-2 text-left ${
                  activeTab === 'audit'
                    ? 'bg-[#E7F2EF] dark:bg-[#143731] text-[#00695C] dark:text-[#7FD1C2] font-bold'
                    : 'text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3]'
                }`}
              >
                <span className="flex items-center space-x-2.5">
                  <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Audit Trail</span>
                </span>
                <span className="text-[11px] font-bold tabular-nums opacity-80">{auditLogs.length}</span>
              </button>
            )}
          </div>
        </aside>

        <div className="min-w-0 space-y-5">

      {/* TAB 1: Lead Assignment & Theme */}
      {activeTab === 'automation' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center space-x-2">
                  <Zap className="w-4 h-4 text-slate-500" />
                  <span>Lead Assignment Mode</span>
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 max-w-xl">
                  Leads are currently assigned manually by authorized managers or self-assigned to the creating rep. Automated round-robin routing is not enabled in this release.
                </p>
              </div>

              <span className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl font-bold text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0">
                <Info className="w-4 h-4 text-slate-500 shrink-0" />
                <span>Manual Assignment Active</span>
              </span>
            </div>
          </div>

          {/* Theme & Display Appearance */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center space-x-2">
                  <Sun className="w-4 h-4 text-amber-500" />
                  <span>Appearance & Workspace Theme</span>
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-xl">
                  Choose between high-contrast crisp White Theme for bright sales floor environments or low-light Dark Theme for night calling shifts.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                id="btn-select-theme-light"
                onClick={() => {
                  setTheme('light');
                  showNotification('Switched to White Theme (Light Mode)');
                }}
                className={`p-4 rounded-xl border-2 text-left transition-all flex items-start space-x-3.5 ${
                  theme === 'light'
                    ? 'border-[#00695C] bg-emerald-50/50 dark:bg-emerald-950/20 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                }`}
              >
                <div className={`p-2.5 rounded-xl ${theme === 'light' ? 'bg-[#00695C] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                  <Sun className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">White Theme (Clean Light SaaS)</span>
                    {theme === 'light' && (
                      <span className="text-[10px] bg-[#00695C] text-white px-2 py-0.5 rounded-full font-bold">Active</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Crisp white panels, high-contrast typography, and clean borders for day shifts.
                  </p>
                </div>
              </button>

              <button
                type="button"
                id="btn-select-theme-dark"
                onClick={() => {
                  setTheme('dark');
                  showNotification('Switched to Dark Theme');
                }}
                className={`p-4 rounded-xl border-2 text-left transition-all flex items-start space-x-3.5 ${
                  theme === 'dark'
                    ? 'border-[#00695C] bg-emerald-50/50 dark:bg-emerald-950/20 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                }`}
              >
                <div className={`p-2.5 rounded-xl ${theme === 'dark' ? 'bg-[#00695C] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                  <Moon className="w-5 h-5 text-sky-400" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">Dark Theme (Night Calling)</span>
                    {theme === 'dark' && (
                      <span className="text-[10px] bg-[#00695C] text-white px-2 py-0.5 rounded-full font-bold">Active</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Low-contrast navy & slate palette to reduce eye fatigue during late shifts.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Interface Density Preference (DPC-UXR-018) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center space-x-2">
                  <Sliders className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                  <span>Interface density</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xl">
                  Adjust spacing, navigation scale, and table density for desktop screens without browser zoom. Mobile touch targets remain comfortable in all modes.
                </p>
              </div>
            </div>

            <div
              role="radiogroup"
              aria-label="Interface density"
              className="grid grid-cols-1 md:grid-cols-3 gap-3.5"
            >
              {(
                [
                  {
                    id: 'compact' as UiDensity,
                    label: 'Compact',
                    badge: 'Default on desktop',
                    description: 'Maximum information visibility for high-velocity sales operations.',
                  },
                  {
                    id: 'comfortable' as UiDensity,
                    label: 'Comfortable',
                    badge: 'Balanced',
                    description: 'Balanced spacing between enterprise density and visual breathing room.',
                  },
                  {
                    id: 'spacious' as UiDensity,
                    label: 'Spacious',
                    badge: 'Relaxed',
                    description: 'Larger controls, taller rows, and generous panel whitespace.',
                  },
                ]
              ).map((option) => {
                const isSelected = density === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    id={`btn-select-density-${option.id}`}
                    onClick={() => {
                      setDensity(option.id);
                      showNotification(`Interface density set to ${option.label}`);
                    }}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all flex flex-col justify-between gap-1.5 ${
                      isSelected
                        ? 'border-[#00695C] bg-emerald-50/50 dark:bg-emerald-950/20 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                        {option.label}
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-bold whitespace-nowrap ${
                          isSelected
                            ? 'bg-[#00695C] text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {isSelected ? 'Active' : option.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {option.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Pipeline Stages Configuration */}
      {activeTab === 'pipeline' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Custom Pipeline Stages
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Add, rename, reorder, or remove stages to match your lending or sales workflow. Stages containing active leads cannot be deleted until leads are moved.
                </p>
              </div>

              <button
                id="btn-save-pipeline-stages"
                onClick={handleSavePipelineStages}
                disabled={isSavingPipeline}
                className="flex items-center space-x-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-[#1E293B] text-white hover:bg-[#162A45] text-xs font-bold transition-all shadow-xs whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isSavingPipeline ? 'Saving...' : 'Save Stages'}</span>
              </button>
            </div>

            {pipelineError && (
              <div role="alert" className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center space-x-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                <span>{pipelineError}</span>
              </div>
            )}

            {/* Add New Stage Input */}
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <input
                type="text"
                aria-label="New pipeline stage name"
                value={newStageTitle}
                onChange={(e) => setNewStageTitle(e.target.value)}
                placeholder="New stage name (e.g. KYC Verification, Sanctioned)"
                className="flex-1 min-w-[200px] min-h-[40px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00695C]"
              />
              <button
                type="button"
                onClick={handleAddPipelineStage}
                disabled={!newStageTitle.trim()}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#00695C] hover:bg-[#004D40] text-white text-xs font-bold disabled:opacity-50 flex items-center space-x-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Stage</span>
              </button>
            </div>

            <div className="space-y-3">
              {pipelineStages.map((stage, idx) => (
                <div
                  key={stage.id}
                  className="flex items-center space-x-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                >
                  <span className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono text-xs flex items-center justify-center font-bold shrink-0">
                    {idx + 1}
                  </span>
                  <div className={`w-3 h-3 rounded-full shrink-0 ${stage.dotBg?.startsWith('bg-') ? stage.dotBg : 'bg-teal-500'}`}></div>
                  <div className="flex-1 min-w-0">
                    <label
                      htmlFor={`settings-stage-title-${stage.id}`}
                      className="text-[11px] font-mono text-slate-600 dark:text-slate-300 uppercase tracking-wider block"
                    >
                      ID: {stage.id}
                    </label>
                    <input
                      id={`settings-stage-title-${stage.id}`}
                      type="text"
                      aria-label={`Pipeline stage ${idx + 1} label (${stage.id})`}
                      value={stage.title}
                      onChange={(e) => handleStageTitleChange(stage.id, e.target.value)}
                      className="w-full mt-0.5 px-2.5 py-2 sm:py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-base sm:text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#00695C]"
                    />
                  </div>
                  <div className="flex items-center space-x-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMoveStage(idx, -1)}
                      disabled={idx === 0}
                      aria-label={`Move stage ${stage.title} up`}
                      title="Move up"
                      className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveStage(idx, 1)}
                      disabled={idx === pipelineStages.length - 1}
                      aria-label={`Move stage ${stage.title} down`}
                      title="Move down"
                      className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveStage(stage.id)}
                      aria-label={`Remove stage ${stage.title}`}
                      title="Remove stage"
                      className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Custom Fields */}
      {activeTab === 'fields' && (
        <div className="space-y-5">
          {/* Add Custom Field Form */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-1">
              Add Industry-Specific Custom Field
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Capture tailored information for Real Estate (Flat type, Carpet area), Lending (CIBIL score, Salary), Education (Course, Batch), or Insurance (Vehicle No).
            </p>

            <form onSubmit={handleAddCustomField} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Field Label (e.g. CIBIL Score, BHK Type)"
                required
                value={newFieldName}
                onChange={(e) => setNewFieldName(e.target.value)}
                className="min-h-[42px] sm:min-h-[38px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs"
              />
              <MaterialDropdown
                value={newFieldType}
                onChange={(val) => setNewFieldType(val as any)}
                variant="form"
                options={[
                  { value: 'text', label: 'Text' },
                  { value: 'number', label: 'Number' },
                  { value: 'select', label: 'Dropdown Select' },
                  { value: 'date', label: 'Date' },
                ]}
              />
              {newFieldType === 'select' ? (
                <input
                  type="text"
                  placeholder="Options comma-separated (e.g. 1 BHK, 2 BHK, 3 BHK)"
                  value={newFieldOptions}
                  onChange={(e) => setNewFieldOptions(e.target.value)}
                  className="min-h-[42px] sm:min-h-[38px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs"
                />
              ) : (
                <label className="flex items-center space-x-2 text-xs text-slate-600 dark:text-slate-300 min-h-[40px]">
                  <input
                    type="checkbox"
                    checked={newFieldRequired}
                    onChange={(e) => setNewFieldRequired(e.target.checked)}
                    className="rounded text-[#00695C]"
                  />
                  <span>Required on Lead Creation</span>
                </label>
              )}
              <button
                type="submit"
                disabled={isSavingFields || !newFieldName.trim()}
                className="min-h-[42px] sm:min-h-[38px] flex items-center justify-center space-x-1.5 px-3 py-1.5 bg-[#00695C] hover:bg-[#235849] disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Field</span>
              </button>
            </form>
          </div>

          {/* List of Custom Fields */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Active Custom Fields ({customFields.length})
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {customFields.map((field) => (
                <div key={field.id} className="p-4 flex items-center justify-between hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{field.name}</span>
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {field.type}
                      </span>
                      {field.required && (
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-rose-50 text-rose-600 border border-rose-200">
                          Required
                        </span>
                      )}
                    </div>
                    {field.options && field.options.length > 0 && (
                      <p className="text-[11px] text-slate-500 mt-1">
                        Options: {field.options.join(' • ')}
                      </p>
                    )}
                  </div>

                  <button
                    onClick={() => handleDeleteCustomField(field.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition-colors"
                    title="Delete field"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}

              {customFields.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-400">
                  No custom fields configured yet. Add your first field above!
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: RBAC & Team Management */}
      {activeTab === 'rbac' && (
        <div className="space-y-6">
          {canManageRoles && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center space-x-2">
                    <Shield className="w-4 h-4 text-emerald-600" />
                    <span>Role Access &amp; Least-Privilege Policy</span>
                  </h3>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {effectiveAccess?.policySource === 'tenant_override' ? 'Tenant Override Active' : 'Default Policy'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Enforced server-side across all 6 workspace roles. Changes take effect across navigation, routes, and APIs immediately after saving.
                </p>
              </div>

              <button
                id="btn-save-role-permissions"
                onClick={handleSaveRolePermissions}
                disabled={isSavingRoles}
                className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-[#1E293B] text-white hover:bg-[#162A45] text-xs font-bold transition-all shadow-xs self-start sm:self-auto"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingRoles ? 'Saving...' : 'Save Access Policies'}</span>
              </button>
            </div>

            {currentUser?.role !== 'owner' && (
              <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 flex items-start space-x-2">
                <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Delegation Ceiling Active:</span> Only the Owner can modify Owner policies or grant permissions that your role does not hold.
                </div>
              </div>
            )}

            {/* Honest Approval Disclosure */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 flex items-start space-x-2">
              <Info className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-slate-800 dark:text-slate-100">High-Impact Controls:</span> Actions marked as confirmation-gated require explicit re-confirmation and create an immutable audit log entry. Multi-person dual-control approval queues are not enabled in this release.
              </div>
            </div>

            {/* Scope Legend */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200/80 dark:border-slate-700/80 text-[11px]">
              <div className="flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                <span className="font-bold text-emerald-800 dark:text-emerald-300">Own Records:</span>
                <span className="text-slate-500">Assigned only</span>
              </div>
              <div className="flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                <span className="font-bold text-blue-800 dark:text-blue-300">Own Team:</span>
                <span className="text-slate-500">Branch team</span>
              </div>
              <div className="flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                <span className="font-bold text-amber-800 dark:text-amber-300">Managed Teams:</span>
                <span className="text-slate-500">Supervised teams</span>
              </div>
              <div className="flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded-full bg-cyan-500 shrink-0" />
                <span className="font-bold text-cyan-800 dark:text-cyan-300">Technical Only:</span>
                <span className="text-slate-500">No commercial PII</span>
              </div>
              <div className="flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded-full bg-purple-500 shrink-0" />
                <span className="font-bold text-purple-800 dark:text-purple-300">Whole Company:</span>
                <span className="text-slate-500">All tenant data</span>
              </div>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Role permissions matrix table"
              className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
            >
              <table className="w-full min-w-[760px] text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-700">
                    <th className="p-3 w-48">Workspace Role</th>
                    <th className="p-3 w-40">Data Scope</th>
                    <th className="p-3">Allowed Actions</th>
                    <th className="p-3 w-44">High-Impact Guard</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rolePermissions.map((rp) => {
                    const meta = ROLE_BUSINESS_LABELS[rp.role] || { title: rp.role, subtitle: 'Workspace role' };
                    const isOwnerRowLocked = rp.role === 'owner' && currentUser?.role !== 'owner';
                    const actorHeldActions = new Set(actorPermissions?.actions || []);

                    const scopeBadgeColor =
                      rp.scope === 'COMPANY' ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800' :
                      rp.scope === 'SYSTEM' ? 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800' :
                      rp.scope === 'ALL_TEAMS' ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800' :
                      rp.scope === 'TEAM' ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800' :
                      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';

                    return (
                      <tr key={rp.role} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-top">
                        <td className="p-3 font-medium">
                          <div className="flex items-center space-x-2">
                            <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                              {meta.title}
                            </span>
                            {isOwnerRowLocked && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700">
                                Protected
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-normal mt-0.5">
                            {meta.subtitle}
                          </div>
                        </td>

                        <td className="p-3">
                          {isOwnerRowLocked ? (
                            <span className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-bold border ${scopeBadgeColor}`}>
                              {SCOPE_BUSINESS_LABELS[rp.scope] || rp.scope}
                            </span>
                          ) : (
                            <MaterialDropdown
                              value={rp.scope}
                              onChange={(val) => handleChangeScope(rp.role, val as ViewScope)}
                              variant="form"
                              triggerClassName={`px-2 py-1 rounded-md text-[11px] font-bold ${scopeBadgeColor}`}
                              options={[
                                { value: 'SELF', label: 'Own Records' },
                                { value: 'TEAM', label: 'Own Team' },
                                { value: 'ALL_TEAMS', label: 'Managed Teams' },
                                { value: 'SYSTEM', label: 'Technical Only' },
                                { value: 'COMPANY', label: 'Whole Company' },
                              ]}
                            />
                          )}
                        </td>

                        <td className="p-3">
                          <div className="flex flex-wrap gap-1.5">
                            {ALL_AVAILABLE_ACTIONS.map((act) => {
                              const currentActions = rp.actions || (rp as any).permissions || [];
                              const isPermitted = currentActions.includes(act.id);
                              const fixedFinancialGrant = act.id === 'financial:edit' && (currentUser?.role !== 'owner' || ['owner','telecaller'].includes(rp.role));
                              const blockedByCeiling =
                                fixedFinancialGrant || isOwnerRowLocked ||
                                (currentUser?.role !== 'owner' && !isPermitted && !actorHeldActions.has(act.id));
                              return (
                                <button
                                  key={act.id}
                                  type="button"
                                  disabled={blockedByCeiling}
                                  onClick={() => handleToggleAction(rp.role, act.id)}
                                  title={
                                    blockedByCeiling
                                      ? `${act.label} — Restricted by delegation ceiling`
                                      : `${act.label}: ${act.description}`
                                  }
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-all ${
                                    blockedByCeiling
                                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700 opacity-45 cursor-not-allowed'
                                      : isPermitted
                                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 opacity-75 hover:opacity-100'
                                  }`}
                                >
                                  {isPermitted ? `✓ ${act.short}` : `+ ${act.short}`}
                                </button>
                              );
                            })}
                          </div>
                        </td>

                        <td className="p-3">
                          <div className="flex flex-wrap gap-1">
                            {(rp.actions || (rp as any).permissions || []).map((actId: Action) => {
                              const isApprovalRequired = (rp.requiresApproval || []).includes(actId);
                              if (!isApprovalRequired) return null;
                              const label = ALL_AVAILABLE_ACTIONS.find((a) => a.id === actId)?.short || actId;
                              return (
                                <span
                                  key={actId}
                                  className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                                >
                                  <ShieldAlert className="w-2.5 h-2.5 text-amber-600" />
                                  <span>{label} (Re-confirm)</span>
                                </span>
                              );
                            })}
                            {(!rp.requiresApproval || rp.requiresApproval.length === 0) && (
                              <span className="text-[11px] text-slate-400">Direct execution</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Effective-Permission Preview */}
            {rolePermissions.length > 0 && (() => {
              const target = rolePermissions.find((r) => r.role === previewRole) || rolePermissions[0];
              const acts = new Set(target?.actions || []);
              const isTech = target.role === 'cto' || target.role === 'it';
              const hasCommercial = !isTech || acts.has('EDIT');
              return (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Effective Access Preview
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {rolePermissions.map((rp) => (
                        <button
                          key={rp.role}
                          type="button"
                          onClick={() => setPreviewRole(rp.role)}
                          className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                            target.role === rp.role
                              ? 'bg-[#00695C] text-white border-[#00695C]'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {ROLE_BUSINESS_LABELS[rp.role]?.title || rp.role}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Data Scope</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 block">
                        {SCOPE_BUSINESS_LABELS[target.scope] || target.scope}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Customer Contact PII</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 block">
                        {hasCommercial ? 'Visible within scope' : 'Masked / Redacted by server'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Loan Product Catalog</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 block">
                        {target.role === 'owner' || (acts.has('MANAGE_POLICY') && acts.has('EDIT'))
                          ? 'Full catalog management'
                          : 'Read-only reference'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
          )}

          {/* Team Members List */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Registered Team Personnel &amp; Credentials
                </h3>
                <p className="text-[11px] text-slate-500">Manage user personas, team assignments, and security roles</p>
              </div>

              <button
                onClick={() => setIsAddingUser(!isAddingUser)}
                className="px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold bg-[#00695C] text-white hover:bg-[#255e4e] flex items-center space-x-1.5 whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{isAddingUser ? 'Close Form' : 'Add Team Member'}</span>
              </button>
            </div>

            {isAddingUser && (
              <form onSubmit={handleAddUser} className="p-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Full Name *</label>
                    <input
                      type="text"
                      placeholder="e.g. Ramesh Patel"
                      required
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                      className="w-full min-h-[42px] sm:min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Email Address *</label>
                    <input
                      type="email"
                      placeholder="e.g. ramesh@dialpulse.in"
                      required
                      value={newUserEmail}
                      onChange={(e) => setNewUserEmail(e.target.value)}
                      className="w-full min-h-[42px] sm:min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Assigned Role *</label>
                    <MaterialDropdown
                      value={newUserRole}
                      onChange={(val) => setNewUserRole(val as UserRole)}
                      variant="form"
                      options={[
                        { value: 'telecaller', label: 'Telecaller — Own Assigned Records' },
                        { value: 'tl', label: 'Team Leader — Assigned Team' },
                        { value: 'tl_head', label: 'Manager — Managed Teams' },
                        { value: 'it', label: 'IT Administrator — Technical & User Support' },
                        { value: 'cto', label: 'CTO — Technical & Policy Governance' },
                        { value: 'owner', label: 'Owner — Whole Organization' },
                      ].filter(option => currentUser?.role === 'owner' || (currentUser?.role === 'cto' && option.value !== 'owner') || (currentUser?.role === 'it' && ['telecaller', 'tl', 'tl_head'].includes(option.value)))}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Phone Number</label>
                    <input
                      type="tel"
                      placeholder="+91 98765 43210"
                      value={newUserPhone}
                      onChange={(e) => setNewUserPhone(e.target.value)}
                      className="w-full min-h-[42px] sm:min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  {(newUserRole === 'telecaller' || newUserRole === 'tl') && (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">Branch Team Location *</label>
                      <MaterialDropdown
                        value={newUserTeamId}
                        onChange={(val) => setNewUserTeamId(val)}
                        variant="form"
                        options={teams.map(team => ({ value: team.id, label: team.name }))}
                      />
                    </div>
                  )}

                  {newUserRole === 'tl_head' && (
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">Supervised Teams *</label>
                      <div className="flex items-center space-x-4 mt-1 text-xs">
                        {teams.map(team => (
                          <label key={team.id} className="flex items-center space-x-1.5">
                            <input type="checkbox" checked={newUserManagesTeams.includes(team.id)}
                              onChange={e => setNewUserManagesTeams(prev => e.target.checked
                                ? [...new Set([...prev, team.id])] : prev.filter(id => id !== team.id))}
                              className="rounded text-[#00695C]" />
                            <span>{team.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Initial Password (Optional)</label>
                    <input
                      type="password"
                      placeholder="Min 8 characters (auto if blank)"
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                      className="w-full min-h-[42px] sm:min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs"
                    />
                  </div>

                  <div className="flex items-end space-x-2">
                    <button
                      type="submit"
                      className="flex-1 min-h-[42px] sm:min-h-[38px] py-1.5 bg-[#1E293B] text-white rounded-xl text-xs font-bold hover:bg-[#162A45] shadow-xs"
                    >
                      Register Personnel
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingUser(false)}
                      className="min-h-[42px] sm:min-h-[38px] px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div
              tabIndex={0}
              role="region"
              aria-label="Registered team personnel table"
              className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
            >
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="p-3">User / Identity</th>
                    <th className="p-3">Email & Contact</th>
                    <th className="p-3">Branch / Location</th>
                    <th className="p-3">Role & Scope</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {users.map((u) => {
                    const roleBadgeClass =
                      u.role === 'owner' ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/80 dark:text-purple-300 border-purple-300' :
                      u.role === 'cto' ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300 border-indigo-300' :
                      u.role === 'it' ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/80 dark:text-cyan-300 border-cyan-300' :
                      u.role === 'tl_head' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border-amber-300' :
                      u.role === 'tl' ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border-blue-300' :
                      'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border-emerald-300';

                    const roleDisplayName =
                      u.role === 'owner' ? 'Owner' :
                      u.role === 'cto' ? 'CTO' :
                      u.role === 'it' ? 'IT Admin' :
                      u.role === 'tl_head' ? 'Manager' :
                      u.role === 'tl' ? 'Team Leader' :
                      'Telecaller';

                    const matchedTeam = teams.find((t) => t.id === u.teamId);
                    const managedTeamNames = (u.managesTeamIds || [])
                      .map((tid) => teams.find((t) => t.id === tid)?.name)
                      .filter(Boolean);
                    const teamLabel =
                      u.role === 'tl_head'
                        ? (managedTeamNames.length > 0 ? managedTeamNames.join(', ') : 'All Supervised Teams')
                        : matchedTeam
                          ? matchedTeam.name
                          : (u.role === 'owner' || u.role === 'cto' || u.role === 'it')
                            ? 'Organization-wide'
                            : 'Unassigned';

                    return (
                      <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3 font-medium text-slate-900 dark:text-slate-100 flex items-center space-x-2">
                          <div className="w-7 h-7 rounded-full bg-[#1E293B] text-white font-bold flex items-center justify-center text-xs">
                            {u.name.charAt(0)}
                          </div>
                          <div>
                            <div className="font-semibold">{u.name}</div>
                            <div className="text-[10px] text-slate-400">{u.title || roleDisplayName}</div>
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-mono text-slate-600 dark:text-slate-400">{u.email}</div>
                          {u.phone && <div className="text-[10px] text-slate-400">{u.phone}</div>}
                        </td>
                        <td className="p-3">
                          <span className="font-medium px-2 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                            {teamLabel}
                          </span>
                        </td>
                        <td className="p-3">
                          <span className={`font-bold px-2 py-0.5 rounded-md border text-[10px] ${roleBadgeClass}`}>
                            {roleDisplayName} ({u.role})
                          </span>
                        </td>
                        <td className="p-3">
                          <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center space-x-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            <span>Active</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: Comprehensive Audit Log System */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="relative min-w-0 w-full sm:flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filter audit log by action or user..."
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                className="w-full min-h-[42px] sm:min-h-[36px] pl-8 pr-3 py-1.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs"
              />
            </div>
            <div className="text-xs text-slate-500 font-medium tabular-nums">
              Showing {filteredLogs.length} audit entries
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div
              tabIndex={0}
              role="region"
              aria-label="Workspace audit trail table"
              className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
            >
              <table className="w-full min-w-[760px] text-left text-xs tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="p-3">Timestamp</th>
                    <th className="p-3">Action Event</th>
                    <th className="p-3">Triggered By</th>
                    <th className="p-3">Role & Scope</th>
                    <th className="p-3">Audit Details</th>
                    <th className="p-3">Origin IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-normal">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3 text-slate-500 whitespace-nowrap">
                        {new Date(log.occurredAt).toLocaleString('en-IN', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit'
                        })}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center space-x-1.5 flex-wrap gap-1">
                          <span className="font-mono font-bold text-[11px] text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60 px-1.5 py-0.5 rounded border border-teal-200/60">
                            {log.action}
                          </span>
                          {log.metadata?.actionType && (
                            <span className="font-mono font-bold text-[9px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                              {log.metadata?.actionType}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 font-semibold text-slate-900 dark:text-slate-100">
                        {log.actorUserId}
                      </td>
                      <td className="p-3">
                        <div className="flex items-center space-x-1">
                          <span className="text-slate-600 dark:text-slate-300 font-medium">{log.actorRole}</span>
                          {log.scope && (
                            <span className="text-[9px] font-bold px-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                              {log.scope}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-slate-700 dark:text-slate-300 max-w-md">
                        <div className="flex items-start space-x-1.5">
                          {log.metadata?.requiredApproval && (
                            <span className="inline-flex items-center space-x-0.5 px-1 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300 whitespace-nowrap">
                              <ShieldAlert className="w-2.5 h-2.5" />
                              <span>202 Accepted</span>
                            </span>
                          )}
                          <span>{log.reason}</span>
                        </div>
                      </td>
                      <td className="p-3 font-mono text-[11px] text-slate-400">{log.ip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: Account Security & MFA */}
      {activeTab === 'security' && (
        <div className="max-w-2xl">
          <AccountSecurity key={currentUser?.id} variant="panel" />
        </div>
      )}
        </div>
      </div>
    </div>
  );
};
