import { Request, Response, NextFunction } from 'express';
import { SecurityContext, Action, RolePermission, ViewScope } from '../src/types';
import { tenantConfigService, normalizeRoleName } from './services/tenantConfigService';

const actionMap: Record<Action, Action> = {
  'users:create': 'MANAGE_USERS',
  'users:impersonate_tenant': 'PLATFORM_IMPERSONATE',
  'leads:read': 'VIEW',
  'leads:create': 'EDIT',
  'leads:update': 'EDIT',
  'leads:reassign': 'REASSIGN',
  'leads:export': 'EXPORT',
  'leads:delete': 'DELETE',
  'leads:import': 'REASSIGN',
  'calls:read': 'VIEW',
  'calls:create': 'EDIT',
  'messages:create': 'EDIT',
  'compliance:update': 'MANAGE_COMPLIANCE_RULES',
  'compliance:manage': 'MANAGE_COMPLIANCE_RULES',
  'platform:manage': 'PLATFORM_ADMIN',
  'ai:use': 'EDIT',
  'financial:edit': 'financial:edit',

  // Identity mappings for backward compatibility
  'VIEW': 'VIEW',
  'EDIT': 'EDIT',
  'REASSIGN': 'REASSIGN',
  'EXPORT': 'EXPORT',
  'DELETE': 'DELETE',
  'MANAGE_USERS': 'MANAGE_USERS',
  'MANAGE_POLICY': 'MANAGE_POLICY',
  'MANAGE_COMPLIANCE_RULES': 'MANAGE_COMPLIANCE_RULES',
  'PLATFORM_ADMIN': 'PLATFORM_ADMIN',
  'PLATFORM_IMPERSONATE': 'PLATFORM_IMPERSONATE'
};

const PLATFORM_ACTIONS = new Set<string>([
  'PLATFORM_ADMIN',
  'PLATFORM_IMPERSONATE',
  'platform:manage',
  'users:impersonate_tenant'
]);

export async function getRolePermission(role: string, tenantId?: string, executor?: any): Promise<RolePermission | undefined> {
  return tenantConfigService.getEffectiveRolePermission(role, tenantId, executor);
}

export async function can(
  context: SecurityContext,
  action: Action,
  resource: { tenantId?: string; teamId?: string | null; ownerId?: string } = {},
  executor?: any
): Promise<boolean> {
  if (!context || !context.actorUserId || !context.actorRole) {
    return false;
  }

  const normalizedRole = normalizeRoleName(context.actorRole as string);
  const perm = await getRolePermission(normalizedRole, context.tenantId, executor);

  // Fail closed when role has no valid permission record
  if (!perm) {
    return false;
  }

  const legacyAction = actionMap[action] || action;
  const actionsList: string[] = (perm.actions as string[]) || [];

  // Platform actions are exclusively reserved for verified platform staff
  if (PLATFORM_ACTIONS.has(action) || PLATFORM_ACTIONS.has(legacyAction)) {
    if (!context.isPlatformStaff || perm.scope !== 'PLATFORM') {
      return false;
    }
    return actionsList.includes(legacyAction) || actionsList.includes(action);
  }

  if (!actionsList.includes(legacyAction) && !actionsList.includes(action)) {
    return false;
  }

  // 1. PLATFORM Scope (Platform Staff)
  if (perm.scope === 'PLATFORM' || context.isPlatformStaff) {
    // Platform staff can ONLY access tenant data during an active, scoped impersonation session
    if (context.impersonating && context.tenantId) {
      if (resource.tenantId && resource.tenantId !== context.tenantId) {
        return false;
      }
      return true;
    }
    // Fail closed for unscoped non-impersonating platform staff trying to perform tenant actions
    return false;
  }

  // 2. Strict Tenant Boundary Check (Tenant Users)
  if (!context.tenantId) {
    return false;
  }
  if (resource.tenantId && resource.tenantId !== context.tenantId) {
    return false;
  }

  const isRecordLevelCheck =
    resource.ownerId !== undefined ||
    resource.teamId !== undefined ||
    resource.tenantId !== undefined;

  // 3. Intra-tenant Hierarchical Scope Check (Fail Closed)
  switch (perm.scope) {
    case 'SELF':
      if (resource.ownerId !== undefined) {
        return resource.ownerId === context.actorUserId;
      }
      // If a record-level check was invoked without an ownerId, fail closed
      return !isRecordLevelCheck;
    case 'TEAM':
      if (!context.actorTeamId) {
        return false;
      }
      if (resource.teamId !== undefined) {
        return Boolean(resource.teamId && resource.teamId === context.actorTeamId);
      }
      return !isRecordLevelCheck;
    case 'ALL_TEAMS':
      if (!context.actorManagesTeamIds || context.actorManagesTeamIds.length === 0) {
        return false;
      }
      if (resource.teamId !== undefined) {
        return Boolean(resource.teamId && context.actorManagesTeamIds.includes(resource.teamId));
      }
      return !isRecordLevelCheck;
    case 'SYSTEM':
    case 'COMPANY':
      return true; // Tenant isolation already verified above
    default:
      return false;
  }
}

export async function canBulkUpdateLeads(context: SecurityContext, executor?: any): Promise<boolean> {
  return normalizeRoleName(context.actorRole) !== 'telecaller' && can(context, 'leads:update', {}, executor);
}

export async function canImportLeads(context: SecurityContext, executor?: any): Promise<boolean> {
  return await can(context, 'leads:import', {}, executor) && can(context, 'leads:create', {}, executor);
}

export async function getScope(context: SecurityContext, executor?: any): Promise<ViewScope | 'DENY'> {
  if (!context || !context.actorRole) {
    return 'DENY';
  }
  const normalizedRole = normalizeRoleName(context.actorRole as string);
  const perm = await getRolePermission(normalizedRole, context.tenantId, executor);
  if (!perm) {
    return 'DENY';
  }

  // Fail closed if role scope requires team context that is absent
  if (perm.scope === 'TEAM' && !context.actorTeamId) {
    return 'DENY';
  }
  if (perm.scope === 'ALL_TEAMS' && (!context.actorManagesTeamIds || context.actorManagesTeamIds.length === 0)) {
    return 'DENY';
  }

  return perm.scope;
}

/**
 * Verifies whether the actor has supervisory authority to assign/reassign leads to a target user.
 */
export async function canManageAssignee(
  context: SecurityContext,
  targetUser: { id: string; tenantId?: string | null; teamId?: string | null },
  executor?: any
): Promise<boolean> {
  if (!context || !context.tenantId) {
    return false;
  }
  if (!targetUser.tenantId || targetUser.tenantId !== context.tenantId) {
    return false;
  }

  if (context.isPlatformStaff && context.impersonating) {
    return true;
  }

  const scope = await getScope(context, executor);
  switch (scope) {
    case 'COMPANY':
    case 'SYSTEM':
      return true;
    case 'ALL_TEAMS':
      return Boolean(targetUser.teamId && context.actorManagesTeamIds?.includes(targetUser.teamId));
    case 'TEAM':
      return Boolean(context.actorTeamId && targetUser.teamId === context.actorTeamId);
    case 'SELF':
      return targetUser.id === context.actorUserId;
    default:
      return false;
  }
}

// Express Middleware for Policy Enforcement
export function requirePolicy(
  action: Action,
  getResource?: (req: Request) => Promise<{ tenantId?: string; teamId?: string | null; ownerId?: string } | undefined>
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.securityContext) {
      return res.status(401).json({ error: 'Security context missing', code: 'UNAUTHORIZED' });
    }

    try {
      const resource = getResource ? await getResource(req) : {};
      const allowed = await can(req.securityContext, action, resource || {});

      if (!allowed) {
        return res.status(403).json({
          error: `Forbidden: Current role '${req.securityContext.actorRole}' lacks permission to perform '${action}'.`,
          code: 'FORBIDDEN',
          userRole: req.securityContext.actorRole
        });
      }

      next();
    } catch (err) {
      console.error('[requirePolicy] Error:', err);
      return res.status(500).json({ error: 'Internal server error during authorization', code: 'INTERNAL_ERROR' });
    }
  };
}

// Fixed delegation ceiling independent of tenant-editable action grants.
export function canDelegateTenantRole(actorRole: string, targetRole: string): boolean {
  const actor = normalizeRoleName(actorRole);
  const operational = ['telecaller', 'tl', 'tl_head'];
  if (actor === 'owner') return [...operational, 'it', 'cto', 'owner'].includes(targetRole);
  if (actor === 'cto') return [...operational, 'it', 'cto'].includes(targetRole);
  if (actor === 'it') return operational.includes(targetRole);
  return false;
}

export async function canEditTenantRolePolicy(context: SecurityContext): Promise<boolean> {
  return Boolean(context && !context.isPlatformStaff && !context.impersonating &&
    ['owner', 'cto'].includes(normalizeRoleName(context.actorRole)) &&
    ['COMPANY', 'SYSTEM'].includes(await getScope(context)) &&
    await can(context, 'MANAGE_POLICY'));
}

/**
 * DP-CRM-002-A: Loan Product Management RBAC Boundaries
 * - Platform staff: denied unauthorized access to tenant financial product records.
 * - Tenant roles with VIEW: authorized to view loan products within their tenant.
 * - Telecallers: restricted to active products only (unless explicitly delegated MANAGE_POLICY).
 * - Product & policy mutations: strictly restricted to tenant roles holding MANAGE_POLICY
 *   according to tenant role configuration (no automatic privilege grants).
 */
export async function canViewLoanProducts(context: SecurityContext): Promise<boolean> {
  if (!context || context.isPlatformStaff || context.impersonating || !context.tenantId) {
    return false;
  }
  return can(context, 'VIEW');
}

export async function canManageLoanProducts(context: SecurityContext): Promise<boolean> {
  if (!context || context.isPlatformStaff || context.impersonating || !context.tenantId) {
    return false;
  }
  const hasPolicy = await can(context, 'MANAGE_POLICY');
  if (!hasPolicy) {
    return false;
  }
  const role = normalizeRoleName(context.actorRole);
  if (role === 'owner') {
    return true;
  }
  // Technical roles (CTO/IT) do not publish/mutate commercial financial loan products by default
  // unless explicitly delegated commercial EDIT alongside MANAGE_POLICY by the Owner.
  return can(context, 'EDIT');
}

export async function canViewInactiveLoanProducts(context: SecurityContext): Promise<boolean> {
  if (!context || context.isPlatformStaff || context.impersonating || !context.tenantId) {
    return false;
  }
  if (await canManageLoanProducts(context)) {
    return true;
  }
  const role = normalizeRoleName(context.actorRole);
  if (role === 'telecaller') {
    return false;
  }
  return can(context, 'VIEW');
}
