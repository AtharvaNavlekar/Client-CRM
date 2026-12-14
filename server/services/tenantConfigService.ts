import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import * as schema from '../db/schema';
import {
  Action,
  CustomFieldDefinition,
  PipelineStageConfig,
  RolePermission,
  SecurityContext,
  ViewScope,
} from '../../src/types';
import { DEFAULT_ROLE_PERMISSIONS } from '../seed/defaultRolePermissions';
import { auditService } from './auditService';
import { AuditEvents, AuditOutcomes } from '../constants/auditEvents';
import { AppError } from '../middleware/errorHandler';
import { enforceRoleDelegationOnPolicyUpdate } from '../security/rbacMatrix';

export const DEFAULT_PIPELINE_STAGES: PipelineStageConfig[] = [
  { id: 'New', title: 'New', order: 0, color: 'border-t-blue-500', dotBg: 'bg-blue-500' },
  { id: 'Contacted', title: 'Contacted', order: 1, color: 'border-t-indigo-500', dotBg: 'bg-indigo-500' },
  { id: 'Follow-up', title: 'Follow-up', order: 2, color: 'border-t-amber-500', dotBg: 'bg-amber-500' },
  { id: 'Negotiation', title: 'Negotiation', order: 3, color: 'border-t-purple-500', dotBg: 'bg-purple-500' },
  { id: 'Won', title: 'Won', order: 4, color: 'border-t-emerald-500', dotBg: 'bg-emerald-500' },
  { id: 'Lost', title: 'Lost', order: 5, color: 'border-t-slate-400', dotBg: 'bg-slate-400' },
];

export const TENANT_CONFIGURABLE_ROLES = new Set([
  'owner',
  'cto',
  'it',
  'tl_head',
  'tl',
  'telecaller',
]);

export const PLATFORM_ROLES = new Set([
  'platform_admin',
  'platform_support',
  'platform_security',
]);

const ALLOWED_TENANT_SCOPES = new Set<ViewScope>([
  'SELF',
  'TEAM',
  'ALL_TEAMS',
  'COMPANY',
  'SYSTEM',
]);

const ALLOWED_TENANT_ACTIONS = new Set<string>([
  'VIEW',
  'EDIT',
  'REASSIGN',
  'EXPORT',
  'DELETE',
  'MANAGE_USERS',
  'MANAGE_POLICY',
  'MANAGE_COMPLIANCE_RULES',
  'leads:read',
  'leads:create',
  'leads:update',
  'leads:reassign',
  'leads:export',
  'leads:delete',
  'leads:import',
  'calls:read',
  'calls:create',
  'messages:create',
  'users:create',
  'compliance:update',
  'compliance:manage',
  'ai:use',
  'financial:edit',
]);

const FORBIDDEN_TENANT_ACTIONS = new Set<string>([
  'PLATFORM_ADMIN',
  'PLATFORM_IMPERSONATE',
  'platform:manage',
  'users:impersonate_tenant',
  'all',
]);

export interface TenantSettingsPayload {
  customFields?: CustomFieldDefinition[];
  pipelineStages?: PipelineStageConfig[];
  rolePermissions?: RolePermission[];
  autoAssignmentEnabled?: boolean;
}

export function normalizeRoleName(role: string): string {
  if (role === 'Admin') return 'owner';
  if (role === 'Team Lead') return 'tl';
  if (role === 'Rep') return 'telecaller';
  return role;
}

function getDefaultTenantRolePermissions(): RolePermission[] {
  return DEFAULT_ROLE_PERMISSIONS.filter((p) => TENANT_CONFIGURABLE_ROLES.has(p.role)).map((p) => ({
    ...p,
    actions: p.actions.filter((a) => !FORBIDDEN_TENANT_ACTIONS.has(a)) as Action[],
    requiresApproval: [...(p.requiresApproval || [])],
  }));
}

async function readTenantSettingsRow(tenantId: string, executor: any = db): Promise<TenantSettingsPayload> {
  const rows = await executor
    .select()
    .from(schema.tenantSettings)
    .where(eq(schema.tenantSettings.tenantId, tenantId))
    .limit(1);

  if (rows.length === 0 || !rows[0].settings || typeof rows[0].settings !== 'object') {
    return {};
  }
  return rows[0].settings as TenantSettingsPayload;
}

async function upsertTenantSettingsRow(
  tx: any,
  tenantId: string,
  nextSettings: TenantSettingsPayload
): Promise<void> {
  const existing = await tx
    .select()
    .from(schema.tenantSettings)
    .where(eq(schema.tenantSettings.tenantId, tenantId))
    .limit(1);

  if (existing.length === 0) {
    await tx.insert(schema.tenantSettings).values({
      tenantId,
      settings: nextSettings,
    });
  } else {
    await tx
      .update(schema.tenantSettings)
      .set({ settings: nextSettings })
      .where(eq(schema.tenantSettings.tenantId, tenantId));
  }
}

export function validateCustomFieldDefinitions(fields: unknown): CustomFieldDefinition[] {
  if (!Array.isArray(fields)) {
    throw new AppError('INVALID_CUSTOM_FIELDS', 400, 'Custom fields payload must be an array.');
  }
  if (fields.length > 50) {
    throw new AppError('INVALID_CUSTOM_FIELDS', 400, 'A tenant may configure at most 50 custom fields.');
  }

  const seenIds = new Set<string>();
  const validated: CustomFieldDefinition[] = [];

  for (let i = 0; i < fields.length; i++) {
    const raw = fields[i] as any;
    if (!raw || typeof raw !== 'object') {
      throw new AppError('INVALID_CUSTOM_FIELDS', 400, `Custom field at index ${i} must be an object.`);
    }

    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name || name.length > 80) {
      throw new AppError('INVALID_CUSTOM_FIELDS', 400, `Custom field at index ${i} requires a name (1-80 characters).`);
    }

    const idRaw = typeof raw.id === 'string' ? raw.id.trim() : '';
    const id = idRaw || `cf_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
    if (!id || id.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new AppError(
        'INVALID_CUSTOM_FIELDS',
        400,
        `Custom field "${name}" has an invalid id. Use letters, numbers, underscores, or hyphens.`
      );
    }

    if (['__proto__', 'constructor', 'prototype'].includes(id)) throw new AppError('INVALID_CUSTOM_FIELDS', 400, 'Reserved custom field identifier');
    if (raw.required !== undefined && typeof raw.required !== 'boolean') throw new AppError('INVALID_CUSTOM_FIELDS', 400, 'Required flag must be a boolean');
    if (seenIds.has(id)) {
      throw new AppError('INVALID_CUSTOM_FIELDS', 400, `Duplicate custom field id "${id}".`);
    }
    seenIds.add(id);

    const type = raw.type;
    if (!['text', 'number', 'select', 'date'].includes(type)) {
      throw new AppError(
        'INVALID_CUSTOM_FIELDS',
        400,
        `Custom field "${name}" has unsupported type "${String(type)}". Allowed types: text, number, select, date.`
      );
    }

    let options: string[] | undefined = undefined;
    if (type === 'select') {
      if (!Array.isArray(raw.options) || raw.options.length > 100 || raw.options.some((item: unknown) => typeof item !== 'string' || item.trim().length < 1 || item.trim().length > 100)) {
        throw new AppError('INVALID_CUSTOM_FIELDS', 400, `Select field "${name}" must provide an options array.`);
      }
      options = Array.from(
        new Set(
          raw.options
            .map((opt: unknown) => (typeof opt === 'string' ? opt.trim() : ''))
            .filter((opt: string) => opt.length > 0 && opt.length <= 100)
        )
      );
      if (options.length === 0) {
        throw new AppError('INVALID_CUSTOM_FIELDS', 400, `Select field "${name}" must have at least one non-empty option.`);
      }
    }

    validated.push({
      id,
      name,
      type,
      ...(options ? { options } : {}),
      required: Boolean(raw.required),
    });
  }

  return validated;
}

export function validatePipelineStageConfigs(stages: unknown): PipelineStageConfig[] {
  if (!Array.isArray(stages) || stages.length === 0) {
    throw new AppError('INVALID_PIPELINE_STAGES', 400, 'Pipeline configuration must contain at least one stage.');
  }
  if (stages.length > 25) {
    throw new AppError('INVALID_PIPELINE_STAGES', 400, 'Pipeline configuration supports at most 25 stages.');
  }

  const seenIds = new Set<string>();
  const validated: PipelineStageConfig[] = [];

  for (let i = 0; i < stages.length; i++) {
    const raw = stages[i] as any;
    if (!raw || typeof raw !== 'object') {
      throw new AppError('INVALID_PIPELINE_STAGES', 400, `Stage at index ${i} must be an object.`);
    }

    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : title;

    if (!id || id.length > 60) {
      throw new AppError('INVALID_PIPELINE_STAGES', 400, `Stage at index ${i} requires a valid id (1-60 characters).`);
    }
    if (!title || title.length > 60) {
      throw new AppError('INVALID_PIPELINE_STAGES', 400, `Stage "${id}" requires a valid title (1-60 characters).`);
    }

    const normalizedKey = id.toLowerCase();
    if (seenIds.has(normalizedKey)) {
      throw new AppError('INVALID_PIPELINE_STAGES', 400, `Duplicate pipeline stage id "${id}".`);
    }
    seenIds.add(normalizedKey);

    const order = typeof raw.order === 'number' && Number.isFinite(raw.order) ? Math.floor(raw.order) : i;
    const color =
      typeof raw.color === 'string' && /^border-t-[a-z0-9-]+$/.test(raw.color.trim())
        ? raw.color.trim()
        : 'border-t-slate-400';
    const dotBg =
      typeof raw.dotBg === 'string' && /^bg-[a-z0-9-]+$/.test(raw.dotBg.trim())
        ? raw.dotBg.trim()
        : 'bg-slate-400';

    validated.push({ id, title, order, color, dotBg });
  }

  return validated.sort((a, b) => a.order - b.order).map((stage, idx) => ({ ...stage, order: idx }));
}

export function validateTenantRolePermissions(permissions: unknown): RolePermission[] {
  if (!Array.isArray(permissions) || permissions.length === 0) {
    throw new AppError('INVALID_ROLE_PERMISSIONS', 400, 'Role permissions payload must be a non-empty array.');
  }

  const defaultsByRole = new Map(getDefaultTenantRolePermissions().map((p) => [p.role, p]));
  const resultMap = new Map<string, RolePermission>(defaultsByRole);

  for (const raw of permissions as any[]) {
    if (!raw || typeof raw !== 'object' || typeof raw.role !== 'string') {
      throw new AppError('INVALID_ROLE_PERMISSIONS', 400, 'Each role permission entry must include a valid role.');
    }

    const role = normalizeRoleName(raw.role.trim());
    if (PLATFORM_ROLES.has(role) || !TENANT_CONFIGURABLE_ROLES.has(role)) {
      throw new AppError(
        'FORBIDDEN_ROLE_MODIFICATION',
        403,
        `Tenant administrators cannot configure or grant platform role "${raw.role}".`
      );
    }

    const scope = raw.scope as ViewScope;
    if (scope === 'PLATFORM' || !ALLOWED_TENANT_SCOPES.has(scope)) {
      throw new AppError(
        'FORBIDDEN_SCOPE_ESCALATION',
        403,
        `Scope "${String(scope)}" is not permitted for tenant role "${role}".`
      );
    }

    if (!Array.isArray(raw.actions)) {
      throw new AppError('INVALID_ROLE_PERMISSIONS', 400, `Role "${role}" must define an actions array.`);
    }

    const sanitizedActions: Action[] = [];
    for (const act of raw.actions) {
      if (typeof act !== 'string') {
        throw new AppError('INVALID_ROLE_PERMISSIONS', 400, `Invalid action in role "${role}".`);
      }
      if (FORBIDDEN_TENANT_ACTIONS.has(act)) {
        throw new AppError(
          'FORBIDDEN_PRIVILEGE_ESCALATION',
          403,
          `Tenant administrators cannot grant platform or wildcard permission "${act}".`
        );
      }
      if (!ALLOWED_TENANT_ACTIONS.has(act)) {
        throw new AppError('INVALID_ROLE_PERMISSIONS', 400, `Unsupported permission action "${act}".`);
      }
      if (!sanitizedActions.includes(act as Action)) {
        sanitizedActions.push(act as Action);
      }
    }

    // Prevent tenant owner from accidentally locking themselves out of policy management
    if (role === 'owner' && !sanitizedActions.includes('MANAGE_POLICY')) {
      sanitizedActions.push('MANAGE_POLICY');
    }

    const requiresApproval = Array.isArray(raw.requiresApproval)
      ? raw.requiresApproval.filter(
          (a: unknown): a is Action => typeof a === 'string' && ALLOWED_TENANT_ACTIONS.has(a)
        )
      : [];

    resultMap.set(role, {
      role: role as any,
      scope,
      actions: sanitizedActions,
      requiresApproval,
      canViewAllLeads: Boolean(raw.canViewAllLeads ?? (scope === 'COMPANY' || scope === 'SYSTEM')),
      canExportData: Boolean(raw.canExportData ?? sanitizedActions.includes('EXPORT')),
      canManageTemplates: Boolean(raw.canManageTemplates ?? sanitizedActions.includes('MANAGE_POLICY')),
    });
  }

  return Array.from(resultMap.values());
}

export function validateLeadCustomFieldValues(
  incomingValues: unknown,
  definitions: CustomFieldDefinition[],
  existingValues: Record<string, any> = {},
  options: { requireAllRequired?: boolean } = {}
): Record<string, any> {
  if (incomingValues !== undefined && (typeof incomingValues !== 'object' || incomingValues === null || Array.isArray(incomingValues))) {
    throw new AppError('INVALID_CUSTOM_FIELD_VALUES', 400, 'customFields must be a key-value object.');
  }

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const defById = new Map(definitions.map((d) => [d.id, d]));
  const merged = new Map<string, any>();
  for (const [k, v] of Object.entries(existingValues || {})) {
    if (!FORBIDDEN_KEYS.has(k)) {
      merged.set(k, v);
    }
  }
  const incoming = (incomingValues as Record<string, any>) || {};

  for (const [key, rawValue] of Object.entries(incoming)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new AppError('INVALID_CUSTOM_FIELD', 400, `Custom field "${key}" is reserved and not permitted.`);
    }
    const def = defById.get(key);

    // Allow clearing optional/historical fields via null or empty string
    if (rawValue === null || rawValue === '' || rawValue === undefined) {
      if (def?.required) {
        throw new AppError('VALIDATION_ERROR', 400, `Custom field "${def.name}" is required and cannot be cleared.`);
      }
      merged.delete(key);
      continue;
    }

    if (!def) {
      // Built-in lead priority star rating (0-5) persisted inside lead customFields
      if (key === 'rating') {
        const ratingNum = typeof rawValue === 'number' ? rawValue : Number(rawValue);
        if (
          (typeof rawValue !== 'number' && (typeof rawValue !== 'string' || !/^[0-5]$/.test(rawValue.trim()))) ||
          !Number.isInteger(ratingNum) ||
          ratingNum < 0 ||
          ratingNum > 5
        ) {
          throw new AppError('VALIDATION_ERROR', 400, 'Lead rating must be an integer between 0 and 5.');
        }
        merged.set(key, ratingNum);
        continue;
      }
      // Preserve/accept historical keys only if already present on the record; reject unknown arbitrary keys
      if (Object.prototype.hasOwnProperty.call(existingValues, key)) {
        merged.set(key, rawValue);
        continue;
      }
      throw new AppError('INVALID_CUSTOM_FIELD', 400, `Custom field "${key}" is not defined for this tenant.`);
    }

    switch (def.type) {
      case 'text': {
        if (typeof rawValue !== 'string') {
          throw new AppError('VALIDATION_ERROR', 400, `Custom field "${def.name}" must be a string.`);
        }
        const trimmed = rawValue.trim();
        if (trimmed.length === 0) {
          if (def.required) {
            throw new AppError('VALIDATION_ERROR', 400, `Custom field "${def.name}" is required.`);
          }
          merged.delete(key);
        } else if (trimmed.length > 500) {
          throw new AppError('VALIDATION_ERROR', 400, `Custom field "${def.name}" exceeds 500 characters.`);
        } else {
          merged.set(key, trimmed);
        }
        break;
      }
      case 'number': {
        const num = typeof rawValue === 'number' ? rawValue : Number(rawValue);
        if ((typeof rawValue !== 'number' && (typeof rawValue !== 'string' || rawValue.length > 32 || !/^-?\d+(?:\.\d+)?$/.test(rawValue))) || !Number.isFinite(num) || Math.abs(num) > 1e12) {
          throw new AppError('VALIDATION_ERROR', 400, `Custom field "${def.name}" must be a valid number.`);
        }
        merged.set(key, num);
        break;
      }
      case 'select': {
        if (typeof rawValue !== 'string' || !(def.options || []).includes(rawValue)) {
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            `Custom field "${def.name}" must be one of: ${(def.options || []).join(', ')}.`
          );
        }
        merged.set(key, rawValue);
        break;
      }
      case 'date': {
        if (typeof rawValue !== 'string' || Number.isNaN(Date.parse(rawValue))) {
          throw new AppError('VALIDATION_ERROR', 400, `Custom field "${def.name}" must be a valid date string.`);
        }
        merged.set(key, rawValue);
        break;
      }
    }
  }

  if (options.requireAllRequired) {
    for (const def of definitions) {
      if (def.required) {
        const val = merged.get(def.id);
        if (val === undefined || val === null || val === '') {
          throw new AppError('VALIDATION_ERROR', 400, `Required custom field "${def.name}" is missing.`);
        }
      }
    }
  }

  return Object.fromEntries(merged);
}

export const tenantConfigService = {
  async getCustomFields(tenantId: string, executor: any = db): Promise<CustomFieldDefinition[]> {
    const settings = await readTenantSettingsRow(tenantId, executor);
    if (Array.isArray(settings.customFields)) {
      return settings.customFields;
    }
    return [];
  },

  async saveCustomFields(
    tenantId: string,
    fields: unknown,
    securityContext: SecurityContext
  ): Promise<CustomFieldDefinition[]> {
    const validated = validateCustomFieldDefinitions(fields);

    await db.transaction(async (tx) => {
      // Match the job transaction lock order, including absent settings rows.
      const [tenant] = await tx.select({ id: schema.tenants.id }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).for('update');
      if (!tenant) throw new AppError('NO_TENANT_SCOPE', 403, 'Tenant not found');
      const current = await readTenantSettingsRow(tenantId, tx);
      const next: TenantSettingsPayload = {
        ...current,
        customFields: validated,
      };
      await upsertTenantSettingsRow(tx, tenantId, next);

      await auditService.logCritical({
        eventType: AuditEvents.CUSTOM_FIELDS_UPDATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext,
        resourceType: 'TenantSettings',
        resourceId: tenantId,
        action: 'UPDATE_CUSTOM_FIELDS',
        metadata: { fieldCount: validated.length, fieldIds: validated.map((f) => f.id) },
        tx,
      });
    });

    return validated;
  },

  async getPipelineStages(tenantId: string, executor: any = db): Promise<PipelineStageConfig[]> {
    const settings = await readTenantSettingsRow(tenantId, executor);
    if (Array.isArray(settings.pipelineStages) && settings.pipelineStages.length > 0) {
      return [...settings.pipelineStages].sort((a, b) => a.order - b.order);
    }
    return DEFAULT_PIPELINE_STAGES.map((s) => ({ ...s }));
  },

  async savePipelineStages(
    tenantId: string,
    stages: unknown,
    securityContext: SecurityContext
  ): Promise<PipelineStageConfig[]> {
    const validated = validatePipelineStageConfigs(stages);
    const validStageIds = new Set(validated.map((s) => s.id));

    await db.transaction(async (tx) => {
      // Match the job transaction lock order, including absent settings rows.
      const [tenant] = await tx.select({ id: schema.tenants.id }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).for('update');
      if (!tenant) throw new AppError('NO_TENANT_SCOPE', 403, 'Tenant not found');
      // Prevent orphaned leads in removed pipeline stages
      const existingLeads = await tx
        .select({ id: schema.leads.id, stage: schema.leads.stage })
        .from(schema.leads)
        .where(eq(schema.leads.tenantId, tenantId));

      const orphanedStages = Array.from(
        new Set(
          existingLeads
            .map((l: { stage: string }) => l.stage)
            .filter((stage: string) => !validStageIds.has(stage))
        )
      );

      if (orphanedStages.length > 0) {
        throw new AppError(
          'STAGE_IN_USE',
          400,
          `Cannot remove pipeline stage(s) currently assigned to active leads: ${orphanedStages.join(', ')}. Move those leads to another stage first.`
        );
      }

      const current = await readTenantSettingsRow(tenantId, tx);
      const next: TenantSettingsPayload = {
        ...current,
        pipelineStages: validated,
      };
      await upsertTenantSettingsRow(tx, tenantId, next);

      await auditService.logCritical({
        eventType: AuditEvents.PIPELINE_CONFIG_UPDATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext,
        resourceType: 'TenantSettings',
        resourceId: tenantId,
        action: 'UPDATE_PIPELINE_STAGES',
        metadata: { stageIds: validated.map((s) => s.id) },
        tx,
      });
    });

    return validated;
  },

  async getEffectiveRolePermissions(tenantId?: string): Promise<RolePermission[]> {
    const defaults = getDefaultTenantRolePermissions();
    if (!tenantId) {
      return defaults;
    }

    const settings = await readTenantSettingsRow(tenantId);
    if (!Array.isArray(settings.rolePermissions) || settings.rolePermissions.length === 0) {
      return defaults;
    }

    const merged = new Map<string, RolePermission>(defaults.map((p) => [p.role, p]));
    for (const override of settings.rolePermissions) {
      if (TENANT_CONFIGURABLE_ROLES.has(override.role) && override.scope !== 'PLATFORM') {
        merged.set(override.role, {
          ...override,
          actions: (override.actions || []).filter((a) => !FORBIDDEN_TENANT_ACTIONS.has(a)) as Action[],
        });
      }
    }
    return Array.from(merged.values());
  },

  async hasTenantRoleOverrides(tenantId?: string, executor: any = db): Promise<boolean> {
    if (!tenantId) return false;
    const settings = await readTenantSettingsRow(tenantId, executor);
    return Array.isArray(settings.rolePermissions) && settings.rolePermissions.length > 0;
  },

  async getEffectiveRolePermission(
    role: string,
    tenantId?: string,
    executor: any = db
  ): Promise<RolePermission | undefined> {
    const normalized = normalizeRoleName(role);

    // Platform roles are strictly resolved from global rolePermissions / defaults and cannot be overridden by tenants
    if (PLATFORM_ROLES.has(normalized)) {
      const dbRecords = await executor
        .select()
        .from(schema.rolePermissions)
        .where(eq(schema.rolePermissions.role, normalized))
        .limit(1);
      if (dbRecords.length > 0) {
        return dbRecords[0] as unknown as RolePermission;
      }
      return DEFAULT_ROLE_PERMISSIONS.find((p) => p.role === normalized);
    }

    if (!TENANT_CONFIGURABLE_ROLES.has(normalized)) {
      return undefined;
    }

    // Tenant-scoped override takes priority when tenantId is present
    if (tenantId) {
      const settings = await readTenantSettingsRow(tenantId, executor);
      if (Array.isArray(settings.rolePermissions)) {
        const tenantPerm = settings.rolePermissions.find((p) => p.role === normalized);
        if (tenantPerm && tenantPerm.scope !== 'PLATFORM') {
          return {
            ...tenantPerm,
            actions: (tenantPerm.actions || []).filter((a) => !FORBIDDEN_TENANT_ACTIONS.has(a)) as Action[],
          };
        }
      }
    }

    // Fallback to global table (sanitized of any platform privileges) then static defaults
    const dbRecords = await executor
      .select()
      .from(schema.rolePermissions)
      .where(eq(schema.rolePermissions.role, normalized))
      .limit(1);

    if (dbRecords.length > 0) {
      const row = dbRecords[0] as unknown as RolePermission;
      if (row.scope === 'PLATFORM') {
        return undefined;
      }
      return {
        ...row,
        actions: ((row.actions as string[]) || []).filter((a) => !FORBIDDEN_TENANT_ACTIONS.has(a)) as Action[],
      };
    }

    const fallback = getDefaultTenantRolePermissions().find((p) => p.role === normalized);
    return fallback;
  },

  async saveRolePermissions(
    tenantId: string,
    permissions: unknown,
    securityContext: SecurityContext
  ): Promise<RolePermission[]> {
    const validated = validateTenantRolePermissions(permissions);

    await db.transaction(async (tx) => {
      // Match the job transaction lock order, including absent settings rows.
      const [tenant] = await tx.select({ id: schema.tenants.id }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).for('update');
      if (!tenant) throw new AppError('NO_TENANT_SCOPE', 403, 'Tenant not found');
      const current = await readTenantSettingsRow(tenantId, tx);
      const existingEffective = Array.isArray(current.rolePermissions) && current.rolePermissions.length > 0
        ? current.rolePermissions
        : getDefaultTenantRolePermissions();
      const actorPerm = await this.getEffectiveRolePermission(
        String(securityContext.actorRole || ''),
        tenantId,
        tx
      );
      if (!actorPerm) {
        throw new AppError('FORBIDDEN_ROLE_MODIFICATION', 403, 'Unable to verify actor permissions for role update.');
      }
      enforceRoleDelegationOnPolicyUpdate(
        String(securityContext.actorRole || ''),
        actorPerm,
        existingEffective,
        validated
      );

      const next: TenantSettingsPayload = {
        ...current,
        rolePermissions: validated,
      };
      await upsertTenantSettingsRow(tx, tenantId, next);

      await auditService.logCritical({
        eventType: AuditEvents.ROLE_PERMISSIONS_UPDATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext,
        resourceType: 'TenantSettings',
        resourceId: tenantId,
        action: 'UPDATE_ROLE_PERMISSIONS',
        metadata: { roles: validated.map((p) => p.role) },
        tx,
      });
    });

    return validated;
  },

  async isValidStageForTenant(tenantId: string, stage: string, executor: any = db): Promise<boolean> {
    const stages = await this.getPipelineStages(tenantId, executor);
    return stages.some((s) => s.id === stage);
  },

  async getDefaultStageForTenant(tenantId: string): Promise<string> {
    const stages = await this.getPipelineStages(tenantId);
    return stages[0]?.id || 'New';
  },
};
