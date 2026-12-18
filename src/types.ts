export type ViewScope = 'SELF' | 'TEAM' | 'ALL_TEAMS' | 'SYSTEM' | 'COMPANY' | 'PLATFORM';

export type Action =
  | 'VIEW'
  | 'EDIT'
  | 'REASSIGN'
  | 'EXPORT'
  | 'DELETE'
  | 'MANAGE_USERS'
  | 'MANAGE_POLICY'
  | 'MANAGE_COMPLIANCE_RULES'
  | 'PLATFORM_ADMIN'
  | 'PLATFORM_IMPERSONATE'
  // Domain actions
  | 'users:create'
  | 'users:impersonate_tenant'
  | 'leads:read'
  | 'leads:create'
  | 'leads:update'
  | 'leads:reassign'
  | 'leads:export'
  | 'leads:delete'
  | 'leads:import'
  | 'calls:read'
  | 'calls:create'
  | 'messages:create'
  | 'compliance:update'
  | 'compliance:manage'
  | 'platform:manage'
  | 'financial:edit'
  | 'ai:use';

export type UserRole =
  | 'telecaller'
  | 'tl'
  | 'tl_head'
  | 'it'
  | 'owner'
  | 'cto'
  | 'platform_admin'
  | 'platform_support'
  | 'platform_security';

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended' | 'trial' | 'provisioning';
  createdAt: string;
  updatedAt?: string;
  suspendedAt?: string;
  suspensionReason?: string;
  tier?: 'starter' | 'growth' | 'enterprise';
  primaryContactName?: string;
  primaryContactEmail?: string;
  leadCap?: number;
  userCap?: number;
  timezone?: string; // IANA timezone, e.g. 'Asia/Kolkata'
}

export interface ImpersonationSession {
  id: string;
  platformUserId: string;
  platformUserName: string;
  platformUserRole: string;
  targetTenantId: string;
  targetTenantName: string;
  targetUserId: string;
  targetUserName: string;
  targetUserRole: string;
  reason: string;
  startedAt: string;
  expiresAt: string;
  endedAt?: string;
  active: boolean;
  ip: string;
}

export interface SecurityContext {
  sessionId?: string;
  mfaSetupOnly?: boolean;
  actorUserId: string;
  actorRole: UserRole | string;
  actorTenantId?: string;
  actorTeamId?: string;
  actorManagesTeamIds?: string[];
  isPlatformStaff: boolean;

  tenantId?: string;

  impersonating: boolean;
  impersonationSessionId?: string;
  actingAsUserId?: string;

  requestId: string;
  ipAddress: string;
  userAgent?: string;
}

export interface SecurityAlert {
  id: string;
  timestamp: string;
  type?: 'CROSS_TENANT_ACCESS_ATTEMPT' | 'UNAUTHORIZED_SCOPE' | 'RATE_LIMIT_EXCEEDED' | 'SUSPICIOUS_LOGIN' | 'CRAWLER_BOT_BLOCKED';
  title?: string;
  description?: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  tenantId?: string;
  tenantName?: string;
  userId?: string;
  userName?: string;
  ip?: string;
  sourceIp?: string;
  details?: string;
  path?: string;
  resolved?: boolean;
}

export interface Team {
  id: string;
  name: string;
  location: string;
  tenantId?: string;
}

export interface User {
  id: string;
  tenantId?: string;           // Scoped to tenant (empty/undefined for global platform staff)
  name: string;
  email: string;
  role: UserRole;
  isPlatformStaff?: boolean;   // True for platform staff accounts
  passwordHash?: string;
  avatar?: string;
  title?: string;
  phone?: string;
  teamId?: string;             // required for 'telecaller' and 'tl' roles
  managesTeamIds?: string[];   // required for 'tl_head' role — every team they oversee
}

export type LeadSource = 'Website' | 'WhatsApp' | 'Facebook' | 'Google Ads' | 'IndiaMART' | 'Manual';

export type DefaultLeadStage = 'New' | 'Contacted' | 'Follow-up' | 'Negotiation' | 'Won' | 'Lost';
export type LeadStage = string;

export type PreferredChannel = 'Call' | 'WhatsApp' | 'SMS' | 'Email' | 'Any';
export type PreferredTimeWindow = 'Morning (10 AM - 1 PM)' | 'Afternoon (2 PM - 5 PM)' | 'Evening (5 PM - 7 PM)' | 'Anytime';
export type FatigueStatus = 'normal' | 'near_cap' | 'capped';

export interface LeadPreferences {
  preferredChannel: PreferredChannel;
  preferredTimeWindow: PreferredTimeWindow;
  allowedTopics: string[];
  isPaused30Days: boolean;
  pausedUntil?: string | null;
  isOptedOut: boolean;
  optOutReason?: string;
  blockedReason?: string;
  updatedAt: string;
}

export interface Lead {
  id: string;
  tenantId?: string; // Multi-tenant isolation scope
  name: string;
  phone: string;
  source: LeadSource;
  stage: LeadStage;
  assignedRepId: string;
  assignedRepName: string;
  teamId?: string; // Multi-Tier RBAC: derived from assignedRepId's owning rep's team
  createdDate: string; // ISO string
  notes: string;
  industry?: string;
  value?: number; // Estimated value in INR
  callbackReminder?: string | null; // ISO string
  email?: string;
  fatigueStatus?: FatigueStatus;
  contactAttempts7d?: {
    calls: number;
    whatsapp: number;
    sms: number;
  };
  blockedReason?: string;
  preferences?: LeadPreferences;
  declaredCallReason?: string;
  assignedCampaign?: string;
  version?: number;
  updatedAt?: string;
  customFields?: Record<string, any>;
  fieldRestrictions?: {
    maskedFields: string[];
    readOnlyFields: string[];
  };
}

export type CallOutcome =
  | 'Interested'
  | 'Follow-up'
  | 'Not interested'
  | 'Not Interested'
  | 'Converted'
  | 'Connected'
  | 'No Answer'
  | 'Busy'
  | 'Callback Requested'
  | 'Call Back Later';

export interface Call {
  id: string;
  tenantId?: string; // Multi-tenant isolation scope
  leadId: string;
  leadName: string;
  leadPhone: string;
  repId: string;
  repName: string;
  timestamp: string; // ISO string
  duration: number; // in seconds
  outcome: CallOutcome;
  notes: string;
  recordingSimulated?: boolean;
}

export type MessageDirection = 'inbound' | 'outbound';
export type DeliveryStatus = 'Queued' | 'Sent' | 'Delivered' | 'Failed-Retrying' | 'Failed';

export interface Message {
  id: string;
  tenantId?: string; // Multi-tenant isolation scope
  leadId: string;
  repId?: string;
  channel?: string;
  direction: MessageDirection;
  text: string;
  timestamp: string; // ISO string
  deliveryStatus: DeliveryStatus;
  retryCount?: number;
}

export type TicketStatus = 'Open' | 'In Progress' | 'Resolved';
export type TicketPriority = 'Low' | 'Medium' | 'High';

export interface TicketReply {
  id: string;
  sender: string;
  senderRole: string;
  text: string;
  timestamp: string;
}

export interface Ticket {
  id: string;
  tenantId?: string; // Multi-tenant isolation scope
  subject: string;
  status: TicketStatus;
  createdDate: string; // ISO string
  slaDueTime: string; // ISO string (createdDate + 4 hours)
  priority: TicketPriority;
  leadId?: string;
  leadName?: string;
  assignedRepId?: string;
  replies: TicketReply[];
}

export interface AuditLog {
  id: string;
  occurredAt: string;
  requestId: string;
  eventType: string;
  outcome: string;
  actorUserId: string;
  actorRole: string;
  actorTenantId?: string | null;
  actingAsUserId?: string | null;
  impersonationSessionId?: string | null;
  tenantId?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  action?: string | null;
  reason?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, any> | null;
}

export interface BackupRecord {
  id: string;
  timestamp: string;
  name: string;
  recordsCount: {
    leads: number;
    calls: number;
    messages: number;
    tickets: number;
  };
  fileSizeKb: number;
  autoCreated: boolean;
}

export interface CustomField {
  id: string;
  name: string;
  type: 'text' | 'number' | 'select' | 'date';
  options?: string[];
  required?: boolean;
}

export type CustomFieldDefinition = CustomField;

export interface LeadActivityResponse {
  leadId: string;
  calls: Call[];
  auditHistory: AuditLog[];
}

export interface RolePermission {
  role: string; // 'telecaller' | 'tl' | 'tl_head' | 'it' | 'owner' | 'cto'
  scope: ViewScope;
  actions: Action[];
  requiresApproval?: Action[]; // actions that are permitted but must be logged/re-confirmed, not one-click
  canViewAllLeads?: boolean;
  canExportData?: boolean;
  canManageTemplates?: boolean;
}

export type GranularCapability =
  | 'view'
  | 'create'
  | 'edit'
  | 'assign'
  | 'reassign'
  | 'approve'
  | 'reject'
  | 'delete'
  | 'import'
  | 'export'
  | 'configure'
  | 'publish'
  | 'manageUsers'
  | 'manageCompliance'
  | 'viewAudit'
  | 'viewReports'
  | 'manageTenantRoles'
  | 'useCommunication'
  | 'managePlatform'
  | 'impersonateTenant'
  | 'viewPlatformSecurity';

export type FieldAccessLevel = 'hidden' | 'masked' | 'view' | 'edit';

export interface LeadFieldPermissions {
  phone: FieldAccessLevel;
  email: FieldAccessLevel;
  value: FieldAccessLevel;
  notes: FieldAccessLevel;
  assignedRepId: FieldAccessLevel;
  blockedReason: FieldAccessLevel;
  customFields: FieldAccessLevel;
}

export interface ApprovalWorkflowInfo {
  implemented: boolean;
  mode: 'confirmation_and_audit_only' | 'dual_control';
  gatedActions: Action[];
  note: string;
}

export interface EffectiveAccessProfile {
  role: string;
  roleDisplayName: string;
  workspaceTitle: string;
  scope: ViewScope;
  scopeLabel: string;
  policySource: 'default' | 'tenant_override' | 'platform_fixed';
  defaultModule: string;
  primaryNavModules: string[];
  allowedModules: string[];
  capabilities: Record<GranularCapability, boolean>;
  fieldPermissions: LeadFieldPermissions;
  approvals: ApprovalWorkflowInfo;
  delegationCeiling: string[];
}

export interface PipelineStageConfig {
  id: LeadStage;
  title: string;
  order: number;
  color: string;
  dotBg: string;
}

export interface DatabaseState {
  tenants?: Tenant[];
  users: User[];
  leads: Lead[];
  calls: Call[];
  messages: Message[];
  tickets: Ticket[];
  auditLogs: AuditLog[];
  backups: BackupRecord[];
  customFields?: CustomField[];
  rolePermissions?: RolePermission[];
  pipelineStages?: PipelineStageConfig[];
  autoAssignmentEnabled?: boolean;
  complianceRules?: ContactFrequencyRules;
  securityAlerts?: SecurityAlert[];
  billingRecords?: BillingRecord[];
  featureFlags?: FeatureFlag[];
}

export interface BillingRecord {
  id: string;
  tenantId: string;
  invoiceId: string;
  amount: number;
  currency: string;
  status: 'paid' | 'pending' | 'overdue' | 'failed';
  dueDate: string;
  paidAt?: string;
}

export interface FeatureFlag {
  id: string;
  key: string;               // e.g., 'new_reporting_widget'
  name: string;
  description: string;
  enabledGlobally: boolean;
  enabledForTenantIds: string[]; // explicit per-tenant overrides
  rolloutPercentage?: number;    // optional gradual rollout, 0-100
}

export interface HourlyCallActivity {
  hour: number;
  hourLabel: string;
  calls: number;
  conversions: number;
  followUps: number;
  missedFollowUps: number;
}

export interface RepLeaderboardItem {
  repId: string;
  repName: string;
  calls: number;
  conversions: number;
  talkTimeMin: number;
  conversionRate: number;
}

export interface ReportStats {
  totalLeads: number;
  callsMadeToday: number;
  conversionRate: number;
  leadsWon: number;
  leadsLost: number;
  whatsappDeliveryRate: number | null;
  leadsBySource: { source: string; count: number; percentage: number }[];
  leadsByStage: { stage: string; count: number }[];
  callsPerRep: { repName: string; totalCalls: number; convertedCalls: number; totalDurationMin: number }[];
  leadsOverTime: { date: string; [stage: string]: number | string }[];
  hourlyCallActivity: HourlyCallActivity[];
  repLeaderboard: RepLeaderboardItem[];
}

// ==========================================
// TRUST & COMPLIANCE MODULE TYPES
// ==========================================

export type VerificationStatus = 'Verified' | 'Pending' | 'Action Required';

export interface CallingNumberVerification {
  id: string;
  number: string;
  label: string;
  status: VerificationStatus;
  attestationLevel: 'A (Full Attestation)' | 'B (Partial)' | 'C (Gateway)';
  carrier: string;
  cnamRegisteredName: string;
  lastAuditDate: string;
  verifiedAnswerRate: number; // e.g. 62%
  unverifiedAnswerRate: number; // e.g. 20%
}

export interface CallerIdentityConfig {
  legalBusinessName: string;
  displayName: string;
  registrationNumber: string;
  logoUrl: string;
  businessWebsite: string;
  registeredAddress: string;
  callingNumbers: CallingNumberVerification[];
}

export interface CallReasonTag {
  id: string;
  name: string;
  category: 'General Inquiry' | 'Payment & Billing' | 'Loan Follow-up' | 'Debt Resolution & Recovery' | 'Product Demo' | 'Customer Care';
  attachedStage: string;
  campaign: string;
  isHighScrutiny: boolean;
  requiredForDialing: boolean;
  description: string;
  activeCallsCount: number;
}

export interface ContactFrequencyRules {
  tenantId?: string;
  callCapMaxAttempts: number;
  callCapDays: number;
  whatsAppCapMaxAttempts: number;
  whatsAppCapDays: number;
  smsCapMaxAttempts: number;
  smsCapDays: number;
  quietHoursEnabled: boolean;
  quietHoursStart: string; // '19:00'
  quietHoursEnd: string; // '09:00'
  enforceTimezone: string;
  timezone?: string; // IANA timezone, e.g. 'Asia/Kolkata'
  dncEnforcement?: boolean;
  optOutEnforcement?: boolean;
  pauseEnforcement?: boolean;
  preferredChannelEnforcement?: boolean;
  updatedAt?: string;
  updatedBy?: string;
  version?: number;
}

export interface ChannelRoutingRule {
  id: string;
  tenantId?: string;
  pipelineStageOrCampaign: string;
  primaryChannel: 'WhatsApp' | 'Call' | 'SMS';
  waitPeriodHours: number;
  fallbackChannel: 'Call' | 'WhatsApp' | 'SMS' | 'None';
  triggerCondition: 'No response' | 'Unanswered call' | 'Delivered but unread';
  active: boolean;
  notes: string;
}

export interface ComplianceWatchCategory {
  id: string;
  tenantId?: string;
  categoryName: string;
  volumeCount: number;
  volumeChangePercent: number; // e.g. +85%
  isHighScrutiny: boolean;
  complaintRiskScore: 'Low' | 'Medium' | 'High' | 'Critical';
  trendPoints: number[]; // Sparkline data points
  lastAuditDate: string;
  flaggedReasons: string[];
}

// ==========================================
// AUTOMOTIVE FINANCE — LOAN PRODUCT TYPES (DP-CRM-002-A)
// ==========================================

export type LoanProductCategory =
  | 'personal_loan'
  | 'business_loan'
  | 'car_personal_loan'
  | 'car_loan'
  | 'used_car_loan'
  | 'car_loan_top_up'
  | 'loan_against_car'
  | 'custom_loan_product';

export type LoanProductStatus = 'active' | 'inactive';

export type InterestRateType =
  | 'unconfigured'
  | 'fixed'
  | 'reducing_balance'
  | 'floating'
  | 'flat'
  | 'hybrid';

export type LoanCustomerCategory =
  | 'salaried'
  | 'self_employed_professional'
  | 'self_employed_business'
  | 'corporate'
  | 'partnership'
  | 'nri'
  | 'other';

export type LoanEligibilityRuleType =
  | 'customer_category'
  | 'income'
  | 'age'
  | 'employment'
  | 'vehicle_age'
  | 'credit_bureau'
  | 'ltv'
  | 'custom';

export type LoanEligibilityOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'between'
  | 'boolean'
  | 'manual_review';

export type LoanDocumentCategory =
  | 'identity'
  | 'address'
  | 'income'
  | 'banking'
  | 'vehicle'
  | 'business'
  | 'collateral'
  | 'other';

export type LoanWorkflowStageType =
  | 'intake'
  | 'profiling'
  | 'document_collection'
  | 'eligibility_check'
  | 'login'
  | 'sanction'
  | 'disbursement'
  | 'handover'
  | 'custom';

export type LoanWorkflowOwnerRole =
  | 'telecaller'
  | 'tl'
  | 'tl_head'
  | 'owner'
  | 'cto'
  | 'it';

export interface LoanProduct {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  category: LoanProductCategory;
  description: string;
  status: LoanProductStatus;
  currency: string;
  minAmountMinor: number;
  maxAmountMinor: number;
  minTenureMonths: number;
  maxTenureMonths: number;
  interestRateType: InterestRateType;
  applicableCustomerCategories: LoanCustomerCategory[];
  currentRevisionNumber: number;
  currentRevisionId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export interface LoanProductPolicyRevision {
  id: string;
  tenantId: string;
  productId: string;
  revisionNumber: number;
  status: 'active' | 'superseded';
  changeSummary: string;
  currency: string;
  minAmountMinor: number;
  maxAmountMinor: number;
  minTenureMonths: number;
  maxTenureMonths: number;
  interestRateType: InterestRateType;
  applicableCustomerCategories: LoanCustomerCategory[];
  createdAt: string;
  createdBy: string;
  eligibilityRulesCount?: number;
  documentRequirementsCount?: number;
  workflowStagesCount?: number;
}

export interface LoanProductEligibilityRule {
  id: string;
  tenantId: string;
  productId: string;
  revisionId: string;
  ruleKey: string;
  label: string;
  ruleType: LoanEligibilityRuleType;
  operator: LoanEligibilityOperator;
  ruleValue: unknown;
  unit?: string | null;
  isMandatory: boolean;
  enabled: boolean;
  sortOrder: number;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoanProductDocumentRequirement {
  id: string;
  tenantId: string;
  productId: string;
  revisionId: string;
  documentCode: string;
  documentName: string;
  category: LoanDocumentCategory;
  mandatory: boolean;
  applicableCustomerCategories: LoanCustomerCategory[];
  stageKey?: string | null;
  description?: string | null;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface LoanProductWorkflowStage {
  id: string;
  tenantId: string;
  productId: string;
  revisionId: string;
  stageKey: string;
  stageName: string;
  stageOrder: number;
  stageType: LoanWorkflowStageType;
  ownerRole: LoanWorkflowOwnerRole;
  slaHours?: number | null;
  requiresApproval: boolean;
  enabled: boolean;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoanProductDetail {
  product: LoanProduct;
  currentRevision: LoanProductPolicyRevision | null;
  eligibilityRules: LoanProductEligibilityRule[];
  documentRequirements: LoanProductDocumentRequirement[];
  workflowStages: LoanProductWorkflowStage[];
  revisionCount: number;
  permissions: {
    canManage: boolean;
  };
}

export interface LoanProductListResponse {
  products: LoanProduct[];
  summary: {
    total: number;
    active: number;
    inactive: number;
    totalRevisions: number;
  };
  permissions: {
    canManage: boolean;
    activeOnly: boolean;
  };
}

export * from './types/financialProfiling';



