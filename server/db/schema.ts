import { sql } from 'drizzle-orm';
import { pgTable, text, timestamp, boolean, jsonb, integer, bigint, real, index, unique, foreignKey, check } from 'drizzle-orm/pg-core';

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(), // Session ID
  userId: text('user_id').notNull(),
  tenantId: text('tenant_id'), // Optional for platform staff
  tokenFamilyId: text('token_family_id').notNull(),
  refreshTokenHash: text('refresh_token_hash').notNull(),
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  expiresAt: timestamp('expires_at', { mode: 'string' }).notNull(),
  lastUsedAt: timestamp('last_used_at', { mode: 'string' }).notNull(),
  mfaVerifiedAt: timestamp('mfa_verified_at', { mode: 'string' }),
  mfaSetupOnly: boolean('mfa_setup_only').notNull().default(false),
  rememberSession: boolean('remember_session').notNull().default(false),
  revokedAt: timestamp('revoked_at', { mode: 'string' }),
  revokeReason: text('revoke_reason'),
  createdIp: text('created_ip'),
  lastUsedIp: text('last_used_ip'),
  createdUserAgent: text('created_user_agent'),
  lastUsedUserAgent: text('last_used_user_agent')
}, (table) => {
  return {
    userIdIdx: index('idx_sessions_user_id').on(table.userId),
    tokenFamilyIdIdx: index('idx_sessions_token_family_id').on(table.tokenFamilyId),
    refreshTokenHashIdx: index('idx_sessions_refresh_token_hash').on(table.refreshTokenHash)
  };
});

export const tenants = pgTable('tenants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  status: text('status').notNull(), // 'active' | 'suspended' | 'trial' | 'provisioning'
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }),
  suspendedAt: timestamp('suspended_at', { mode: 'string' }),
  suspensionReason: text('suspension_reason'),
  tier: text('tier'), // 'starter' | 'growth' | 'enterprise'
  primaryContactName: text('primary_contact_name'),
  primaryContactEmail: text('primary_contact_email'),
  leadCap: integer('lead_cap'),
  userCap: integer('user_cap'),
  timezone: text('timezone').default('Asia/Kolkata'), // IANA timezone for compliance
});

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
    usersTenantIdIdUnique: unique('users_tenant_id_id_unique').on(table.tenantId, table.id),
    usersTenantFk: foreignKey({ name: 'users_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    usersTenantTeamFk: foreignKey({ name: 'users_tenant_team_fk', columns: [table.tenantId, table.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    usersTeamRequiresTenant: check('users_team_requires_tenant', sql`${table.teamId} IS NULL OR ${table.tenantId} IS NOT NULL`)
}));

export const mfaFactors = pgTable('mfa_factors', {
  userId: text('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  encryptedSecret: text('encrypted_secret').notNull(),
  enabledAt: timestamp('enabled_at', { mode: 'string' }),
  pendingExpiresAt: timestamp('pending_expires_at', { mode: 'string' }).notNull(),
  pendingEncryptedSecret: text('pending_encrypted_secret'),
  pendingSessionId: text('pending_session_id'),
  recoveryHashes: jsonb('recovery_hashes').$type<string[]>().notNull().default([]),
  lastCounter: integer('last_counter').notNull().default(-1)
});

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  location: text('location').notNull(),
  tenantId: text('tenant_id'),
}, (table) => ({
    teamsTenantIdIdUnique: unique('teams_tenant_id_id_unique').on(table.tenantId, table.id),
    teamsTenantFk: foreignKey({ name: 'teams_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    teamsTenantRequired: check('teams_tenant_required', sql`${table.tenantId} IS NOT NULL`)
}));

export const tenantLeadKeys = pgTable('tenant_lead_keys', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
}, (table) => ({
  tenantIdIdUnique: unique('tenant_lead_keys_tenant_id_id_unique').on(table.tenantId, table.id),
  tenantFk: foreignKey({ name: 'tenant_lead_keys_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] })
}));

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
  createdDate: timestamp('created_date', { mode: 'string' }).notNull(),
  lastContactDate: timestamp('last_contact_date', { mode: 'string' }),
  notes: text('notes'),
  industry: text('industry'),
  value: real('value'),
  callbackReminder: timestamp('callback_reminder', { mode: 'string' }),
  email: text('email'),
  fatigueStatus: text('fatigue_status'), // 'normal' | 'near_cap' | 'capped'
  contactAttempts7d: jsonb('contact_attempts_7d'),
  blockedReason: text('blocked_reason'),
  preferences: jsonb('preferences'),
  declaredCallReason: text('declared_call_reason'),
  assignedCampaign: text('assigned_campaign'),
  version: integer('version').default(1),
  updatedAt: timestamp('updated_at', { mode: 'string' }),
  customFields: jsonb('custom_fields'),
}, (table) => {
  return {
    leadsTenantIdentityFk: foreignKey({ name: 'leads_tenant_identity_fk', columns: [table.tenantId, table.id], foreignColumns: [tenantLeadKeys.tenantId, tenantLeadKeys.id] }),
    leadsTenantFk: foreignKey({ name: 'leads_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    leadsTenantAssigneeFk: foreignKey({ name: 'leads_tenant_assignee_fk', columns: [table.tenantId, table.assignedRepId], foreignColumns: [users.tenantId, users.id] }),
    leadsTenantTeamFk: foreignKey({ name: 'leads_tenant_team_fk', columns: [table.tenantId, table.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    leadsTenantRequired: check('leads_tenant_required', sql`${table.tenantId} IS NOT NULL`),
    tenantStageIdx: index('idx_leads_tenant_stage').on(table.tenantId, table.stage),
    tenantRepIdx: index('idx_leads_tenant_rep').on(table.tenantId, table.assignedRepId),
    tenantCreatedIdx: index('idx_leads_tenant_created').on(table.tenantId, table.createdDate),
    tenantTeamIdx: index('idx_leads_tenant_team').on(table.tenantId, table.teamId)
  };
});

export const calls = pgTable('calls', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  leadId: text('lead_id').notNull(),
  leadName: text('lead_name'),
  leadPhone: text('lead_phone'),
  repId: text('rep_id').notNull(),
  repName: text('rep_name'),
  timestamp: timestamp('timestamp', { mode: 'string' }).notNull(),
  duration: integer('duration').notNull(),
  outcome: text('outcome').notNull(),
  teamId: text('team_id'),
  complianceFlags: jsonb('compliance_flags'),
  notes: text('notes').notNull(),
  recordingSimulated: boolean('recording_simulated'),
}, (table) => {
  return {
    callsTenantRequired: check('calls_tenant_required', sql`${table.tenantId} IS NOT NULL`),
    callsTenantFk: foreignKey({ name: 'calls_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    callsTenantLeadFk: foreignKey({ name: 'calls_tenant_lead_fk', columns: [table.tenantId, table.leadId], foreignColumns: [tenantLeadKeys.tenantId, tenantLeadKeys.id] }),
    callsTenantRepFk: foreignKey({ name: 'calls_tenant_rep_fk', columns: [table.tenantId, table.repId], foreignColumns: [users.tenantId, users.id] }),
    callsTenantTeamFk: foreignKey({ name: 'calls_tenant_team_fk', columns: [table.tenantId, table.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    tenantLeadIdx: index('idx_calls_tenant_lead').on(table.tenantId, table.leadId),
    tenantRepIdx: index('idx_calls_tenant_rep').on(table.tenantId, table.repId),
    tenantTimeIdx: index('idx_calls_tenant_time').on(table.tenantId, table.timestamp)
  };
});

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  leadId: text('lead_id').notNull(),
  direction: text('direction').notNull(),
  repId: text('rep_id'),
  teamId: text('team_id'),
  channel: text('channel'),
  text: text('text').notNull(),
  timestamp: timestamp('timestamp', { mode: 'string' }).notNull(),
  deliveryStatus: text('delivery_status'),
  status: text('status'),
  retryCount: integer('retry_count'),
}, (table) => {
  return {
    messagesTenantRequired: check('messages_tenant_required', sql`${table.tenantId} IS NOT NULL`),
    messagesTenantFk: foreignKey({ name: 'messages_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    messagesTenantLeadFk: foreignKey({ name: 'messages_tenant_lead_fk', columns: [table.tenantId, table.leadId], foreignColumns: [tenantLeadKeys.tenantId, tenantLeadKeys.id] }),
    messagesTenantRepFk: foreignKey({ name: 'messages_tenant_rep_fk', columns: [table.tenantId, table.repId], foreignColumns: [users.tenantId, users.id] }),
    messagesTenantTeamFk: foreignKey({ name: 'messages_tenant_team_fk', columns: [table.tenantId, table.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    tenantLeadIdx: index('idx_messages_tenant_lead').on(table.tenantId, table.leadId),
    tenantTimeIdx: index('idx_messages_tenant_time').on(table.tenantId, table.timestamp)
  };
});

export const tickets = pgTable('tickets', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  subject: text('subject').notNull(),
  status: text('status').notNull(),
  createdDate: timestamp('created_date', { mode: 'string' }).notNull(),
  slaDueTime: timestamp('sla_due_time', { mode: 'string' }).notNull(),
  priority: text('priority').notNull(),
  leadId: text('lead_id'),
  leadName: text('lead_name'),
  assignedRepId: text('assigned_rep_id'),
}, (table) => {
  return {
    ticketsTenantRequired: check('tickets_tenant_required', sql`${table.tenantId} IS NOT NULL`),
    ticketsTenantFk: foreignKey({ name: 'tickets_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    ticketsTenantLeadFk: foreignKey({ name: 'tickets_tenant_lead_fk', columns: [table.tenantId, table.leadId], foreignColumns: [tenantLeadKeys.tenantId, tenantLeadKeys.id] }),
    ticketsTenantRepFk: foreignKey({ name: 'tickets_tenant_rep_fk', columns: [table.tenantId, table.assignedRepId], foreignColumns: [users.tenantId, users.id] }),
    tenantStatusIdx: index('idx_tickets_tenant_status').on(table.tenantId, table.status),
    tenantRepIdx: index('idx_tickets_tenant_rep').on(table.tenantId, table.assignedRepId),
    tenantLeadIdx: index('idx_tickets_tenant_lead').on(table.tenantId, table.leadId)
  };
});

export const ticketReplies = pgTable('ticket_replies', {
  id: text('id').primaryKey(),
  ticketId: text('ticket_id').notNull(),
  sender: text('sender').notNull(),
  senderRole: text('sender_role').notNull(),
  text: text('text').notNull(),
  timestamp: timestamp('timestamp', { mode: 'string' }).notNull(),
}, (table) => ({
    ticketRepliesTicketFk: foreignKey({ name: 'ticket_replies_ticket_fk', columns: [table.ticketId], foreignColumns: [tickets.id] })
}));

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  occurredAt: timestamp('occurred_at', { mode: 'string' }).notNull(),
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
    tenantTimeIdx: index('idx_audit_tenant_time').on(table.tenantId, table.occurredAt),
    actorTimeIdx: index('idx_audit_actor_time').on(table.actorUserId, table.occurredAt),
    actingAsTimeIdx: index('idx_audit_acting_as_time').on(table.actingAsUserId, table.occurredAt),
    eventTimeIdx: index('idx_audit_event_time').on(table.eventType, table.occurredAt),
    requestIdx: index('idx_audit_request').on(table.requestId)
  };
});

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
  startedAt: timestamp('started_at', { mode: 'string' }).notNull(),
  expiresAt: timestamp('expires_at', { mode: 'string' }).notNull(),
  endedAt: timestamp('ended_at', { mode: 'string' }),
  active: boolean('active').notNull(),
  ip: text('ip').notNull(),
});

export const securityAlerts = pgTable('security_alerts', {
  id: text('id').primaryKey(),
  timestamp: timestamp('timestamp', { mode: 'string' }).notNull(),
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
  dueDate: timestamp('due_date', { mode: 'string' }).notNull(),
  paidAt: timestamp('paid_at', { mode: 'string' }),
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
  updatedAt: timestamp('updated_at', { mode: 'string' }),
  updatedBy: text('updated_by'),
  version: integer('version').notNull().default(1),
}, (table) => ({
    complianceRulesTenantFk: foreignKey({ name: 'compliance_rules_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] })
}));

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
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  startedAt: timestamp('started_at', { mode: 'string' }),
  completedAt: timestamp('completed_at', { mode: 'string' }),
  failedAt: timestamp('failed_at', { mode: 'string' })
}, (table) => {
  return {
    jobsTenantFk: foreignKey({ name: 'jobs_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    jobsTenantCreatorFk: foreignKey({ name: 'jobs_tenant_creator_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
    tenantStatusIdx: index('idx_jobs_tenant_status').on(table.tenantId, table.status),
    tenantTypeIdx: index('idx_jobs_tenant_type').on(table.tenantId, table.type),
    queueJobIdIdx: index('idx_jobs_queue_job_id').on(table.queueJobId)
  };
});

export const aiUsage = pgTable('ai_usage', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  userId: text('user_id').notNull(),
  model: text('model').notNull(),
  action: text('action').notNull(),
  cost: real('cost').notNull().default(0), // Approximation
  tokens: integer('tokens').notNull().default(0),
  occurredAt: timestamp('occurred_at', { mode: 'string' }).notNull(),
}, (table) => {
  return {
    aiUsageTenantFk: foreignKey({ name: 'ai_usage_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
    aiUsageTenantUserFk: foreignKey({ name: 'ai_usage_tenant_user_fk', columns: [table.tenantId, table.userId], foreignColumns: [users.tenantId, users.id] }),
    tenantTimeIdx: index('idx_ai_usage_tenant_time').on(table.tenantId, table.occurredAt)
  };
});

export const tenantSettings = pgTable('tenant_settings', {
  tenantId: text('tenant_id').primaryKey(),
  settings: jsonb('settings').notNull(),
}, (table) => ({
    tenantSettingsTenantFk: foreignKey({ name: 'tenant_settings_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] })
}));

// Per-actor request deduplication; no auth credentials or media stored here.
export const requestReceipts = pgTable('request_receipts', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id').notNull(),
  actorId: text('actor_id').notNull(),
  requestHash: text('request_hash').notNull(),
  response: jsonb('response').notNull(),
  statusCode: integer('status_code').notNull(),
  expiresAt: timestamp('expires_at', { mode: 'string' }).notNull()
}, table => ({
  tenantActorFk: foreignKey({ name: 'request_receipts_tenant_actor_fk', columns: [table.tenantId, table.actorId], foreignColumns: [users.tenantId, users.id] }),
  expiryIdx: index('request_receipts_expiry_idx').on(table.tenantId, table.actorId, table.expiresAt)
}));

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
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).notNull(),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
}, (table) => ({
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
}));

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
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  createdBy: text('created_by').notNull(),
}, (table) => ({
  tenantIdentityUnique: unique('lp_revisions_tenant_id_id_unique').on(table.tenantId, table.id),
  productRevisionUnique: unique('lp_revisions_product_rev_unique').on(table.tenantId, table.productId, table.revisionNumber),
  tenantFk: foreignKey({ name: 'lp_revisions_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  productFk: foreignKey({ name: 'lp_revisions_tenant_product_fk', columns: [table.tenantId, table.productId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }).onDelete('cascade'),
  createdByFk: foreignKey({ name: 'lp_revisions_tenant_created_by_fk', columns: [table.tenantId, table.createdBy], foreignColumns: [users.tenantId, users.id] }),
  productIdx: index('idx_lp_revisions_product').on(table.tenantId, table.productId, table.revisionNumber),
  statusCheck: check('lp_revisions_status_check', sql`${table.status} IN ('active','superseded')`),
  amountBoundsCheck: check('lp_revisions_amount_bounds_check', sql`${table.minAmountMinor} >= 0 AND ${table.maxAmountMinor} >= ${table.minAmountMinor}`),
  tenureBoundsCheck: check('lp_revisions_tenure_bounds_check', sql`${table.minTenureMonths} >= 1 AND ${table.maxTenureMonths} >= ${table.minTenureMonths} AND ${table.maxTenureMonths} <= 600`),
  revisionNumberCheck: check('lp_revisions_number_check', sql`${table.revisionNumber} >= 1`),
}));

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
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).notNull(),
}, (table) => ({
  revisionRuleUnique: unique('lp_eligibility_rev_rule_unique').on(table.tenantId, table.revisionId, table.ruleKey),
  tenantFk: foreignKey({ name: 'lp_eligibility_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  productFk: foreignKey({ name: 'lp_eligibility_tenant_product_fk', columns: [table.tenantId, table.productId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }).onDelete('cascade'),
  revisionFk: foreignKey({ name: 'lp_eligibility_tenant_revision_fk', columns: [table.tenantId, table.revisionId], foreignColumns: [loanProductPolicyRevisions.tenantId, loanProductPolicyRevisions.id] }).onDelete('cascade'),
  revisionOrderIdx: index('idx_lp_eligibility_revision').on(table.tenantId, table.revisionId, table.sortOrder),
  ruleTypeCheck: check('lp_eligibility_rule_type_check', sql`${table.ruleType} IN ('customer_category','income','age','employment','vehicle_age','credit_bureau','ltv','custom')`),
  operatorCheck: check('lp_eligibility_operator_check', sql`${table.operator} IN ('eq','neq','gt','gte','lt','lte','in','between','boolean','manual_review')`),
}));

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
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).notNull(),
}, (table) => ({
  revisionCodeUnique: unique('lp_documents_rev_code_unique').on(table.tenantId, table.revisionId, table.documentCode),
  tenantFk: foreignKey({ name: 'lp_documents_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  productFk: foreignKey({ name: 'lp_documents_tenant_product_fk', columns: [table.tenantId, table.productId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }).onDelete('cascade'),
  revisionFk: foreignKey({ name: 'lp_documents_tenant_revision_fk', columns: [table.tenantId, table.revisionId], foreignColumns: [loanProductPolicyRevisions.tenantId, loanProductPolicyRevisions.id] }).onDelete('cascade'),
  revisionOrderIdx: index('idx_lp_documents_revision').on(table.tenantId, table.revisionId, table.sortOrder),
  categoryCheck: check('lp_documents_category_check', sql`${table.category} IN ('identity','address','income','banking','vehicle','business','collateral','other')`),
}));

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
  createdAt: timestamp('created_at', { mode: 'string' }).notNull(),
  updatedAt: timestamp('updated_at', { mode: 'string' }).notNull(),
}, (table) => ({
  revisionStageUnique: unique('lp_workflow_rev_stage_unique').on(table.tenantId, table.revisionId, table.stageKey),
  tenantFk: foreignKey({ name: 'lp_workflow_tenant_fk', columns: [table.tenantId], foreignColumns: [tenants.id] }),
  productFk: foreignKey({ name: 'lp_workflow_tenant_product_fk', columns: [table.tenantId, table.productId], foreignColumns: [loanProducts.tenantId, loanProducts.id] }).onDelete('cascade'),
  revisionFk: foreignKey({ name: 'lp_workflow_tenant_revision_fk', columns: [table.tenantId, table.revisionId], foreignColumns: [loanProductPolicyRevisions.tenantId, loanProductPolicyRevisions.id] }).onDelete('cascade'),
  revisionOrderIdx: index('idx_lp_workflow_revision').on(table.tenantId, table.revisionId, table.stageOrder),
  stageTypeCheck: check('lp_workflow_stage_type_check', sql`${table.stageType} IN ('intake','profiling','document_collection','eligibility_check','login','sanction','disbursement','handover','custom')`),
  ownerRoleCheck: check('lp_workflow_owner_role_check', sql`${table.ownerRole} IN ('telecaller','tl','tl_head','owner','cto','it')`),
  slaCheck: check('lp_workflow_sla_check', sql`${table.slaHours} IS NULL OR (${table.slaHours} >= 1 AND ${table.slaHours} <= 8760)`),
}));
