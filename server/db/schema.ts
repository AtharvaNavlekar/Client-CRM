import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, boolean, jsonb, integer, bigint, real, index, unique, uniqueIndex, foreignKey, check, pgPolicy } from 'drizzle-orm/pg-core';

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(), // Session ID
  userId: text('user_id').notNull(),
  tenantId: text('tenant_id'), // Optional for platform staff
  tokenFamilyId: text('token_family_id').notNull(),
  refreshTokenHash: text('refresh_token_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true, mode: 'string' }).notNull(),
  mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true, mode: 'string' }),
  mfaSetupOnly: boolean('mfa_setup_only').notNull().default(false),
  rememberSession: boolean('remember_session').notNull().default(false),
  revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
  revokeReason: text('revoke_reason'),
  createdIp: text('created_ip'),
  lastUsedIp: text('last_used_ip'),
  createdUserAgent: text('created_user_agent'),
  lastUsedUserAgent: text('last_used_user_agent')
}, (table) => {
  return {
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '') AND user_id = NULLIF(current_setting('dialpulse.actor_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '') AND user_id = NULLIF(current_setting('dialpulse.actor_id', true), '')") }),
  controlScopePolicy: pgPolicy("dialpulse_control_scope", { as: 'permissive', for: 'all', to: "dialpulse_control_runtime", using: sql.raw("true"), withCheck: sql.raw("true") }),
    userIdIdx: index('idx_sessions_user_id').on(table.userId),
    tokenFamilyIdIdx: index('idx_sessions_token_family_id').on(table.tokenFamilyId),
    refreshTokenHashIdx: index('idx_sessions_refresh_token_hash').on(table.refreshTokenHash)
  };
}).enableRLS();

export const tenants = pgTable('tenants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  status: text('status').notNull(), // 'active' | 'suspended' | 'trial' | 'provisioning'
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }),
  suspendedAt: timestamp('suspended_at', { withTimezone: true, mode: 'string' }),
  suspensionReason: text('suspension_reason'),
  tier: text('tier'), // 'starter' | 'growth' | 'enterprise'
  primaryContactName: text('primary_contact_name'),
  primaryContactEmail: text('primary_contact_email'),
  leadCap: integer('lead_cap'),
  userCap: integer('user_cap'),
  timezone: text('timezone').default('Asia/Kolkata'), // IANA timezone for compliance
}, () => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  controlScopePolicy: pgPolicy("dialpulse_control_scope", { as: 'permissive', for: 'all', to: "dialpulse_control_runtime", using: sql.raw("true"), withCheck: sql.raw("true") }),
})).enableRLS();

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'), // optional for global platform staff
  name: text('name').notNull(),
  email: text('email').notNull(),
  role: text('role').notNull(),
  isPlatformStaff: boolean('is_platform_staff').default(false),
  passwordHash: text('password_hash'),
  avatar: text('avatar'),
  title: text('title'),
  phone: text('phone'),
  teamId: text('team_id'),
  managesTeamIds: jsonb('manages_team_ids'), // array of strings
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  controlScopePolicy: pgPolicy("dialpulse_control_scope", { as: 'permissive', for: 'all', to: "dialpulse_control_runtime", using: sql.raw("true"), withCheck: sql.raw("true") }),
    usersTenantIdIdUnique: unique('users_tenant_id_id_unique').on(table.tenantId, table.id),
    usersTenantFk: foreignKey({ name: 'users_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    usersTenantTeamFk: foreignKey({ name: 'users_tenant_team_fk', columns: [table.tenantId, table.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    usersTeamRequiresTenant: check('users_team_requires_tenant', sql.raw("\"team_id\" IS NULL OR \"tenant_id\" IS NOT NULL"))
})).enableRLS();

export const mfaFactors = pgTable('mfa_factors', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  encryptedSecret: text('encrypted_secret').notNull(),
  enabledAt: timestamp('enabled_at', { withTimezone: true, mode: 'string' }),
  pendingExpiresAt: timestamp('pending_expires_at', { withTimezone: true, mode: 'string' }).notNull(),
  pendingEncryptedSecret: text('pending_encrypted_secret'),
  pendingSessionId: text('pending_session_id'),
  recoveryHashes: jsonb('recovery_hashes').$type<string[]>().notNull().default([]),
  lastCounter: integer('last_counter').notNull().default(-1)
}, () => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("user_id = NULLIF(current_setting('dialpulse.actor_id', true), '') AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id AND u.tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''))"), withCheck: sql.raw("user_id = NULLIF(current_setting('dialpulse.actor_id', true), '') AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id AND u.tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''))") }),
  controlScopePolicy: pgPolicy("dialpulse_control_scope", { as: 'permissive', for: 'all', to: "dialpulse_control_runtime", using: sql.raw("true"), withCheck: sql.raw("true") }),
})).enableRLS();

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  location: text('location').notNull(),
  tenantId: text('tenant_id'),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
    teamsTenantIdIdUnique: unique('teams_tenant_id_id_unique').on(table.tenantId, table.id),
    teamsTenantFk: foreignKey({ name: 'teams_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    teamsTenantRequired: check('teams_tenant_required', sql.raw("\"tenant_id\" IS NOT NULL"))
})).enableRLS();

export const tenantLeadKeys = pgTable('tenant_lead_keys', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdIdUnique: unique('tenant_lead_keys_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantFk: foreignKey({ name: 'tenant_lead_keys_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] })
})).enableRLS();

export const leads = pgTable('leads', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  source: text('source').notNull(),
  stage: text('stage').notNull(),
  assignedRepId: text('assigned_rep_id').notNull(),
  assignedRepName: text('assigned_rep_name'),
  teamId: text('team_id'),
  createdDate: timestamp('created_date', { withTimezone: true, mode: 'string' }).notNull(),
  lastContactDate: timestamp('last_contact_date', { withTimezone: true, mode: 'string' }),
  notes: text('notes'),
  industry: text('industry'),
  value: real('value'),
  callbackReminder: timestamp('callback_reminder', { withTimezone: true, mode: 'string' }),
  email: text('email'),
  fatigueStatus: text('fatigue_status'), // 'normal' | 'near_cap' | 'capped'
  contactAttempts7d: jsonb('contact_attempts_7d'),
  blockedReason: text('blocked_reason'),
  preferences: jsonb('preferences'),
  declaredCallReason: text('declared_call_reason'),
  assignedCampaign: text('assigned_campaign'),
  version: integer('version').default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }),
  customFields: jsonb('custom_fields'),
}, (table) => {
  return {
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
    leadsTenantIdIdUnique: unique('leads_tenant_id_id_unique').on(table.tenantId, table.id),
    leadsTenantIdentityFk: foreignKey({ name: 'leads_tenant_identity_fk', columns: [table.tenantId, table.id], foreignColumns: [tenantLeadKeys.tenantId, tenantLeadKeys.id] }),
    leadsTenantFk: foreignKey({ name: 'leads_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    leadsTenantAssigneeFk: foreignKey({ name: 'leads_tenant_assignee_fk', columns: [table.tenantId, table.assignedRepId], foreignColumns: [users.tenantId, users.id] }),
    leadsTenantTeamFk: foreignKey({ name: 'leads_tenant_team_fk', columns: [table.tenantId, table.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    leadsTenantRequired: check('leads_tenant_required', sql.raw("\"tenant_id\" IS NOT NULL")),
    tenantStageIdx: index('idx_leads_tenant_stage').on(table.tenantId, table.stage),
    tenantRepIdx: index('idx_leads_tenant_rep').on(table.tenantId, table.assignedRepId),
    tenantCreatedIdx: index('idx_leads_tenant_created').on(table.tenantId, table.createdDate),
    tenantTeamIdx: index('idx_leads_tenant_team').on(table.tenantId, table.teamId)
  };
}).enableRLS();

export const calls = pgTable('calls', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  leadId: text('lead_id').notNull(),
  leadName: text('lead_name'),
  leadPhone: text('lead_phone'),
  repId: text('rep_id').notNull(),
  repName: text('rep_name'),
  timestamp: timestamp('timestamp', { withTimezone: true, mode: 'string' }).notNull(),
  duration: integer('duration').notNull(),
  outcome: text('outcome').notNull(),
  teamId: text('team_id'),
  complianceFlags: jsonb('compliance_flags'),
  notes: text('notes').notNull(),
  recordingSimulated: boolean('recording_simulated'),
}, (table) => {
  return {
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
    callsTenantRequired: check('calls_tenant_required', sql.raw("\"tenant_id\" IS NOT NULL")),
    callsTenantFk: foreignKey({ name: 'calls_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    callsTenantLeadFk: foreignKey({ name: 'calls_tenant_lead_fk', columns: [table.tenantId, table.leadId], foreignColumns: [tenantLeadKeys.tenantId, tenantLeadKeys.id] }),
    callsTenantRepFk: foreignKey({ name: 'calls_tenant_rep_fk', columns: [table.tenantId, table.repId], foreignColumns: [users.tenantId, users.id] }),
    callsTenantTeamFk: foreignKey({ name: 'calls_tenant_team_fk', columns: [table.tenantId, table.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    tenantLeadIdx: index('idx_calls_tenant_lead').on(table.tenantId, table.leadId),
    tenantRepIdx: index('idx_calls_tenant_rep').on(table.tenantId, table.repId),
    tenantTimeIdx: index('idx_calls_tenant_time').on(table.tenantId, table.timestamp)
  };
}).enableRLS();

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  leadId: text('lead_id').notNull(),
  direction: text('direction').notNull(),
  repId: text('rep_id'),
  teamId: text('team_id'),
  channel: text('channel'),
  text: text('text').notNull(),
  timestamp: timestamp('timestamp', { withTimezone: true, mode: 'string' }).notNull(),
  deliveryStatus: text('delivery_status'),
  status: text('status'),
  retryCount: integer('retry_count'),
}, (table) => {
  return {
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
    messagesTenantRequired: check('messages_tenant_required', sql.raw("\"tenant_id\" IS NOT NULL")),
    messagesTenantFk: foreignKey({ name: 'messages_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    messagesTenantLeadFk: foreignKey({ name: 'messages_tenant_lead_fk', columns: [table.tenantId, table.leadId], foreignColumns: [tenantLeadKeys.tenantId, tenantLeadKeys.id] }),
    messagesTenantRepFk: foreignKey({ name: 'messages_tenant_rep_fk', columns: [table.tenantId, table.repId], foreignColumns: [users.tenantId, users.id] }),
    messagesTenantTeamFk: foreignKey({ name: 'messages_tenant_team_fk', columns: [table.tenantId, table.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    tenantLeadIdx: index('idx_messages_tenant_lead').on(table.tenantId, table.leadId),
    tenantTimeIdx: index('idx_messages_tenant_time').on(table.tenantId, table.timestamp)
  };
}).enableRLS();

export const tickets = pgTable('tickets', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  subject: text('subject').notNull(),
  status: text('status').notNull(),
  createdDate: timestamp('created_date', { withTimezone: true, mode: 'string' }).notNull(),
  slaDueTime: timestamp('sla_due_time', { withTimezone: true, mode: 'string' }).notNull(),
  priority: text('priority').notNull(),
  leadId: text('lead_id'),
  leadName: text('lead_name'),
  assignedRepId: text('assigned_rep_id'),
}, (table) => {
  return {
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
    ticketsTenantRequired: check('tickets_tenant_required', sql.raw("\"tenant_id\" IS NOT NULL")),
    ticketsTenantFk: foreignKey({ name: 'tickets_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    ticketsTenantLeadFk: foreignKey({ name: 'tickets_tenant_lead_fk', columns: [table.tenantId, table.leadId], foreignColumns: [tenantLeadKeys.tenantId, tenantLeadKeys.id] }),
    ticketsTenantRepFk: foreignKey({ name: 'tickets_tenant_rep_fk', columns: [table.tenantId, table.assignedRepId], foreignColumns: [users.tenantId, users.id] }),
    tenantStatusIdx: index('idx_tickets_tenant_status').on(table.tenantId, table.status),
    tenantRepIdx: index('idx_tickets_tenant_rep').on(table.tenantId, table.assignedRepId),
    tenantLeadIdx: index('idx_tickets_tenant_lead').on(table.tenantId, table.leadId)
  };
}).enableRLS();

export const ticketReplies = pgTable('ticket_replies', {
  id: text('id').primaryKey(),
  ticketId: text('ticket_id').notNull(),
  sender: text('sender').notNull(),
  senderRole: text('sender_role').notNull(),
  text: text('text').notNull(),
  timestamp: timestamp('timestamp', { withTimezone: true, mode: 'string' }).notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id AND t.tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''))"), withCheck: sql.raw("EXISTS (SELECT 1 FROM public.tickets t WHERE t.id = ticket_id AND t.tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), ''))") }),
    ticketRepliesTicketFk: foreignKey({ name: 'ticket_replies_ticket_fk', columns: [table.ticketId], foreignColumns: [tickets.id] })
})).enableRLS();

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'string' }).notNull(),
  requestId: text('request_id').notNull(),
  eventType: text('event_type').notNull(),
  outcome: text('outcome').notNull(), // 'SUCCESS' | 'DENIED' | 'FAILURE' | 'EXPIRED' | 'REVOKED'
  actorUserId: text('actor_user_id').notNull(),
  actorRole: text('actor_role').notNull(),
  actorTenantId: text('actor_tenant_id'),
  actingAsUserId: text('acting_as_user_id'),
  impersonationSessionId: text('impersonation_session_id'),
  tenantId: text('tenant_id'),
  resourceType: text('resource_type'),
  resourceId: text('resource_id'),
  action: text('action'),
  reason: text('reason'),
  ip: text('ip'),
  userAgent: text('user_agent'),
  metadata: jsonb('metadata')
}, (table) => {
  return {
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  controlScopePolicy: pgPolicy("dialpulse_control_scope", { as: 'permissive', for: 'all', to: "dialpulse_control_runtime", using: sql.raw("true"), withCheck: sql.raw("true") }),
    tenantTimeIdx: index('idx_audit_tenant_time').on(table.tenantId, table.occurredAt),
    actorTimeIdx: index('idx_audit_actor_time').on(table.actorUserId, table.occurredAt),
    actingAsTimeIdx: index('idx_audit_acting_as_time').on(table.actingAsUserId, table.occurredAt),
    eventTimeIdx: index('idx_audit_event_time').on(table.eventType, table.occurredAt),
    requestIdx: index('idx_audit_request').on(table.requestId)
  };
}).enableRLS();

export const impersonationSessions = pgTable('impersonation_sessions', {
  id: text('id').primaryKey(),
  platformUserId: text('platform_user_id').notNull(),
  platformUserName: text('platform_user_name').notNull(),
  platformUserRole: text('platform_user_role').notNull(),
  targetTenantId: text('target_tenant_id').notNull(),
  targetTenantName: text('target_tenant_name').notNull(),
  targetUserId: text('target_user_id').notNull(),
  targetUserName: text('target_user_name').notNull(),
  targetUserRole: text('target_user_role').notNull(),
  reason: text('reason').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
  endedAt: timestamp('ended_at', { withTimezone: true, mode: 'string' }),
  active: boolean('active').notNull(),
  ip: text('ip').notNull(),
});

export const securityAlerts = pgTable('security_alerts', {
  id: text('id').primaryKey(),
  timestamp: timestamp('timestamp', { withTimezone: true, mode: 'string' }).notNull(),
  type: text('type'),
  title: text('title'),
  description: text('description'),
  severity: text('severity').notNull(),
  tenantId: text('tenant_id'),
  tenantName: text('tenant_name'),
  userId: text('user_id'),
  userName: text('user_name'),
  ip: text('ip'),
  sourceIp: text('source_ip'),
  details: text('details'),
  path: text('path'),
  resolved: boolean('resolved').default(false),
});

export const billingRecords = pgTable('billing_records', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  invoiceId: text('invoice_id').notNull(),
  amount: real('amount').notNull(),
  currency: text('currency').notNull(),
  status: text('status').notNull(),
  dueDate: timestamp('due_date', { withTimezone: true, mode: 'string' }).notNull(),
  paidAt: timestamp('paid_at', { withTimezone: true, mode: 'string' }),
});

export const featureFlags = pgTable('feature_flags', {
  id: text('id').primaryKey(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  enabledGlobally: boolean('enabled_globally').notNull(),
  enabledForTenantIds: jsonb('enabled_for_tenant_ids'), // string[]
  rolloutPercentage: integer('rollout_percentage'),
});

export const customFields = pgTable('custom_fields', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  options: jsonb('options'), // string[]
  required: boolean('required'),
});

export const rolePermissions = pgTable('role_permissions', {
  role: text('role').primaryKey(),
  scope: text('scope').notNull(),
  actions: jsonb('actions').notNull(), // string[]
  requiresApproval: jsonb('requires_approval'), // string[]
  canViewAllLeads: boolean('can_view_all_leads'),
  canExportData: boolean('can_export_data'),
  canManageTemplates: boolean('can_manage_templates'),
});

export const pipelineStages = pgTable('pipeline_stages', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  order: integer('order').notNull(),
  color: text('color').notNull(),
  dotBg: text('dot_bg').notNull(),
});

export const complianceRules = pgTable('compliance_rules', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  callCapMaxAttempts: integer('call_cap_max_attempts').notNull(),
  callCapDays: integer('call_cap_days').notNull(),
  whatsAppCapMaxAttempts: integer('whats_app_cap_max_attempts').notNull(),
  whatsAppCapDays: integer('whats_app_cap_days').notNull(),
  smsCapMaxAttempts: integer('sms_cap_max_attempts').notNull(),
  smsCapDays: integer('sms_cap_days').notNull(),
  quietHoursEnabled: boolean('quiet_hours_enabled').notNull(),
  quietHoursStart: text('quiet_hours_start').notNull(),
  quietHoursEnd: text('quiet_hours_end').notNull(),
  enforceTimezone: text('enforce_timezone').notNull(),
  timezone: text('timezone').notNull().default('Asia/Kolkata'), // IANA timezone
  dncEnforcement: boolean('dnc_enforcement').notNull().default(true),
  optOutEnforcement: boolean('opt_out_enforcement').notNull().default(true),
  pauseEnforcement: boolean('pause_enforcement').notNull().default(true),
  preferredChannelEnforcement: boolean('preferred_channel_enforcement').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }),
  updatedBy: text('updated_by'),
  version: integer('version').notNull().default(1),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  controlScopePolicy: pgPolicy("dialpulse_control_scope", { as: 'permissive', for: 'all', to: "dialpulse_control_runtime", using: sql.raw("true"), withCheck: sql.raw("true") }),
    complianceRulesTenantFk: foreignKey({ name: 'compliance_rules_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] })
})).enableRLS();

export const jobs = pgTable('jobs', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  status: text('status').notNull(), // 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'RETRYING' | 'CANCEL_REQUESTED' | 'CANCELLED'
  tenantId: text('tenant_id').notNull(),
  createdBy: text('created_by').notNull(),
  actingAsUserId: text('acting_as_user_id'),
  queueJobId: text('queue_job_id'),
  progress: integer('progress').default(0),
  resultMetadata: jsonb('result_metadata'),
  errorDetails: jsonb('error_details'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
  failedAt: timestamp('failed_at', { withTimezone: true, mode: 'string' })
}, (table) => {
  return {
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  controlScopePolicy: pgPolicy("dialpulse_control_scope", { as: 'permissive', for: 'all', to: "dialpulse_control_runtime", using: sql.raw("true"), withCheck: sql.raw("true") }),
    jobsTenantFk: foreignKey({ name: 'jobs_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    jobsTenantCreatorFk: foreignKey({ name: 'jobs_tenant_creator_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
    tenantStatusIdx: index('idx_jobs_tenant_status').on(table.tenantId, table.status),
    tenantTypeIdx: index('idx_jobs_tenant_type').on(table.tenantId, table.type),
    queueJobIdIdx: index('idx_jobs_queue_job_id').on(table.queueJobId)
  };
}).enableRLS();

export const aiUsage = pgTable('ai_usage', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  userId: text('user_id').notNull(),
  model: text('model').notNull(),
  action: text('action').notNull(),
  cost: real('cost').notNull().default(0), // Approximation
  tokens: integer('tokens').notNull().default(0),
  occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'string' }).notNull(),
}, (table) => {
  return {
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
    aiUsageTenantFk: foreignKey({ name: 'ai_usage_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    aiUsageTenantUserFk: foreignKey({ name: 'ai_usage_tenant_user_fk', columns: [table.tenantId, table.userId], foreignColumns: [users.tenantId, users.id] }),
    tenantTimeIdx: index('idx_ai_usage_tenant_time').on(table.tenantId, table.occurredAt)
  };
}).enableRLS();

export const tenantSettings = pgTable('tenant_settings', {
  tenantId: text('tenant_id').primaryKey(),
  settings: jsonb('settings').notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  controlScopePolicy: pgPolicy("dialpulse_control_scope", { as: 'permissive', for: 'all', to: "dialpulse_control_runtime", using: sql.raw("true"), withCheck: sql.raw("true") }),
    tenantSettingsTenantFk: foreignKey({ name: 'tenant_settings_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] })
})).enableRLS();

// Per-actor request deduplication; no auth credentials or media stored here.
export const requestReceipts = pgTable('request_receipts', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  actorId: text('actor_id').notNull(),
  requestHash: text('request_hash').notNull(),
  response: jsonb('response').notNull(),
  statusCode: integer('status_code').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull()
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_receipt_actor_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '') AND actor_id = NULLIF(current_setting('dialpulse.actor_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '') AND actor_id = NULLIF(current_setting('dialpulse.actor_id', true), '')") }),
  tenantActorFk: foreignKey({ name: 'request_receipts_tenant_actor_fk', columns: [table.tenantId, table.actorId], foreignColumns: [users.tenantId, users.id] }),
  expiryIdx: index('request_receipts_expiry_idx').on(table.tenantId, table.actorId, table.expiresAt)
})).enableRLS();

// ============================================================================
// DP-CRM-002-A: AUTOMOTIVE FINANCE — TENANT-CONFIGURABLE LOAN PRODUCTS
// Monetary limits use exact integer minor units (e.g. INR paise). No lender
// rates or unapproved eligibility thresholds are auto-populated.
// ============================================================================

export const loanProducts = pgTable('loan_products', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull().default(''),
  status: text('status').notNull().default('inactive'),
  currency: text('currency').notNull().default('INR'),
  minAmountMinor: bigint('min_amount_minor', { mode: 'number' }).notNull(),
  maxAmountMinor: bigint('max_amount_minor', { mode: 'number' }).notNull(),
  minTenureMonths: integer('min_tenure_months').notNull(),
  maxTenureMonths: integer('max_tenure_months').notNull(),
  interestRateType: text('interest_rate_type').notNull().default('unconfigured'),
  applicableCustomerCategories: jsonb('applicable_customer_categories').$type<string[]>().notNull().default([]),
  currentRevisionNumber: integer('current_revision_number').notNull().default(1),
  currentRevisionId: text('current_revision_id'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdentityUnique: unique('loan_products_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantCodeUnique: unique('loan_products_tenant_code_unique').on(table.tenantId, table.code),
  tenantFk: foreignKey({ name: 'loan_products_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  createdByFk: foreignKey({ name: 'loan_products_tenant_created_by_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
  updatedByFk: foreignKey({ name: 'loan_products_tenant_updated_by_fk', columns: [table.tenantId, table.updatedBy], foreignColumns: [users.tenantId, users.id] }),
  tenantStatusIdx: index('idx_loan_products_tenant_status').on(table.tenantId, table.status),
  tenantCategoryIdx: index('idx_loan_products_tenant_category').on(table.tenantId, table.category),
  categoryCheck: check('loan_products_category_check', sql`${table.category} IN ('personal_loan','business_loan','car_personal_loan','car_loan','used_car_loan','car_loan_top_up','loan_against_car','custom_loan_product')`),
  statusCheck: check('loan_products_status_check', sql`${table.status} IN ('active','inactive')`),
  amountBoundsCheck: check('loan_products_amount_bounds_check', sql`${table.minAmountMinor} >= 0 AND ${table.maxAmountMinor} >= ${table.minAmountMinor}`),
  tenureBoundsCheck: check('loan_products_tenure_bounds_check', sql`${table.minTenureMonths} >= 1 AND ${table.maxTenureMonths} >= ${table.minTenureMonths} AND ${table.maxTenureMonths} <= 600`),
  rateTypeCheck: check('loan_products_rate_type_check', sql`${table.interestRateType} IN ('unconfigured','fixed','reducing_balance','floating','flat','hybrid')`),
  revisionCheck: check('loan_products_revision_check', sql`${table.currentRevisionNumber} >= 1 AND ${table.version} >= 1`),
})).enableRLS();

export const loanProductPolicyRevisions = pgTable('loan_product_policy_revisions', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  productId: text('product_id').notNull(),
  revisionNumber: integer('revision_number').notNull(),
  status: text('status').notNull().default('active'),
  changeSummary: text('change_summary').notNull().default(''),
  currency: text('currency').notNull().default('INR'),
  minAmountMinor: bigint('min_amount_minor', { mode: 'number' }).notNull(),
  maxAmountMinor: bigint('max_amount_minor', { mode: 'number' }).notNull(),
  minTenureMonths: integer('min_tenure_months').notNull(),
  maxTenureMonths: integer('max_tenure_months').notNull(),
  interestRateType: text('interest_rate_type').notNull().default('unconfigured'),
  applicableCustomerCategories: jsonb('applicable_customer_categories').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  createdBy: text('created_by').notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdentityUnique: unique('lp_revisions_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantProductIdentityUnique: unique('lp_revisions_tenant_product_id_unique').on(table.tenantId, table.productId, table.id),
  productRevisionUnique: unique('lp_revisions_product_rev_unique').on(table.tenantId, table.productId, table.revisionNumber),
  tenantFk: foreignKey({ name: 'lp_revisions_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  productFk: foreignKey({ name: 'lp_revisions_tenant_product_fk', columns: [table.tenantId, table.productId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }).onDelete('cascade'),
  createdByFk: foreignKey({ name: 'lp_revisions_tenant_created_by_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
  productIdx: index('idx_lp_revisions_product').on(table.tenantId, table.productId, table.revisionNumber),
  statusCheck: check('lp_revisions_status_check', sql`${table.status} IN ('active','superseded')`),
  amountBoundsCheck: check('lp_revisions_amount_bounds_check', sql`${table.minAmountMinor} >= 0 AND ${table.maxAmountMinor} >= ${table.minAmountMinor}`),
  tenureBoundsCheck: check('lp_revisions_tenure_bounds_check', sql`${table.minTenureMonths} >= 1 AND ${table.maxTenureMonths} >= ${table.minTenureMonths} AND ${table.maxTenureMonths} <= 600`),
  revisionNumberCheck: check('lp_revisions_number_check', sql`${table.revisionNumber} >= 1`),
})).enableRLS();

export const loanProductEligibilityRules = pgTable('loan_product_eligibility_rules', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  productId: text('product_id').notNull(),
  revisionId: text('revision_id').notNull(),
  ruleKey: text('rule_key').notNull(),
  label: text('label').notNull(),
  ruleType: text('rule_type').notNull(),
  operator: text('operator').notNull(),
  ruleValue: jsonb('rule_value'),
  unit: text('unit'),
  isMandatory: boolean('is_mandatory').notNull().default(true),
  enabled: boolean('enabled').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  revisionRuleUnique: unique('lp_eligibility_rev_rule_unique').on(table.tenantId, table.revisionId, table.ruleKey),
  tenantFk: foreignKey({ name: 'lp_eligibility_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  productFk: foreignKey({ name: 'lp_eligibility_tenant_product_fk', columns: [table.tenantId, table.productId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }).onDelete('cascade'),
  revisionFk: foreignKey({ name: 'lp_eligibility_tenant_revision_fk', columns: [table.tenantId, table.revisionId], foreignColumns: [loanProductPolicyRevisions.tenantId, loanProductPolicyRevisions.id] }).onDelete('cascade'),
  revisionOrderIdx: index('idx_lp_eligibility_revision').on(table.tenantId, table.revisionId, table.sortOrder),
  ruleTypeCheck: check('lp_eligibility_rule_type_check', sql`${table.ruleType} IN ('customer_category','income','age','employment','vehicle_age','credit_bureau','ltv','custom')`),
  operatorCheck: check('lp_eligibility_operator_check', sql`${table.operator} IN ('eq','neq','gt','gte','lt','lte','in','between','boolean','manual_review')`),
})).enableRLS();

export const loanProductDocumentRequirements = pgTable('loan_product_document_requirements', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  productId: text('product_id').notNull(),
  revisionId: text('revision_id').notNull(),
  documentCode: text('document_code').notNull(),
  documentName: text('document_name').notNull(),
  category: text('category').notNull(),
  mandatory: boolean('mandatory').notNull().default(true),
  applicableCustomerCategories: jsonb('applicable_customer_categories').$type<string[]>().notNull().default([]),
  stageKey: text('stage_key'),
  description: text('description'),
  enabled: boolean('enabled').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  revisionCodeUnique: unique('lp_documents_rev_code_unique').on(table.tenantId, table.revisionId, table.documentCode),
  tenantFk: foreignKey({ name: 'lp_documents_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  productFk: foreignKey({ name: 'lp_documents_tenant_product_fk', columns: [table.tenantId, table.productId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }).onDelete('cascade'),
  revisionFk: foreignKey({ name: 'lp_documents_tenant_revision_fk', columns: [table.tenantId, table.revisionId], foreignColumns: [loanProductPolicyRevisions.tenantId, loanProductPolicyRevisions.id] }).onDelete('cascade'),
  revisionOrderIdx: index('idx_lp_documents_revision').on(table.tenantId, table.revisionId, table.sortOrder),
  categoryCheck: check('lp_documents_category_check', sql`${table.category} IN ('identity','address','income','banking','vehicle','business','collateral','other')`),
})).enableRLS();

export const loanProductWorkflowStages = pgTable('loan_product_workflow_stages', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  productId: text('product_id').notNull(),
  revisionId: text('revision_id').notNull(),
  stageKey: text('stage_key').notNull(),
  stageName: text('stage_name').notNull(),
  stageOrder: integer('stage_order').notNull(),
  stageType: text('stage_type').notNull(),
  ownerRole: text('owner_role').notNull(),
  slaHours: integer('sla_hours'),
  requiresApproval: boolean('requires_approval').notNull().default(false),
  enabled: boolean('enabled').notNull().default(true),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  revisionStageUnique: unique('lp_workflow_rev_stage_unique').on(table.tenantId, table.revisionId, table.stageKey),
  tenantFk: foreignKey({ name: 'lp_workflow_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  productFk: foreignKey({ name: 'lp_workflow_tenant_product_fk', columns: [table.tenantId, table.productId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }).onDelete('cascade'),
  revisionFk: foreignKey({ name: 'lp_workflow_tenant_revision_fk', columns: [table.tenantId, table.revisionId], foreignColumns: [loanProductPolicyRevisions.tenantId, loanProductPolicyRevisions.id] }).onDelete('cascade'),
  revisionOrderIdx: index('idx_lp_workflow_revision').on(table.tenantId, table.revisionId, table.stageOrder),
  stageTypeCheck: check('lp_workflow_stage_type_check', sql`${table.stageType} IN ('intake','profiling','document_collection','eligibility_check','login','sanction','disbursement','handover','custom')`),
  ownerRoleCheck: check('lp_workflow_owner_role_check', sql`${table.ownerRole} IN ('telecaller','tl','tl_head','owner','cto','it')`),
  slaCheck: check('lp_workflow_sla_check', sql`${table.slaHours} IS NULL OR (${table.slaHours} >= 1 AND ${table.slaHours} <= 8760)`),
})).enableRLS();

// ============================================================================
// DP-CRM-002-B01: CUSTOMER FINANCIAL PROFILING FOUNDATION
// Anchors strictly to existing tenant leads (no duplicate customer records),
// links loan enquiries to loan_products + loan_product_policy_revisions, uses
// exact integer minor units (INR paise), and excludes KYC/Aadhaar/PAN and
// eligibility decision columns.
// ============================================================================

export const customerFinancialProfiles = pgTable('customer_financial_profiles', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  leadId: text('lead_id').notNull(),
  customerCategory: text('customer_category').notNull(),
  residenceType: text('residence_type').notNull().default('other'),
  city: text('city'),
  state: text('state'),
  postalCode: text('postal_code'),
  ageYears: integer('age_years'),
  dependentsCount: integer('dependents_count'),
  bankingVintageMonths: integer('banking_vintage_months'),
  primaryBankName: text('primary_bank_name'),
  creditScoreBand: text('credit_score_band').notNull().default('unknown'),
  informationSource: text('information_source').notNull().default('not_recorded'),
  verificationStatus: text('verification_status').notNull().default('unverified'),
  currency: text('currency').notNull().default('INR'),
  monthlyNetIncomeMinor: bigint('monthly_net_income_minor', { mode: 'number' }).notNull().default(0),
  monthlyExistingObligationsMinor: bigint('monthly_existing_obligations_minor', { mode: 'number' }).notNull().default(0),
  profileStatus: text('profile_status').notNull().default('draft'),
  currentRevisionNumber: integer('current_revision_number').notNull().default(1),
  currentRevisionId: text('current_revision_id'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdentityUnique: unique('cfp_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantIdLeadUnique: unique('cfp_tenant_id_lead_unique').on(table.tenantId, table.id, table.leadId),
  tenantLeadUnique: unique('cfp_tenant_lead_unique').on(table.tenantId, table.leadId),
  tenantFk: foreignKey({ name: 'cfp_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  leadFk: foreignKey({ name: 'cfp_tenant_lead_fk', columns: [table.tenantId, table.leadId], foreignColumns: [leads.tenantId, leads.id] }),
  createdByFk: foreignKey({ name: 'cfp_tenant_created_by_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
  updatedByFk: foreignKey({ name: 'cfp_tenant_updated_by_fk', columns: [table.tenantId, table.updatedBy], foreignColumns: [users.tenantId, users.id] }),
  tenantStatusUpdatedIdx: index('idx_cfp_tenant_status_updated').on(table.tenantId, table.profileStatus, table.updatedAt),
  customerCategoryCheck: check('cfp_customer_category_check', sql`${table.customerCategory} IN ('salaried','self_employed_professional','self_employed_business','corporate','partnership','nri','other')`),
  residenceTypeCheck: check('cfp_residence_type_check', sql`${table.residenceType} IN ('owned_self','owned_family','rented','company_provided','other')`),
  informationSourceCheck: check('cfp_information_source_check', sql`${table.informationSource} IN ('not_recorded','customer_reported','staff_entered')`),
  verificationStatusCheck: check('cfp_verification_status_check', sql`${table.verificationStatus} IN ('unverified','customer_confirmed')`),
  creditScoreBandCheck: check('cfp_credit_score_band_check', sql`${table.creditScoreBand} IN ('unknown','below_600','600_649','650_699','700_749','750_plus')`),
  profileStatusCheck: check('cfp_profile_status_check', sql`${table.profileStatus} IN ('draft','active','archived')`),
  currencyCheck: check('cfp_currency_check', sql`${table.currency} IN ('INR','USD','AED','GBP','EUR','SGD')`),
  ageCheck: check('cfp_age_check', sql`${table.ageYears} IS NULL OR (${table.ageYears} >= 18 AND ${table.ageYears} <= 100)`),
  dependentsCheck: check('cfp_dependents_check', sql`${table.dependentsCount} IS NULL OR (${table.dependentsCount} >= 0 AND ${table.dependentsCount} <= 20)`),
  bankingVintageCheck: check('cfp_banking_vintage_check', sql`${table.bankingVintageMonths} IS NULL OR (${table.bankingVintageMonths} >= 0 AND ${table.bankingVintageMonths} <= 720)`),
  moneyBoundsCheck: check('cfp_money_bounds_check', sql`${table.monthlyNetIncomeMinor} >= 0 AND ${table.monthlyExistingObligationsMinor} >= 0`),
  revisionVersionCheck: check('cfp_revision_version_check', sql`${table.currentRevisionNumber} >= 1 AND ${table.version} >= 1`),
})).enableRLS();

export const customerLoanEnquiries = pgTable('customer_loan_enquiries', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  leadId: text('lead_id').notNull(),
  financialProfileId: text('financial_profile_id').notNull(),
  loanProductId: text('loan_product_id').notNull(),
  policyRevisionId: text('policy_revision_id').notNull(),
  enquiryCode: text('enquiry_code').notNull(),
  status: text('status').notNull().default('draft'),
  currency: text('currency').notNull().default('INR'),
  requestedAmountMinor: bigint('requested_amount_minor', { mode: 'number' }).notNull(),
  requestedTenureMonths: integer('requested_tenure_months').notNull(),
  downPaymentMinor: bigint('down_payment_minor', { mode: 'number' }),
  purposeNotes: text('purpose_notes').notNull().default(''),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdentityUnique: unique('cle_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantProfileIdUnique: unique('cle_tenant_profile_id_unique').on(table.tenantId, table.financialProfileId, table.id),
  tenantCodeUnique: unique('cle_tenant_code_unique').on(table.tenantId, table.enquiryCode),
  tenantFk: foreignKey({ name: 'cle_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  leadFk: foreignKey({ name: 'cle_tenant_lead_fk', columns: [table.tenantId, table.leadId], foreignColumns: [leads.tenantId, leads.id] }),
  profileLeadFk: foreignKey({ name: 'cle_tenant_profile_lead_fk', columns: [table.tenantId, table.financialProfileId, table.leadId], foreignColumns: [customerFinancialProfiles.tenantId, customerFinancialProfiles.id, customerFinancialProfiles.leadId] }).onDelete('cascade'),
  productFk: foreignKey({ name: 'cle_tenant_product_fk', columns: [table.tenantId, table.loanProductId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }),
  policyRevisionFk: foreignKey({ name: 'cle_tenant_product_revision_fk', columns: [table.tenantId, table.loanProductId, table.policyRevisionId], foreignColumns: [loanProductPolicyRevisions.tenantId, loanProductPolicyRevisions.productId, loanProductPolicyRevisions.id] }),
  createdByFk: foreignKey({ name: 'cle_tenant_created_by_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
  updatedByFk: foreignKey({ name: 'cle_tenant_updated_by_fk', columns: [table.tenantId, table.updatedBy], foreignColumns: [users.tenantId, users.id] }),
  profileCreatedIdx: index('idx_cle_tenant_profile_created').on(table.tenantId, table.financialProfileId, table.createdAt),
  leadIdx: index('idx_cle_tenant_lead').on(table.tenantId, table.leadId),
  productRevisionIdx: index('idx_cle_tenant_product_revision').on(table.tenantId, table.loanProductId, table.policyRevisionId),
  statusIdx: index('idx_cle_tenant_status').on(table.tenantId, table.status),
  statusCheck: check('cle_status_check', sql`${table.status} IN ('draft','profiling','submitted_for_review','withdrawn','closed')`),
  currencyCheck: check('cle_currency_check', sql`${table.currency} IN ('INR','USD','AED','GBP','EUR','SGD')`),
  amountBoundsCheck: check('cle_amount_bounds_check', sql`${table.requestedAmountMinor} > 0 AND (${table.downPaymentMinor} IS NULL OR ${table.downPaymentMinor} >= 0)`),
  tenureBoundsCheck: check('cle_tenure_bounds_check', sql`${table.requestedTenureMonths} >= 1 AND ${table.requestedTenureMonths} <= 600`),
  versionCheck: check('cle_version_check', sql`${table.version} >= 1`),
})).enableRLS();

export const customerIncomeEmployment = pgTable('customer_income_employment', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  financialProfileId: text('financial_profile_id').notNull(),
  employmentType: text('employment_type').notNull(),
  employerOrBusinessName: text('employer_or_business_name').notNull(),
  industrySector: text('industry_sector'),
  designationOrRole: text('designation_or_role'),
  currentTenureMonths: integer('current_tenure_months'),
  totalExperienceMonths: integer('total_experience_months'),
  currency: text('currency').notNull().default('INR'),
  incomeKnown: boolean('income_known').notNull().default(true),
  grossMonthlyIncomeMinor: bigint('gross_monthly_income_minor', { mode: 'number' }),
  netMonthlyIncomeMinor: bigint('net_monthly_income_minor', { mode: 'number' }),
  annualTurnoverMinor: bigint('annual_turnover_minor', { mode: 'number' }),
  incomeProofAvailability: text('income_proof_availability').notNull().default('not_declared'),
  isPrimary: boolean('is_primary').notNull().default(false),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdentityUnique: unique('cie_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantFk: foreignKey({ name: 'cie_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  profileFk: foreignKey({ name: 'cie_tenant_profile_fk', columns: [table.tenantId, table.financialProfileId], foreignColumns: [customerFinancialProfiles.tenantId, customerFinancialProfiles.id] }).onDelete('cascade'),
  profileActiveIdx: index('idx_cie_tenant_profile_active').on(table.tenantId, table.financialProfileId, table.active),
  singleActivePrimaryIdx: uniqueIndex('idx_cie_single_active_primary').on(table.tenantId, table.financialProfileId).where(sql`${table.active} = true AND ${table.isPrimary} = true`),
  employmentTypeCheck: check('cie_employment_type_check', sql`${table.employmentType} IN ('salaried','self_employed_professional','self_employed_business','corporate','partnership','pension','rental','other')`),
  proofAvailabilityCheck: check('cie_proof_availability_check', sql`${table.incomeProofAvailability} IN ('not_declared','salary_slip_available','itr_available','bank_statement_available','audited_financials_available','other_available')`),
  currencyCheck: check('cie_currency_check', sql`${table.currency} IN ('INR','USD','AED','GBP','EUR','SGD')`),
  incomeBoundsCheck: check('cie_income_bounds_check', sql`((${table.incomeKnown} = false AND ${table.grossMonthlyIncomeMinor} IS NULL AND ${table.netMonthlyIncomeMinor} IS NULL) OR (${table.incomeKnown} = true AND ${table.grossMonthlyIncomeMinor} IS NOT NULL AND ${table.netMonthlyIncomeMinor} IS NOT NULL AND ${table.grossMonthlyIncomeMinor} >= 0 AND ${table.netMonthlyIncomeMinor} >= 0 AND ${table.grossMonthlyIncomeMinor} >= ${table.netMonthlyIncomeMinor})) AND (${table.annualTurnoverMinor} IS NULL OR ${table.annualTurnoverMinor} >= 0)`),
  tenureBoundsCheck: check('cie_tenure_bounds_check', sql`(${table.currentTenureMonths} IS NULL OR (${table.currentTenureMonths} >= 0 AND ${table.currentTenureMonths} <= 720)) AND (${table.totalExperienceMonths} IS NULL OR (${table.totalExperienceMonths} >= 0 AND ${table.totalExperienceMonths} <= 720)) AND (${table.currentTenureMonths} IS NULL OR ${table.totalExperienceMonths} IS NULL OR ${table.currentTenureMonths} <= ${table.totalExperienceMonths})`),
  versionCheck: check('cie_version_check', sql`${table.version} >= 1`),
  primaryActiveCheck: check('cie_primary_active_check', sql`${table.active} = true OR ${table.isPrimary} = false`),
})).enableRLS();

export const customerFinancialObligations = pgTable('customer_financial_obligations', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  financialProfileId: text('financial_profile_id').notNull(),
  obligationCategory: text('obligation_category').notNull().default('other_declared'),
  obligationType: text('obligation_type').notNull(),
  lenderName: text('lender_name'),
  isSecured: boolean('is_secured'),
  borrowerRelationship: text('borrower_relationship').notNull().default('primary_borrower'),
  loanPurpose: text('loan_purpose'),
  informationSource: text('information_source').notNull().default('not_recorded'),
  verificationStatus: text('verification_status').notNull().default('unverified'),
  currency: text('currency').notNull().default('INR'),
  repaymentKnown: boolean('repayment_known').notNull().default(true),
  monthlyEmiMinor: bigint('monthly_emi_minor', { mode: 'number' }),
  customerAttributableMonthlyMinor: bigint('customer_attributable_monthly_minor', { mode: 'number' }),
  originalSanctionedAmountMinor: bigint('original_sanctioned_amount_minor', { mode: 'number' }),
  originalDisbursedAmountMinor: bigint('original_disbursed_amount_minor', { mode: 'number' }),
  outstandingPrincipalMinor: bigint('outstanding_principal_minor', { mode: 'number' }),
  creditLimitMinor: bigint('credit_limit_minor', { mode: 'number' }),
  minimumMonthlyRepaymentMinor: bigint('minimum_monthly_repayment_minor', { mode: 'number' }),
  interestRateBps: integer('interest_rate_bps'),
  interestRateType: text('interest_rate_type'),
  originalTenureMonths: integer('original_tenure_months'),
  remainingTenureMonths: integer('remaining_tenure_months'),
  commencementDate: text('commencement_date'),
  expectedMaturityDate: text('expected_maturity_date'),
  nextRepaymentDate: text('next_repayment_date'),
  emisPaidCount: integer('emis_paid_count'),
  emisRemainingCount: integer('emis_remaining_count'),
  overdueStatus: text('overdue_status').notNull().default('unknown'),
  overdueAmountMinor: bigint('overdue_amount_minor', { mode: 'number' }),
  bounceCount3m: integer('bounce_count_3m'),
  bounceCount6m: integer('bounce_count_6m'),
  bounceCount12m: integer('bounce_count_12m'),
  missedCount3m: integer('missed_count_3m'),
  missedCount6m: integer('missed_count_6m'),
  missedCount12m: integer('missed_count_12m'),
  lastMissedRepaymentDate: text('last_missed_repayment_date'),
  isRestructured: boolean('is_restructured').notNull().default(false),
  isSettled: boolean('is_settled').notNull().default(false),
  toBeForeclosed: boolean('to_be_foreclosed').notNull().default(false),
  lifecycleStatus: text('lifecycle_status').notNull().default('active'),
  closureDate: text('closure_date'),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdentityUnique: unique('cfo_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantFk: foreignKey({ name: 'cfo_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  profileFk: foreignKey({ name: 'cfo_tenant_profile_fk', columns: [table.tenantId, table.financialProfileId], foreignColumns: [customerFinancialProfiles.tenantId, customerFinancialProfiles.id] }).onDelete('cascade'),
  createdByFk: foreignKey({ name: 'cfo_tenant_created_by_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
  updatedByFk: foreignKey({ name: 'cfo_tenant_updated_by_fk', columns: [table.tenantId, table.updatedBy], foreignColumns: [users.tenantId, users.id] }),
  profileActiveIdx: index('idx_cfo_tenant_profile_active').on(table.tenantId, table.financialProfileId, table.active),
  profileLifecycleIdx: index('idx_cfo_tenant_profile_lifecycle').on(table.tenantId, table.financialProfileId, table.lifecycleStatus),
  obligationCategoryCheck: check('cfo_obligation_category_check', sql`${table.obligationCategory} IN ('secured_loan','unsecured_loan','revolving_credit','other_declared')`),
  obligationTypeCheck: check('cfo_obligation_type_check', sql`${table.obligationType} IN ('car_loan','auto_loan','two_wheeler_loan','home_loan','loan_against_property','commercial_vehicle_loan','gold_loan','equipment_loan','other_secured_loan','personal_loan','business_loan','professional_loan','education_loan','consumer_durable','other_unsecured_loan','credit_card','overdraft','cash_credit','other_revolving_credit','bnpl','informal_borrowing','contractual_commitment','other')`),
  borrowerRelationshipCheck: check('cfo_borrower_relationship_check', sql`${table.borrowerRelationship} IN ('primary_borrower','co_borrower','joint_borrower','guarantor','other_responsible')`),
  informationSourceCheck: check('cfo_information_source_check', sql`${table.informationSource} IN ('not_recorded','customer_reported','staff_entered')`),
  verificationStatusCheck: check('cfo_verification_status_check', sql`${table.verificationStatus} IN ('unverified','customer_confirmed')`),
  currencyCheck: check('cfo_currency_check', sql`${table.currency} IN ('INR','USD','AED','GBP','EUR','SGD')`),
  interestRateTypeCheck: check('cfo_interest_rate_type_check', sql`${table.interestRateType} IS NULL OR ${table.interestRateType} IN ('fixed','floating','reducing_balance','flat','hybrid','unknown')`),
  overdueStatusCheck: check('cfo_overdue_status_check', sql`${table.overdueStatus} IN ('none','overdue','unknown')`),
  lifecycleStatusCheck: check('cfo_lifecycle_status_check', sql`${table.lifecycleStatus} IN ('active','closed','foreclosed','settled','written_off','unknown')`),
  amountBoundsCheck: check('cfo_amount_bounds_check', sql`((${table.repaymentKnown} = false AND ${table.monthlyEmiMinor} IS NULL AND ${table.customerAttributableMonthlyMinor} IS NULL) OR (${table.repaymentKnown} = true AND ${table.monthlyEmiMinor} IS NOT NULL AND ${table.monthlyEmiMinor} >= 0 AND (${table.customerAttributableMonthlyMinor} IS NULL OR (${table.customerAttributableMonthlyMinor} >= 0 AND ${table.customerAttributableMonthlyMinor} <= ${table.monthlyEmiMinor})))) AND (${table.outstandingPrincipalMinor} IS NULL OR ${table.outstandingPrincipalMinor} >= 0) AND (${table.originalSanctionedAmountMinor} IS NULL OR ${table.originalSanctionedAmountMinor} >= 0) AND (${table.originalDisbursedAmountMinor} IS NULL OR ${table.originalDisbursedAmountMinor} >= 0) AND (${table.creditLimitMinor} IS NULL OR ${table.creditLimitMinor} >= 0) AND (${table.minimumMonthlyRepaymentMinor} IS NULL OR ${table.minimumMonthlyRepaymentMinor} >= 0) AND (${table.overdueAmountMinor} IS NULL OR ${table.overdueAmountMinor} >= 0) AND (${table.interestRateBps} IS NULL OR (${table.interestRateBps} >= 0 AND ${table.interestRateBps} <= 100000))`),
  tenureBoundsCheck: check('cfo_tenure_bounds_check', sql`(${table.remainingTenureMonths} IS NULL OR (${table.remainingTenureMonths} >= 0 AND ${table.remainingTenureMonths} <= 600)) AND (${table.originalTenureMonths} IS NULL OR (${table.originalTenureMonths} >= 1 AND ${table.originalTenureMonths} <= 600)) AND (${table.remainingTenureMonths} IS NULL OR ${table.originalTenureMonths} IS NULL OR ${table.remainingTenureMonths} <= ${table.originalTenureMonths}) AND (${table.emisPaidCount} IS NULL OR (${table.emisPaidCount} >= 0 AND ${table.emisPaidCount} <= 600)) AND (${table.emisRemainingCount} IS NULL OR (${table.emisRemainingCount} >= 0 AND ${table.emisRemainingCount} <= 600))`),
  repaymentHistoryCheck: check('cfo_repayment_history_check', sql`(${table.bounceCount3m} IS NULL OR ${table.bounceCount3m} >= 0) AND (${table.bounceCount6m} IS NULL OR ${table.bounceCount6m} >= 0) AND (${table.bounceCount12m} IS NULL OR ${table.bounceCount12m} >= 0) AND (${table.bounceCount3m} IS NULL OR ${table.bounceCount6m} IS NULL OR ${table.bounceCount3m} <= ${table.bounceCount6m}) AND (${table.bounceCount6m} IS NULL OR ${table.bounceCount12m} IS NULL OR ${table.bounceCount6m} <= ${table.bounceCount12m}) AND (${table.bounceCount3m} IS NULL OR ${table.bounceCount12m} IS NULL OR ${table.bounceCount3m} <= ${table.bounceCount12m}) AND (${table.missedCount3m} IS NULL OR ${table.missedCount3m} >= 0) AND (${table.missedCount6m} IS NULL OR ${table.missedCount6m} >= 0) AND (${table.missedCount12m} IS NULL OR ${table.missedCount12m} >= 0) AND (${table.missedCount3m} IS NULL OR ${table.missedCount6m} IS NULL OR ${table.missedCount3m} <= ${table.missedCount6m}) AND (${table.missedCount6m} IS NULL OR ${table.missedCount12m} IS NULL OR ${table.missedCount6m} <= ${table.missedCount12m}) AND (${table.missedCount3m} IS NULL OR ${table.missedCount12m} IS NULL OR ${table.missedCount3m} <= ${table.missedCount12m})`),
  versionCheck: check('cfo_version_check', sql`${table.version} >= 1`),
  categoryTypeConsistencyCheck: check('cfo_category_type_consistency_check', sql`(${table.obligationCategory} = 'secured_loan' AND ${table.obligationType} IN ('car_loan','auto_loan','two_wheeler_loan','home_loan','loan_against_property','commercial_vehicle_loan','gold_loan','equipment_loan','other_secured_loan') AND (${table.isSecured} IS NULL OR ${table.isSecured} = true)) OR (${table.obligationCategory} = 'unsecured_loan' AND ${table.obligationType} IN ('personal_loan','business_loan','professional_loan','education_loan','consumer_durable','other_unsecured_loan') AND (${table.isSecured} IS NULL OR ${table.isSecured} = false)) OR (${table.obligationCategory} = 'revolving_credit' AND ${table.obligationType} IN ('credit_card','overdraft','cash_credit','other_revolving_credit')) OR (${table.obligationCategory} = 'other_declared' AND ${table.obligationType} IN ('bnpl','informal_borrowing','contractual_commitment','other'))`),
})).enableRLS();

export const customerVehicleRelationships = pgTable('customer_vehicle_relationships', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  financialProfileId: text('financial_profile_id').notNull(),
  enquiryId: text('enquiry_id'),
  relationshipType: text('relationship_type').notNull(),
  vehicleCondition: text('vehicle_condition').notNull(),
  make: text('make').notNull(),
  model: text('model').notNull(),
  variant: text('variant'),
  manufactureYear: integer('manufacture_year'),
  registrationStateCode: text('registration_state_code'),
  odometerKm: integer('odometer_km'),
  ownershipCount: integer('ownership_count'),
  currency: text('currency').notNull().default('INR'),
  exShowroomPriceMinor: bigint('ex_showroom_price_minor', { mode: 'number' }),
  onRoadPriceMinor: bigint('on_road_price_minor', { mode: 'number' }),
  estimatedMarketValueMinor: bigint('estimated_market_value_minor', { mode: 'number' }),
  existingHypothecation: boolean('existing_hypothecation').notNull().default(false),
  existingLenderName: text('existing_lender_name'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdentityUnique: unique('cvr_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantFk: foreignKey({ name: 'cvr_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  profileFk: foreignKey({ name: 'cvr_tenant_profile_fk', columns: [table.tenantId, table.financialProfileId], foreignColumns: [customerFinancialProfiles.tenantId, customerFinancialProfiles.id] }).onDelete('cascade'),
  enquiryFk: foreignKey({ name: 'cvr_tenant_profile_enquiry_fk', columns: [table.tenantId, table.financialProfileId, table.enquiryId], foreignColumns: [customerLoanEnquiries.tenantId, customerLoanEnquiries.financialProfileId, customerLoanEnquiries.id] }),
  profileActiveIdx: index('idx_cvr_tenant_profile_active').on(table.tenantId, table.financialProfileId, table.active),
  enquiryIdx: index('idx_cvr_tenant_enquiry').on(table.tenantId, table.enquiryId),
  relationshipTypeCheck: check('cvr_relationship_type_check', sql`${table.relationshipType} IN ('target_purchase','existing_owned','collateral','trade_in')`),
  vehicleConditionCheck: check('cvr_vehicle_condition_check', sql`${table.vehicleCondition} IN ('new','used')`),
  currencyCheck: check('cvr_currency_check', sql`${table.currency} IN ('INR','USD','AED','GBP','EUR','SGD')`),
  yearCheck: check('cvr_manufacture_year_check', sql`${table.manufactureYear} IS NULL OR (${table.manufactureYear} >= 1980 AND ${table.manufactureYear} <= 2100)`),
  odometerCheck: check('cvr_odometer_check', sql`${table.odometerKm} IS NULL OR (${table.odometerKm} >= 0 AND ${table.odometerKm} <= 2000000)`),
  ownershipCheck: check('cvr_ownership_count_check', sql`${table.ownershipCount} IS NULL OR (${table.ownershipCount} >= 0 AND ${table.ownershipCount} <= 20)`),
  priceBoundsCheck: check('cvr_price_bounds_check', sql`(${table.exShowroomPriceMinor} IS NULL OR ${table.exShowroomPriceMinor} >= 0) AND (${table.onRoadPriceMinor} IS NULL OR ${table.onRoadPriceMinor} >= 0) AND (${table.estimatedMarketValueMinor} IS NULL OR ${table.estimatedMarketValueMinor} >= 0)`),
})).enableRLS();

export const customerFinancialProfileRevisions = pgTable('customer_financial_profile_revisions', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  financialProfileId: text('financial_profile_id').notNull(),
  leadId: text('lead_id').notNull(),
  revisionNumber: integer('revision_number').notNull(),
  changeSummary: text('change_summary').notNull().default(''),
  currency: text('currency').notNull().default('INR'),
  monthlyNetIncomeMinor: bigint('monthly_net_income_minor', { mode: 'number' }).notNull(),
  monthlyExistingObligationsMinor: bigint('monthly_existing_obligations_minor', { mode: 'number' }).notNull(),
  snapshot: jsonb('snapshot').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull(),
  createdBy: text('created_by').notNull(),
}, (table) => ({
  tenantScopePolicy: pgPolicy("dialpulse_tenant_scope", { as: 'permissive', for: 'all', to: "dialpulse_tenant_runtime", using: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')"), withCheck: sql.raw("tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')") }),
  tenantIdentityUnique: unique('cfp_revisions_tenant_id_id_unique').on(table.tenantId, table.id),
  profileRevisionUnique: unique('cfp_revisions_profile_rev_unique').on(table.tenantId, table.financialProfileId, table.revisionNumber),
  tenantFk: foreignKey({ name: 'cfp_revisions_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  profileLeadFk: foreignKey({ name: 'cfp_revisions_tenant_profile_lead_fk', columns: [table.tenantId, table.financialProfileId, table.leadId], foreignColumns: [customerFinancialProfiles.tenantId, customerFinancialProfiles.id, customerFinancialProfiles.leadId] }).onDelete('cascade'),
  createdByFk: foreignKey({ name: 'cfp_revisions_tenant_created_by_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
  profileRevIdx: index('idx_cfp_revisions_profile').on(table.tenantId, table.financialProfileId, table.revisionNumber),
  currencyCheck: check('cfp_revisions_currency_check', sql`${table.currency} IN ('INR','USD','AED','GBP','EUR','SGD')`),
  moneyBoundsCheck: check('cfp_revisions_money_bounds_check', sql`${table.monthlyNetIncomeMinor} >= 0 AND ${table.monthlyExistingObligationsMinor} >= 0`),
  revisionNumberCheck: check('cfp_revisions_number_check', sql`${table.revisionNumber} >= 1`),
})).enableRLS();

