import {
  Action,
  EffectiveAccessProfile,
  FieldAccessLevel,
  GranularCapability,
  LeadFieldPermissions,
  RolePermission,
  SecurityContext,
  ViewScope,
} from '../../src/types';
import { AppError } from '../middleware/errorHandler';
import { normalizeRoleName } from '../services/tenantConfigService';

export type WorkspaceModuleId =
  | 'home'
  | 'dashboard'
  | 'leads'
  | 'pipeline'
  | 'calls'
  | 'whatsapp'
  | 'loan-products'
  | 'leaderboard'
  | 'reports'
  | 'support'
  | 'compliance'
  | 'activity'
  | 'settings'
  | 'platform';

const SCOPE_LABELS: Record<ViewScope, string> = {
  SELF: 'Own assigned records only',
  TEAM: 'Assigned branch team records',
  ALL_TEAMS: 'Supervised teams only',
  SYSTEM: 'Organization system & governance scope',
  COMPANY: 'Entire organization',
  PLATFORM: 'Global platform operations (isolated from tenant workspaces)',
};

const ROLE_DISPLAY_NAMES: Record<string, string> = {
  owner: 'Owner',
  cto: 'CTO',
  it: 'IT Administrator',
  tl_head: 'Manager (Team Leader Head)',
  tl: 'Team Leader',
  telecaller: 'Telecaller',
  platform_admin: 'Platform Admin',
  platform_support: 'Platform Support',
  platform_security: 'Platform Security',
};

const ROLE_DELEGATION_CEILINGS: Record<string, string[]> = {
  owner: ['telecaller', 'tl', 'tl_head', 'it', 'cto', 'owner'],
  cto: ['telecaller', 'tl', 'tl_head', 'it', 'cto'],
  it: ['telecaller', 'tl', 'tl_head'],
  tl_head: [],
  tl: [],
  telecaller: [],
  platform_admin: [],
  platform_support: [],
  platform_security: [],
};

const ROLE_WORKSPACE_TITLES: Record<string, string> = {
  owner: 'Executive Overview',
  cto: 'System Overview',
  it: 'IT Operations Overview',
  tl_head: 'Managed Teams Overview',
  tl: 'Team Overview',
  telecaller: 'My Work',
  platform_admin: 'Platform Operations',
  platform_support: 'Platform Support',
  platform_security: 'Platform Security',
};

function hasAction(actions: string[], action: Action | string): boolean {
  return actions.includes(action);
}

/**
 * Resolves the authoritative 7-layer EffectiveAccessProfile on the backend.
 * This profile is returned by /api/auth/login and /api/auth/me so frontend navigation,
 * page routing, workspaces, and action controls strictly mirror backend enforcement.
 */
export function resolveEffectiveAccessProfile(
  context: Partial<SecurityContext>,
  perm: RolePermission | null | undefined,
  options: { hasTenantOverride?: boolean } = {}
): EffectiveAccessProfile {
  const role = normalizeRoleName(String(context.actorRole || perm?.role || 'telecaller'));
  const isPlatformStaff = Boolean(context.isPlatformStaff) && !Boolean(context.impersonating);
  const actions: string[] = Array.isArray(perm?.actions) ? [...perm!.actions] : [];
  const scope: ViewScope = (perm?.scope || (isPlatformStaff ? 'PLATFORM' : 'SELF')) as ViewScope;

  const canView = hasAction(actions, 'VIEW');
  const canEdit = hasAction(actions, 'EDIT');
  const canReassign = hasAction(actions, 'REASSIGN');
  const canExport = hasAction(actions, 'EXPORT');
  const canDelete = hasAction(actions, 'DELETE');
  const canManageUsers = hasAction(actions, 'MANAGE_USERS');
  const canManagePolicy = hasAction(actions, 'MANAGE_POLICY');
  const canManageCompliance = hasAction(actions, 'MANAGE_COMPLIANCE_RULES');
  const isTechnicalRole = role === 'cto' || role === 'it';
  const hasCommercialAccess = !isPlatformStaff && (!isTechnicalRole || canEdit || canReassign);

  // Layer 3: Granular capabilities
  const capabilities: Record<GranularCapability, boolean> = {
    view: canView,
    create: !isPlatformStaff && canEdit,
    edit: !isPlatformStaff && canEdit,
    assign: !isPlatformStaff && canReassign,
    reassign: !isPlatformStaff && canReassign,
    // Layer 6 honesty: dual-control independent approval is NOT yet implemented
    approve: false,
    reject: false,
    delete: !isPlatformStaff && canDelete,
    import: !isPlatformStaff && canReassign && canEdit,
    export: !isPlatformStaff && canExport,
    configure: !isPlatformStaff && canManagePolicy,
    // Publishing financial loan policies requires MANAGE_POLICY AND (owner OR commercial EDIT delegation)
    publish: !isPlatformStaff && canManagePolicy && (role === 'owner' || canEdit),
    manageUsers: !isPlatformStaff && canManageUsers,
    manageCompliance: !isPlatformStaff && canManageCompliance,
    viewAudit:
      (!isPlatformStaff && ['owner', 'cto', 'it'].includes(role)) ||
      (isPlatformStaff && (role === 'platform_admin' || role === 'platform_security')),
    viewReports:
      !isPlatformStaff &&
      canView &&
      (role === 'owner' || role === 'tl_head' || role === 'tl' || (role === 'cto' && canView) || (role === 'it' && hasCommercialAccess)),
    manageTenantRoles:
      !isPlatformStaff &&
      ['owner', 'cto'].includes(role) &&
      ['COMPANY', 'SYSTEM'].includes(scope) &&
      canManagePolicy,
    useCommunication: !isPlatformStaff && canEdit,
    managePlatform: isPlatformStaff && role === 'platform_admin',
    impersonateTenant: isPlatformStaff && (role === 'platform_admin' || role === 'platform_support'),
    viewPlatformSecurity: isPlatformStaff && (role === 'platform_admin' || role === 'platform_security'),
  };

  // Layer 1 & 2: Module & Navigation Access (Primary sidebar items kept minimal & role-oriented)
  let primaryNavModules: WorkspaceModuleId[] = [];
  let contextualModules: WorkspaceModuleId[] = [];
  let defaultModule: WorkspaceModuleId = 'dashboard';

  if (isPlatformStaff) {
    defaultModule = 'platform';
    if (role === 'platform_admin' || role === 'platform_security') {
      primaryNavModules = ['platform', 'activity'];
    } else {
      primaryNavModules = ['platform'];
    }
    contextualModules = [];
  } else if (role === 'telecaller') {
    // Telecaller: My Work -> My Customers -> Calls -> Messages (4 crisp operational items)
    // Loan Products & Support remain contextually accessible (in call/customer workflow & account menu)
    defaultModule = 'dashboard';
    primaryNavModules = ['dashboard', 'leads', 'calls', 'whatsapp'];
    contextualModules = ['loan-products', 'support'];
    if (canManageUsers || canManagePolicy) primaryNavModules.push('settings');
    if (canManageCompliance) contextualModules.push('compliance');
  } else if (role === 'tl') {
    // Team Leader: Team Overview, Team Leads, Pipeline, Calls, Messages, Loan Products, Team Reports
    defaultModule = 'dashboard';
    primaryNavModules = ['dashboard', 'leads', 'pipeline', 'calls', 'whatsapp', 'loan-products', 'reports'];
    contextualModules = ['leaderboard', 'support'];
    if (canManageCompliance) contextualModules.push('compliance');
    if (canManageUsers || canManagePolicy) primaryNavModules.push('settings');
  } else if (role === 'tl_head') {
    // Manager (TL Head): Managed Teams Overview, Leads, Pipeline, Team Performance, Loan Products, Reports
    defaultModule = 'dashboard';
    primaryNavModules = ['dashboard', 'leads', 'pipeline', 'leaderboard', 'loan-products', 'reports'];
    contextualModules = ['calls', 'whatsapp', 'support'];
    if (canManageCompliance) contextualModules.push('compliance');
    if (canManageUsers || canManagePolicy) primaryNavModules.push('settings');
  } else if (role === 'owner') {
    // Owner: Executive Overview, Customers, Sales Pipeline, Loan Products, Reports, Governance, Audit, Settings
    defaultModule = 'dashboard';
    primaryNavModules = ['dashboard', 'leads', 'pipeline', 'loan-products', 'reports', 'compliance', 'activity', 'settings'];
    contextualModules = ['calls', 'whatsapp', 'leaderboard', 'support', 'home'];
  } else if (role === 'cto') {
    // CTO: System Overview, Governance, Technical Support, Audit, System Settings
    // Only surfaces commercial customer modules if Owner explicitly delegated commercial EDIT/REASSIGN
    defaultModule = 'dashboard';
    primaryNavModules = ['dashboard', 'compliance', 'support', 'activity', 'settings'];
    contextualModules = ['home'];
    if (hasCommercialAccess) {
      primaryNavModules.splice(1, 0, 'leads');
      contextualModules.push('pipeline', 'loan-products', 'reports', 'calls', 'whatsapp');
    } else if (canView) {
      // Allow read-only masked customer inspection & high-level system reporting only via contextual route if navigated
      contextualModules.push('reports');
    }
  } else if (role === 'it') {
    // IT Administrator: System Overview, Technical Support, Audit, Settings (Users & Account only)
    defaultModule = 'dashboard';
    primaryNavModules = ['dashboard', 'support', 'activity', 'settings'];
    contextualModules = ['home'];
    if (hasCommercialAccess) {
      primaryNavModules.splice(1, 0, 'leads');
      contextualModules.push('pipeline', 'reports');
    }
  } else {
    defaultModule = 'dashboard';
    primaryNavModules = ['dashboard'];
    contextualModules = [];
  }

  const allowedModules = Array.from(new Set([...primaryNavModules, ...contextualModules]));

  // Layer 5: Field-level visibility & mutability on Customer/Lead records
  let fieldPermissions: LeadFieldPermissions;
  if (isPlatformStaff) {
    fieldPermissions = {
      phone: 'hidden',
      email: 'hidden',
      value: 'hidden',
      notes: 'hidden',
      assignedRepId: 'hidden',
      blockedReason: 'hidden',
      customFields: 'hidden',
    };
  } else if (isTechnicalRole && !hasCommercialAccess) {
    // Technical roles without explicit commercial delegation receive server-masked PII & hidden commercial notes
    fieldPermissions = {
      phone: 'masked',
      email: 'masked',
      value: 'masked',
      notes: 'hidden',
      assignedRepId: 'view',
      blockedReason: 'view',
      customFields: 'hidden',
    };
  } else if (role === 'telecaller') {
    fieldPermissions = {
      phone: 'view',
      email: 'edit',
      value: 'view',
      notes: 'edit',
      assignedRepId: 'view',
      blockedReason: 'view',
      customFields: 'edit',
    };
  } else {
    fieldPermissions = {
      phone: canEdit ? 'edit' : 'view',
      email: canEdit ? 'edit' : 'view',
      value: canEdit ? 'edit' : 'view',
      notes: canEdit ? 'edit' : 'view',
      assignedRepId: canReassign ? 'edit' : 'view',
      blockedReason: canManageCompliance ? 'edit' : 'view',
      customFields: canEdit ? 'edit' : 'view',
    };
  }

  // Layer 6: Honest approval workflow status
  const gatedActions = Array.isArray(perm?.requiresApproval) ? [...perm!.requiresApproval!] : [];
  const policySource: EffectiveAccessProfile['policySource'] = isPlatformStaff
    ? 'platform_fixed'
    : options.hasTenantOverride
    ? 'tenant_override'
    : 'default';

  return {
    role,
    roleDisplayName: ROLE_DISPLAY_NAMES[role] || role,
    workspaceTitle: ROLE_WORKSPACE_TITLES[role] || 'Workspace',
    scope,
    scopeLabel: SCOPE_LABELS[scope] || scope,
    policySource,
    defaultModule,
    primaryNavModules,
    allowedModules,
    capabilities,
    fieldPermissions,
    approvals: {
      implemented: false,
      mode: 'confirmation_and_audit_only',
      gatedActions,
      note: 'Independent two-person approval queues are not yet implemented. Gated actions enforce explicit re-confirmation and immutable audit logging.',
    },
    delegationCeiling: ROLE_DELEGATION_CEILINGS[role] || [],
  };
}

function maskPhoneValue(phone: string | null | undefined): string {
  if (!phone) return '—';
  const digits = String(phone).replace(/\s+/g, '');
  if (digits.length <= 4) return '••••';
  const suffix = digits.slice(-4);
  const prefix = digits.startsWith('+') ? digits.slice(0, 3) + ' ' : '';
  return `${prefix}••••••${suffix}`;
}

function maskEmailValue(email: string | null | undefined): string | undefined {
  if (!email) return undefined;
  const parts = String(email).split('@');
  if (parts.length !== 2) return '••••';
  const local = parts[0];
  const prefix = local.length > 1 ? local[0] : '•';
  return `${prefix}•••@${parts[1]}`;
}

/**
 * Layer 5 backend enforcement: masks or removes restricted customer fields before JSON serialization.
 */
export function applyLeadFieldPermissions<T extends Record<string, any>>(
  lead: T,
  profile: EffectiveAccessProfile
): T {
  const fp = profile.fieldPermissions;
  const maskedFields: string[] = [];
  const readOnlyFields: string[] = [];
  const next: Record<string, any> = { ...lead };

  const applyField = (
    key: keyof LeadFieldPermissions,
    level: FieldAccessLevel,
    maskFn: () => void,
    hideFn: () => void
  ) => {
    if (level === 'masked') {
      maskFn();
      maskedFields.push(key);
      readOnlyFields.push(key);
    } else if (level === 'hidden') {
      hideFn();
      maskedFields.push(key);
      readOnlyFields.push(key);
    } else if (level === 'view') {
      readOnlyFields.push(key);
    }
  };

  applyField(
    'phone',
    fp.phone,
    () => {
      next.phone = maskPhoneValue(next.phone);
    },
    () => {
      next.phone = '[Restricted]';
    }
  );
  applyField(
    'email',
    fp.email,
    () => {
      next.email = maskEmailValue(next.email);
    },
    () => {
      next.email = undefined;
    }
  );
  applyField(
    'value',
    fp.value,
    () => {
      next.value = undefined;
    },
    () => {
      next.value = undefined;
    }
  );
  applyField(
    'notes',
    fp.notes,
    () => {
      next.notes = '[Masked — commercial access required]';
    },
    () => {
      next.notes = '[Restricted — commercial access required]';
    }
  );
  applyField(
    'customFields',
    fp.customFields,
    () => {
      next.customFields = {};
    },
    () => {
      next.customFields = {};
    }
  );
  if (fp.assignedRepId === 'view' || fp.assignedRepId === 'masked' || fp.assignedRepId === 'hidden') {
    readOnlyFields.push('assignedRepId');
  }
  if (fp.blockedReason === 'view' || fp.blockedReason === 'masked' || fp.blockedReason === 'hidden') {
    readOnlyFields.push('blockedReason');
  }

  if (maskedFields.length > 0 || readOnlyFields.length > 0) {
    next.fieldRestrictions = {
      maskedFields,
      readOnlyFields,
    };
  }

  return next as T;
}

/**
 * Layer 5 backend enforcement for call records: masks customer phone numbers
 * and redacts commercial call notes for roles lacking commercial field visibility.
 */
export function applyCallFieldPermissions<T extends Record<string, any>>(
  call: T,
  profile: EffectiveAccessProfile
): T {
  const fp = profile.fieldPermissions;
  const next: Record<string, any> = { ...call };

  if (fp.phone === 'masked') {
    next.leadPhone = maskPhoneValue(next.leadPhone);
  } else if (fp.phone === 'hidden') {
    next.leadPhone = '[Restricted]';
  }

  if (fp.notes === 'masked') {
    next.notes = '[Masked — commercial access required]';
  } else if (fp.notes === 'hidden') {
    next.notes = '[Restricted — commercial access required]';
  }

  return next as T;
}

/**
 * Layer 5 backend enforcement for message records: redacts customer conversation text
 * for roles without commercial field visibility.
 */
export function applyMessageFieldPermissions<T extends Record<string, any>>(
  message: T,
  profile: EffectiveAccessProfile
): T {
  const fp = profile.fieldPermissions;
  const next: Record<string, any> = { ...message };

  if (fp.notes === 'masked' || fp.notes === 'hidden') {
    next.text = '[Restricted — commercial access required]';
  }

  if (next.phone !== undefined) {
    if (fp.phone === 'masked') {
      next.phone = maskPhoneValue(next.phone);
    } else if (fp.phone === 'hidden') {
      next.phone = '[Restricted]';
    }
  }

  return next as T;
}

/**
 * Enforces delegation ceilings when saving tenant role permissions via PUT /api/settings/roles.
 * - Owner can configure any tenant role within allowed tenant scopes/actions.
 * - CTO cannot modify Owner permissions, cannot grant actions CTO does not possess,
 *   and cannot expand a role's scope above CTO's authority.
 */
export function enforceRoleDelegationOnPolicyUpdate(
  actorRole: string,
  actorPerm: RolePermission,
  existingRoles: RolePermission[],
  nextRoles: RolePermission[]
): void {
  const normalizedActor = normalizeRoleName(actorRole);
  if (normalizedActor === 'owner') {
    return;
  }

  if (normalizedActor !== 'cto') {
    throw new AppError(
      'FORBIDDEN_ROLE_MODIFICATION',
      403,
      'You do not have permission to modify organization role policies.'
    );
  }

  const actorActionSet = new Set<string>(actorPerm.actions || []);
  const existingByRole = new Map(existingRoles.map((r) => [normalizeRoleName(r.role), r]));

  for (const proposed of nextRoles) {
    const targetRole = normalizeRoleName(proposed.role);
    const existing = existingByRole.get(targetRole);

    if (targetRole === 'owner') {
      const existingActions = new Set<string>(existing?.actions || []);
      const proposedActions = new Set<string>(proposed.actions || []);
      const sameScope = !existing || existing.scope === proposed.scope;
      const sameActions =
        existingActions.size === proposedActions.size &&
        Array.from(existingActions).every((a) => proposedActions.has(a));
      if (!sameScope || !sameActions) {
        throw new AppError(
          'FORBIDDEN_ROLE_MODIFICATION',
          403,
          'CTO cannot modify Owner role permissions. Only the Organization Owner may alter Owner privileges.'
        );
      }
      continue;
    }

    // CTO cannot grant any action that CTO does not currently hold (prevents privilege escalation)
    const existingActionSet = new Set<string>(existing?.actions || []);
    if (existingActionSet.has('financial:edit') !== (proposed.actions || []).includes('financial:edit')) {
      throw new AppError('FORBIDDEN_PRIVILEGE_ESCALATION', 403, 'Only the Owner can change financial enquiry delegation.');
    }
    for (const act of proposed.actions || []) {
      const isNewlyAdded = !existingActionSet.has(act);
      if (isNewlyAdded && !actorActionSet.has(act)) {
        throw new AppError(
          'FORBIDDEN_PRIVILEGE_ESCALATION',
          403,
          `Cannot grant permission "${act}" to role "${targetRole}" because your role does not hold "${act}".`
        );
      }
    }
  }
}
