import { RolePermission } from '../../src/types';

/**
 * Canonical least-privilege default permissions for all 9 roles.
 *
 * Separation of responsibilities (DP-UX-RBAC-001):
 * - owner: Full commercial & governance control within the organization.
 * - cto: Technical architecture, system governance, security/compliance policy, and user management.
 *        Does NOT receive commercial lead editing, reassignment, bulk export, deletion, or financial
 *        loan-policy publishing by default unless explicitly delegated by the Owner.
 * - it: Operational technical support and user provisioning only (VIEW + MANAGE_USERS, SYSTEM scope).
 *       Does NOT receive policy/RBAC/compliance editing, commercial lead editing, export, or deletion.
 * - tl_head: Cross-team commercial supervision over explicitly assigned teams (`ALL_TEAMS` scope).
 * - tl: Single-team commercial supervision (`TEAM` scope).
 * - telecaller: Operational execution on own assigned leads only (`SELF` scope).
 * - platform_admin / platform_support / platform_security: Strictly platform-scoped; isolated from tenant workspaces.
 */
export const DEFAULT_ROLE_PERMISSIONS: RolePermission[] = [
  {
    role: 'owner',
    scope: 'COMPANY',
    actions: ['VIEW', 'EDIT', 'REASSIGN', 'EXPORT', 'DELETE', 'MANAGE_USERS', 'MANAGE_POLICY', 'MANAGE_COMPLIANCE_RULES'],
    requiresApproval: ['EXPORT', 'DELETE'],
    canViewAllLeads: true,
    canExportData: true,
    canManageTemplates: true
  },
  {
    role: 'cto',
    scope: 'SYSTEM',
    actions: ['VIEW', 'MANAGE_USERS', 'MANAGE_POLICY', 'MANAGE_COMPLIANCE_RULES'],
    requiresApproval: [],
    canViewAllLeads: false,
    canExportData: false,
    canManageTemplates: false
  },
  {
    role: 'it',
    scope: 'SYSTEM',
    actions: ['VIEW', 'MANAGE_USERS'],
    requiresApproval: [],
    canViewAllLeads: false,
    canExportData: false,
    canManageTemplates: false
  },
  {
    role: 'tl_head',
    scope: 'ALL_TEAMS',
    actions: ['VIEW', 'EDIT', 'REASSIGN', 'EXPORT'],
    requiresApproval: ['EXPORT'],
    canViewAllLeads: false,
    canExportData: true,
    canManageTemplates: false
  },
  {
    role: 'tl',
    scope: 'TEAM',
    actions: ['VIEW', 'EDIT', 'REASSIGN'],
    requiresApproval: [],
    canViewAllLeads: false,
    canExportData: false,
    canManageTemplates: false
  },
  {
    role: 'telecaller',
    scope: 'SELF',
    actions: ['VIEW', 'EDIT'],
    requiresApproval: [],
    canViewAllLeads: false,
    canExportData: false,
    canManageTemplates: false
  },
  {
    role: 'platform_admin',
    scope: 'PLATFORM',
    actions: ['PLATFORM_ADMIN', 'PLATFORM_IMPERSONATE', 'VIEW', 'EDIT', 'MANAGE_USERS', 'MANAGE_POLICY', 'MANAGE_COMPLIANCE_RULES', 'EXPORT', 'DELETE', 'REASSIGN'],
    requiresApproval: [],
    canViewAllLeads: true,
    canExportData: true,
    canManageTemplates: true
  },
  {
    role: 'platform_support',
    scope: 'PLATFORM',
    actions: ['PLATFORM_IMPERSONATE', 'VIEW'],
    requiresApproval: [],
    canViewAllLeads: false,
    canExportData: false,
    canManageTemplates: false
  },
  {
    role: 'platform_security',
    scope: 'PLATFORM',
    actions: ['PLATFORM_ADMIN', 'VIEW'],
    requiresApproval: [],
    canViewAllLeads: false,
    canExportData: false,
    canManageTemplates: false
  }
];
