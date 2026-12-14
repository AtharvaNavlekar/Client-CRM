import { AppError } from '../middleware/errorHandler';
import { assertAllowedKeys as assertAllowedKeySet } from './requestValidation';
import {
  ALLOWED_CURRENCIES,
  ALLOWED_CUSTOMER_CATEGORIES,
  MAX_LOAN_AMOUNT_MINOR,
  MAX_TENURE_MONTHS,
  MIN_TENURE_MONTHS,
} from './loanProductValidation';
import type {
  CustomerCreditScoreBand,
  CustomerEmploymentType,
  CustomerFinancialProfileStatus,
  CustomerLoanEnquiryStatus,
  CustomerResidenceType,
  FinancialObligationType,
  IncomeProofAvailability,
  LoanCustomerCategory,
  VehicleCondition,
  VehicleRelationshipType,
} from '../../src/types';

export const ALLOWED_RESIDENCE_TYPES: readonly CustomerResidenceType[] = [
  'owned_self',
  'owned_family',
  'rented',
  'company_provided',
  'other',
] as const;

export const ALLOWED_CREDIT_SCORE_BANDS: readonly CustomerCreditScoreBand[] = [
  'unknown',
  'below_600',
  '600_649',
  '650_699',
  '700_749',
  '750_plus',
] as const;

export const ALLOWED_PROFILE_STATUSES: readonly CustomerFinancialProfileStatus[] = [
  'draft',
  'active',
  'archived',
] as const;

export const ALLOWED_ENQUIRY_STATUSES: readonly CustomerLoanEnquiryStatus[] = [
  'draft',
  'profiling',
  'submitted_for_review',
  'withdrawn',
  'closed',
] as const;

export const ALLOWED_EMPLOYMENT_TYPES: readonly CustomerEmploymentType[] = [
  'salaried',
  'self_employed_professional',
  'self_employed_business',
  'corporate',
  'partnership',
  'pension',
  'rental',
  'other',
] as const;

export const ALLOWED_INCOME_PROOF_AVAILABILITY: readonly IncomeProofAvailability[] = [
  'not_declared',
  'salary_slip_available',
  'itr_available',
  'bank_statement_available',
  'audited_financials_available',
  'other_available',
] as const;

export const ALLOWED_OBLIGATION_TYPES: readonly FinancialObligationType[] = [
  'home_loan',
  'auto_loan',
  'personal_loan',
  'business_loan',
  'credit_card',
  'consumer_durable',
  'education_loan',
  'other',
] as const;

export const ALLOWED_VEHICLE_RELATIONSHIP_TYPES: readonly VehicleRelationshipType[] = [
  'target_purchase',
  'existing_owned',
  'collateral',
  'trade_in',
] as const;

export const ALLOWED_VEHICLE_CONDITIONS: readonly VehicleCondition[] = ['new', 'used'] as const;

// Explicitly prohibited fields: Aadhaar/PAN/KYC documents, bank credentials, and eligibility/approval decisions
const PROHIBITED_FIELD_PATTERNS: readonly RegExp[] = [
  /aadhaa?r/i,
  /^pan(?:$|_|number|card|no|id)/i,
  /passport/i,
  /driving.?licen[cs]e/i,
  /voter.?id/i,
  /^kyc/i,
  /kyc.?doc/i,
  /document.?base64/i,
  /document.?url/i,
  /document.?file/i,
  /bank.?account.?num/i,
  /account.?number/i,
  /^ifsc/i,
  /bureau.?report/i,
  /credit.?report/i,
  /eligibility.?decision/i,
  /eligibility.?status/i,
  /eligibility.?score/i,
  /credit.?decision/i,
  /approval.?decision/i,
  /sanction.?amount/i,
  /^(?:is_)?approved$/i,
  /^(?:is_)?rejected$/i,
];

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function validationError(message: string): never {
  throw new AppError('VALIDATION_ERROR', 400, message);
}

/**
 * Recursively rejects payloads containing prohibited KYC identity numbers/documents
 * (Aadhaar, PAN, KYC uploads, raw bank account numbers) or premature eligibility/approval decision fields.
 */
export function assertNoProhibitedFinancialFields(value: unknown, label = 'payload'): void {
  if (!value || typeof value !== 'object') return;
  const stack: { node: unknown; depth: number }[] = [{ node: value, depth: 0 }];
  let visited = 0;

  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (++visited > 5000 || depth > 12) {
      validationError(`${label} exceeds allowed structure depth`);
    }
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const item of node) {
        stack.push({ node: item, depth: depth + 1 });
      }
      continue;
    }
    for (const key of Object.getOwnPropertyNames(node)) {
      if (RESERVED_KEYS.has(key)) {
        validationError(`Invalid reserved key in ${label}`);
      }
      for (const pattern of PROHIBITED_FIELD_PATTERNS) {
        if (pattern.test(key)) {
          validationError(
            `Prohibited field "${key}" in ${label}: KYC/Aadhaar/PAN documents and eligibility decision fields are not permitted in financial profiling`
          );
        }
      }
      stack.push({ node: (node as Record<string, unknown>)[key], depth: depth + 1 });
    }
  }
}

function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    validationError(`${label} must be a JSON object`);
  }
  assertNoProhibitedFinancialFields(value, label);
  return value as Record<string, unknown>;
}

function assertAllowedKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  assertAllowedKeySet(value, new Set(keys), label);
}

function validateId(value: unknown, field: string): string {
  if (typeof value !== 'string') validationError(`${field} must be a string`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    validationError(`${field} has an invalid identifier format`);
  }
  return trimmed;
}

function validateRequiredText(value: unknown, field: string, minLen: number, maxLen: number): string {
  if (typeof value !== 'string') validationError(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    validationError(`${field} must be between ${minLen} and ${maxLen} characters`);
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(trimmed)) {
    validationError(`${field} contains invalid control characters`);
  }
  return trimmed;
}

function validateOptionalText(value: unknown, field: string, maxLen: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') validationError(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLen) {
    validationError(`${field} must be at most ${maxLen} characters`);
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(trimmed)) {
    validationError(`${field} contains invalid control characters`);
  }
  return trimmed;
}

export function validateMinorUnits(
  value: unknown,
  field: string,
  options: { allowZero?: boolean } = { allowZero: true }
): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    !Number.isSafeInteger(value)
  ) {
    validationError(`${field} must be an exact safe integer in minor currency units`);
  }
  const minVal = options.allowZero === false ? 1 : 0;
  if (value < minVal || value > MAX_LOAN_AMOUNT_MINOR) {
    validationError(`${field} must be between ${minVal} and ${MAX_LOAN_AMOUNT_MINOR} minor units`);
  }
  return value;
}

function validateOptionalMinorUnits(value: unknown, field: string): number | null {
  if (value === undefined || value === null) return null;
  return validateMinorUnits(value, field, { allowZero: true });
}

function validateOptionalBoundedInt(
  value: unknown,
  field: string,
  min: number,
  max: number
): number | null {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    validationError(`${field} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function validatePositiveVersion(value: unknown, field = 'version'): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 1_000_000_000
  ) {
    validationError(`${field} must be a positive integer`);
  }
  return value;
}

function validateCurrency(value: unknown): string {
  if (value === undefined || value === null) return 'INR';
  if (typeof value !== 'string') validationError('currency must be an ISO currency code string');
  const code = value.trim().toUpperCase();
  if (!ALLOWED_CURRENCIES.has(code)) {
    validationError(`Unsupported currency "${code}"`);
  }
  return code;
}

function validateEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    validationError(`Invalid ${field}. Allowed: ${allowed.join(', ')}`);
  }
  return value as T;
}

export interface ValidatedCreateFinancialProfileInput {
  leadId: string;
  customerCategory: LoanCustomerCategory;
  residenceType: CustomerResidenceType;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  ageYears: number | null;
  dependentsCount: number | null;
  bankingVintageMonths: number | null;
  primaryBankName: string | null;
  creditScoreBand: CustomerCreditScoreBand;
  currency: string;
  profileStatus: CustomerFinancialProfileStatus;
  changeSummary: string;
}

export function validateCreateFinancialProfileInput(
  body: unknown
): ValidatedCreateFinancialProfileInput {
  const raw = assertPlainObject(body, 'customer financial profile');
  assertAllowedKeys(
    raw,
    [
      'leadId',
      'customerCategory',
      'residenceType',
      'city',
      'state',
      'postalCode',
      'ageYears',
      'dependentsCount',
      'bankingVintageMonths',
      'primaryBankName',
      'creditScoreBand',
      'currency',
      'profileStatus',
      'changeSummary',
    ],
    'customer financial profile'
  );

  const postalCode = validateOptionalText(raw.postalCode, 'postalCode', 20);
  if (postalCode !== null && !/^[A-Za-z0-9 -]{3,20}$/.test(postalCode)) {
    validationError('postalCode contains invalid characters');
  }

  return {
    leadId: validateId(raw.leadId, 'leadId'),
    customerCategory: validateEnum(raw.customerCategory, ALLOWED_CUSTOMER_CATEGORIES, 'customerCategory'),
    residenceType:
      raw.residenceType === undefined
        ? 'other'
        : validateEnum(raw.residenceType, ALLOWED_RESIDENCE_TYPES, 'residenceType'),
    city: validateOptionalText(raw.city, 'city', 80),
    state: validateOptionalText(raw.state, 'state', 80),
    postalCode,
    ageYears: validateOptionalBoundedInt(raw.ageYears, 'ageYears', 18, 100),
    dependentsCount: validateOptionalBoundedInt(raw.dependentsCount, 'dependentsCount', 0, 20),
    bankingVintageMonths: validateOptionalBoundedInt(
      raw.bankingVintageMonths,
      'bankingVintageMonths',
      0,
      720
    ),
    primaryBankName: validateOptionalText(raw.primaryBankName, 'primaryBankName', 100),
    creditScoreBand:
      raw.creditScoreBand === undefined
        ? 'unknown'
        : validateEnum(raw.creditScoreBand, ALLOWED_CREDIT_SCORE_BANDS, 'creditScoreBand'),
    currency: validateCurrency(raw.currency),
    profileStatus:
      raw.profileStatus === undefined
        ? 'draft'
        : validateEnum(raw.profileStatus, ALLOWED_PROFILE_STATUSES, 'profileStatus'),
    changeSummary:
      validateOptionalText(raw.changeSummary, 'changeSummary', 300) ??
      'Initial customer financial profile created',
  };
}

export interface ValidatedUpdateFinancialProfileInput {
  version: number;
  customerCategory?: LoanCustomerCategory;
  residenceType?: CustomerResidenceType;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  ageYears?: number | null;
  dependentsCount?: number | null;
  bankingVintageMonths?: number | null;
  primaryBankName?: string | null;
  creditScoreBand?: CustomerCreditScoreBand;
  currency?: string;
  profileStatus?: CustomerFinancialProfileStatus;
  changeSummary: string;
}

export function validateUpdateFinancialProfileInput(
  body: unknown
): ValidatedUpdateFinancialProfileInput {
  const raw = assertPlainObject(body, 'customer financial profile update');
  assertAllowedKeys(
    raw,
    [
      'version',
      'customerCategory',
      'residenceType',
      'city',
      'state',
      'postalCode',
      'ageYears',
      'dependentsCount',
      'bankingVintageMonths',
      'primaryBankName',
      'creditScoreBand',
      'currency',
      'profileStatus',
      'changeSummary',
    ],
    'customer financial profile update'
  );

  const out: ValidatedUpdateFinancialProfileInput = {
    version: validatePositiveVersion(raw.version, 'version'),
    changeSummary:
      validateOptionalText(raw.changeSummary, 'changeSummary', 300) ??
      'Updated customer financial profile',
  };

  if (raw.customerCategory !== undefined) {
    out.customerCategory = validateEnum(
      raw.customerCategory,
      ALLOWED_CUSTOMER_CATEGORIES,
      'customerCategory'
    );
  }
  if (raw.residenceType !== undefined) {
    out.residenceType = validateEnum(raw.residenceType, ALLOWED_RESIDENCE_TYPES, 'residenceType');
  }
  if (raw.city !== undefined) out.city = validateOptionalText(raw.city, 'city', 80);
  if (raw.state !== undefined) out.state = validateOptionalText(raw.state, 'state', 80);
  if (raw.postalCode !== undefined) {
    const postalCode = validateOptionalText(raw.postalCode, 'postalCode', 20);
    if (postalCode !== null && !/^[A-Za-z0-9 -]{3,20}$/.test(postalCode)) {
      validationError('postalCode contains invalid characters');
    }
    out.postalCode = postalCode;
  }
  if (raw.ageYears !== undefined) {
    out.ageYears = validateOptionalBoundedInt(raw.ageYears, 'ageYears', 18, 100);
  }
  if (raw.dependentsCount !== undefined) {
    out.dependentsCount = validateOptionalBoundedInt(raw.dependentsCount, 'dependentsCount', 0, 20);
  }
  if (raw.bankingVintageMonths !== undefined) {
    out.bankingVintageMonths = validateOptionalBoundedInt(
      raw.bankingVintageMonths,
      'bankingVintageMonths',
      0,
      720
    );
  }
  if (raw.primaryBankName !== undefined) {
    out.primaryBankName = validateOptionalText(raw.primaryBankName, 'primaryBankName', 100);
  }
  if (raw.creditScoreBand !== undefined) {
    out.creditScoreBand = validateEnum(
      raw.creditScoreBand,
      ALLOWED_CREDIT_SCORE_BANDS,
      'creditScoreBand'
    );
  }
  if (raw.currency !== undefined) out.currency = validateCurrency(raw.currency);
  if (raw.profileStatus !== undefined) {
    out.profileStatus = validateEnum(raw.profileStatus, ALLOWED_PROFILE_STATUSES, 'profileStatus');
  }

  return out;
}

export interface ValidatedCreateLoanEnquiryInput {
  financialProfileId: string;
  leadId: string;
  loanProductId: string;
  policyRevisionId: string;
  enquiryCode?: string;
  status: CustomerLoanEnquiryStatus;
  currency: string;
  requestedAmountMinor: number;
  requestedTenureMonths: number;
  downPaymentMinor: number | null;
  purposeNotes: string;
}

export function validateCreateLoanEnquiryInput(body: unknown): ValidatedCreateLoanEnquiryInput {
  const raw = assertPlainObject(body, 'customer loan enquiry');
  assertAllowedKeys(
    raw,
    [
      'financialProfileId',
      'leadId',
      'loanProductId',
      'policyRevisionId',
      'enquiryCode',
      'status',
      'currency',
      'requestedAmountMinor',
      'requestedTenureMonths',
      'downPaymentMinor',
      'purposeNotes',
    ],
    'customer loan enquiry'
  );

  let enquiryCode: string | undefined;
  if (raw.enquiryCode !== undefined && raw.enquiryCode !== null && raw.enquiryCode !== '') {
    enquiryCode = validateRequiredText(raw.enquiryCode, 'enquiryCode', 3, 50).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,49}$/.test(enquiryCode)) {
      validationError('enquiryCode must use uppercase letters, digits, underscores, or hyphens');
    }
  }

  const requestedTenureMonths = validateOptionalBoundedInt(
    raw.requestedTenureMonths,
    'requestedTenureMonths',
    MIN_TENURE_MONTHS,
    MAX_TENURE_MONTHS
  );
  if (requestedTenureMonths === null) {
    validationError('requestedTenureMonths is required');
  }

  return {
    financialProfileId: validateId(raw.financialProfileId, 'financialProfileId'),
    leadId: validateId(raw.leadId, 'leadId'),
    loanProductId: validateId(raw.loanProductId, 'loanProductId'),
    policyRevisionId: validateId(raw.policyRevisionId, 'policyRevisionId'),
    enquiryCode,
    status:
      raw.status === undefined
        ? 'draft'
        : validateEnum(raw.status, ALLOWED_ENQUIRY_STATUSES, 'status'),
    currency: validateCurrency(raw.currency),
    requestedAmountMinor: validateMinorUnits(raw.requestedAmountMinor, 'requestedAmountMinor', {
      allowZero: false,
    }),
    requestedTenureMonths,
    downPaymentMinor: validateOptionalMinorUnits(raw.downPaymentMinor, 'downPaymentMinor'),
    purposeNotes: validateOptionalText(raw.purposeNotes, 'purposeNotes', 1000) ?? '',
  };
}

export interface ValidatedCreateIncomeEmploymentInput {
  financialProfileId: string;
  employmentType: CustomerEmploymentType;
  employerOrBusinessName: string;
  industrySector: string | null;
  designationOrRole: string | null;
  currentTenureMonths: number | null;
  totalExperienceMonths: number | null;
  currency: string;
  incomeKnown: boolean;
  grossMonthlyIncomeMinor: number | null;
  netMonthlyIncomeMinor: number | null;
  annualTurnoverMinor: number | null;
  incomeProofAvailability: IncomeProofAvailability;
  isPrimary: boolean;
}

export type ValidatedCreateIncomeEmploymentApiInput = Omit<
  ValidatedCreateIncomeEmploymentInput,
  'financialProfileId'
>;

export interface ValidatedUpdateIncomeEmploymentInput {
  version: number;
  employmentType?: CustomerEmploymentType;
  employerOrBusinessName?: string;
  industrySector?: string | null;
  designationOrRole?: string | null;
  currentTenureMonths?: number | null;
  totalExperienceMonths?: number | null;
  currency?: string;
  incomeKnown?: boolean;
  grossMonthlyIncomeMinor?: number | null;
  netMonthlyIncomeMinor?: number | null;
  annualTurnoverMinor?: number | null;
  incomeProofAvailability?: IncomeProofAvailability;
}

export interface ValidatedIncomeLifecycleActionInput {
  version: number;
}

function validateIncomeFieldsCore(
  raw: Record<string, unknown>
): ValidatedCreateIncomeEmploymentApiInput {
  if (raw.incomeKnown !== undefined && typeof raw.incomeKnown !== 'boolean') {
    validationError('incomeKnown must be a boolean');
  }
  const incomeKnown = typeof raw.incomeKnown === 'boolean' ? raw.incomeKnown : true;

  let grossMonthlyIncomeMinor: number | null = null;
  let netMonthlyIncomeMinor: number | null = null;

  if (incomeKnown) {
    grossMonthlyIncomeMinor = validateMinorUnits(
      raw.grossMonthlyIncomeMinor,
      'grossMonthlyIncomeMinor'
    );
    netMonthlyIncomeMinor = validateMinorUnits(
      raw.netMonthlyIncomeMinor,
      'netMonthlyIncomeMinor'
    );
    if (netMonthlyIncomeMinor > grossMonthlyIncomeMinor) {
      validationError('netMonthlyIncomeMinor cannot exceed grossMonthlyIncomeMinor');
    }
  } else {
    if (
      (raw.grossMonthlyIncomeMinor !== undefined && raw.grossMonthlyIncomeMinor !== null) ||
      (raw.netMonthlyIncomeMinor !== undefined && raw.netMonthlyIncomeMinor !== null)
    ) {
      validationError(
        'grossMonthlyIncomeMinor and netMonthlyIncomeMinor must be null or omitted when incomeKnown is false'
      );
    }
  }

  if (raw.isPrimary !== undefined && typeof raw.isPrimary !== 'boolean') {
    validationError('isPrimary must be a boolean');
  }

  const currentTenureMonths = validateOptionalBoundedInt(
    raw.currentTenureMonths,
    'currentTenureMonths',
    0,
    720
  );
  const totalExperienceMonths = validateOptionalBoundedInt(
    raw.totalExperienceMonths,
    'totalExperienceMonths',
    0,
    720
  );
  if (
    currentTenureMonths !== null &&
    totalExperienceMonths !== null &&
    currentTenureMonths > totalExperienceMonths
  ) {
    validationError('currentTenureMonths cannot exceed totalExperienceMonths');
  }

  return {
    employmentType: validateEnum(raw.employmentType, ALLOWED_EMPLOYMENT_TYPES, 'employmentType'),
    employerOrBusinessName: validateRequiredText(
      raw.employerOrBusinessName,
      'employerOrBusinessName',
      1,
      160
    ),
    industrySector: validateOptionalText(raw.industrySector, 'industrySector', 100),
    designationOrRole: validateOptionalText(raw.designationOrRole, 'designationOrRole', 100),
    currentTenureMonths,
    totalExperienceMonths,
    currency: validateCurrency(raw.currency),
    incomeKnown,
    grossMonthlyIncomeMinor,
    netMonthlyIncomeMinor,
    annualTurnoverMinor: validateOptionalMinorUnits(raw.annualTurnoverMinor, 'annualTurnoverMinor'),
    incomeProofAvailability:
      raw.incomeProofAvailability === undefined
        ? 'not_declared'
        : validateEnum(
            raw.incomeProofAvailability,
            ALLOWED_INCOME_PROOF_AVAILABILITY,
            'incomeProofAvailability'
          ),
    isPrimary: typeof raw.isPrimary === 'boolean' ? raw.isPrimary : false,
  };
}

export function validateCreateIncomeEmploymentInput(
  body: unknown
): ValidatedCreateIncomeEmploymentInput {
  const raw = assertPlainObject(body, 'customer income and employment');
  assertAllowedKeys(
    raw,
    [
      'financialProfileId',
      'employmentType',
      'employerOrBusinessName',
      'industrySector',
      'designationOrRole',
      'currentTenureMonths',
      'totalExperienceMonths',
      'currency',
      'incomeKnown',
      'grossMonthlyIncomeMinor',
      'netMonthlyIncomeMinor',
      'annualTurnoverMinor',
      'incomeProofAvailability',
      'isPrimary',
    ],
    'customer income and employment'
  );

  return {
    financialProfileId: validateId(raw.financialProfileId, 'financialProfileId'),
    ...validateIncomeFieldsCore(raw),
  };
}

export function validateCreateIncomeEmploymentApiInput(
  body: unknown
): ValidatedCreateIncomeEmploymentApiInput {
  const raw = assertPlainObject(body, 'customer income and employment');
  assertAllowedKeys(
    raw,
    [
      'employmentType',
      'employerOrBusinessName',
      'industrySector',
      'designationOrRole',
      'currentTenureMonths',
      'totalExperienceMonths',
      'currency',
      'incomeKnown',
      'grossMonthlyIncomeMinor',
      'netMonthlyIncomeMinor',
      'annualTurnoverMinor',
      'incomeProofAvailability',
      'isPrimary',
    ],
    'customer income and employment'
  );

  return validateIncomeFieldsCore(raw);
}

export function validateUpdateIncomeEmploymentInput(
  body: unknown
): ValidatedUpdateIncomeEmploymentInput {
  const raw = assertPlainObject(body, 'customer income and employment update');
  assertAllowedKeys(
    raw,
    [
      'version',
      'employmentType',
      'employerOrBusinessName',
      'industrySector',
      'designationOrRole',
      'currentTenureMonths',
      'totalExperienceMonths',
      'currency',
      'incomeKnown',
      'grossMonthlyIncomeMinor',
      'netMonthlyIncomeMinor',
      'annualTurnoverMinor',
      'incomeProofAvailability',
    ],
    'customer income and employment update'
  );

  const out: ValidatedUpdateIncomeEmploymentInput = {
    version: validatePositiveVersion(raw.version, 'version'),
  };

  if (raw.employmentType !== undefined) {
    out.employmentType = validateEnum(
      raw.employmentType,
      ALLOWED_EMPLOYMENT_TYPES,
      'employmentType'
    );
  }
  if (raw.employerOrBusinessName !== undefined) {
    out.employerOrBusinessName = validateRequiredText(
      raw.employerOrBusinessName,
      'employerOrBusinessName',
      1,
      160
    );
  }
  if (raw.industrySector !== undefined) {
    out.industrySector = validateOptionalText(raw.industrySector, 'industrySector', 100);
  }
  if (raw.designationOrRole !== undefined) {
    out.designationOrRole = validateOptionalText(raw.designationOrRole, 'designationOrRole', 100);
  }
  if (raw.currentTenureMonths !== undefined) {
    out.currentTenureMonths = validateOptionalBoundedInt(
      raw.currentTenureMonths,
      'currentTenureMonths',
      0,
      720
    );
  }
  if (raw.totalExperienceMonths !== undefined) {
    out.totalExperienceMonths = validateOptionalBoundedInt(
      raw.totalExperienceMonths,
      'totalExperienceMonths',
      0,
      720
    );
  }
  if (raw.currency !== undefined) {
    out.currency = validateCurrency(raw.currency);
  }
  if (raw.incomeKnown !== undefined) {
    if (typeof raw.incomeKnown !== 'boolean') {
      validationError('incomeKnown must be a boolean');
    }
    out.incomeKnown = raw.incomeKnown;
  }
  if (raw.grossMonthlyIncomeMinor !== undefined) {
    out.grossMonthlyIncomeMinor =
      raw.grossMonthlyIncomeMinor === null
        ? null
        : validateMinorUnits(raw.grossMonthlyIncomeMinor, 'grossMonthlyIncomeMinor');
  }
  if (raw.netMonthlyIncomeMinor !== undefined) {
    out.netMonthlyIncomeMinor =
      raw.netMonthlyIncomeMinor === null
        ? null
        : validateMinorUnits(raw.netMonthlyIncomeMinor, 'netMonthlyIncomeMinor');
  }
  if (raw.annualTurnoverMinor !== undefined) {
    out.annualTurnoverMinor = validateOptionalMinorUnits(
      raw.annualTurnoverMinor,
      'annualTurnoverMinor'
    );
  }
  if (raw.incomeProofAvailability !== undefined) {
    out.incomeProofAvailability = validateEnum(
      raw.incomeProofAvailability,
      ALLOWED_INCOME_PROOF_AVAILABILITY,
      'incomeProofAvailability'
    );
  }

  return out;
}

export function validateIncomeLifecycleActionInput(
  body: unknown
): ValidatedIncomeLifecycleActionInput {
  const raw = assertPlainObject(body, 'income lifecycle action');
  assertAllowedKeys(raw, ['version'], 'income lifecycle action');
  return {
    version: validatePositiveVersion(raw.version, 'version'),
  };
}

export interface ValidatedCreateFinancialObligationInput {
  financialProfileId: string;
  obligationType: FinancialObligationType;
  lenderName: string | null;
  currency: string;
  monthlyEmiMinor: number;
  outstandingPrincipalMinor: number | null;
  remainingTenureMonths: number | null;
  toBeForeclosed: boolean;
  notes: string | null;
}

export function validateCreateFinancialObligationInput(
  body: unknown
): ValidatedCreateFinancialObligationInput {
  const raw = assertPlainObject(body, 'customer financial obligation');
  assertAllowedKeys(
    raw,
    [
      'financialProfileId',
      'obligationType',
      'lenderName',
      'currency',
      'monthlyEmiMinor',
      'outstandingPrincipalMinor',
      'remainingTenureMonths',
      'toBeForeclosed',
      'notes',
    ],
    'customer financial obligation'
  );

  if (raw.toBeForeclosed !== undefined && typeof raw.toBeForeclosed !== 'boolean') {
    validationError('toBeForeclosed must be a boolean');
  }

  return {
    financialProfileId: validateId(raw.financialProfileId, 'financialProfileId'),
    obligationType: validateEnum(raw.obligationType, ALLOWED_OBLIGATION_TYPES, 'obligationType'),
    lenderName: validateOptionalText(raw.lenderName, 'lenderName', 120),
    currency: validateCurrency(raw.currency),
    monthlyEmiMinor: validateMinorUnits(raw.monthlyEmiMinor, 'monthlyEmiMinor'),
    outstandingPrincipalMinor: validateOptionalMinorUnits(
      raw.outstandingPrincipalMinor,
      'outstandingPrincipalMinor'
    ),
    remainingTenureMonths: validateOptionalBoundedInt(
      raw.remainingTenureMonths,
      'remainingTenureMonths',
      0,
      600
    ),
    toBeForeclosed: typeof raw.toBeForeclosed === 'boolean' ? raw.toBeForeclosed : false,
    notes: validateOptionalText(raw.notes, 'notes', 500),
  };
}

export interface ValidatedCreateVehicleRelationshipInput {
  financialProfileId: string;
  enquiryId: string | null;
  relationshipType: VehicleRelationshipType;
  vehicleCondition: VehicleCondition;
  make: string;
  model: string;
  variant: string | null;
  manufactureYear: number | null;
  registrationStateCode: string | null;
  odometerKm: number | null;
  ownershipCount: number | null;
  currency: string;
  exShowroomPriceMinor: number | null;
  onRoadPriceMinor: number | null;
  estimatedMarketValueMinor: number | null;
  existingHypothecation: boolean;
  existingLenderName: string | null;
}

export function validateCreateVehicleRelationshipInput(
  body: unknown
): ValidatedCreateVehicleRelationshipInput {
  const raw = assertPlainObject(body, 'customer vehicle relationship');
  assertAllowedKeys(
    raw,
    [
      'financialProfileId',
      'enquiryId',
      'relationshipType',
      'vehicleCondition',
      'make',
      'model',
      'variant',
      'manufactureYear',
      'registrationStateCode',
      'odometerKm',
      'ownershipCount',
      'currency',
      'exShowroomPriceMinor',
      'onRoadPriceMinor',
      'estimatedMarketValueMinor',
      'existingHypothecation',
      'existingLenderName',
    ],
    'customer vehicle relationship'
  );

  let registrationStateCode: string | null = null;
  if (raw.registrationStateCode !== undefined && raw.registrationStateCode !== null && raw.registrationStateCode !== '') {
    registrationStateCode = validateRequiredText(
      raw.registrationStateCode,
      'registrationStateCode',
      2,
      10
    ).toUpperCase();
    if (!/^[A-Z]{2,10}$/.test(registrationStateCode)) {
      validationError('registrationStateCode must be a 2-10 character uppercase state code only');
    }
  }

  if (
    raw.existingHypothecation !== undefined &&
    typeof raw.existingHypothecation !== 'boolean'
  ) {
    validationError('existingHypothecation must be a boolean');
  }

  return {
    financialProfileId: validateId(raw.financialProfileId, 'financialProfileId'),
    enquiryId:
      raw.enquiryId === undefined || raw.enquiryId === null || raw.enquiryId === ''
        ? null
        : validateId(raw.enquiryId, 'enquiryId'),
    relationshipType: validateEnum(
      raw.relationshipType,
      ALLOWED_VEHICLE_RELATIONSHIP_TYPES,
      'relationshipType'
    ),
    vehicleCondition: validateEnum(
      raw.vehicleCondition,
      ALLOWED_VEHICLE_CONDITIONS,
      'vehicleCondition'
    ),
    make: validateRequiredText(raw.make, 'make', 1, 80),
    model: validateRequiredText(raw.model, 'model', 1, 100),
    variant: validateOptionalText(raw.variant, 'variant', 100),
    manufactureYear: validateOptionalBoundedInt(raw.manufactureYear, 'manufactureYear', 1980, 2100),
    registrationStateCode,
    odometerKm: validateOptionalBoundedInt(raw.odometerKm, 'odometerKm', 0, 2_000_000),
    ownershipCount: validateOptionalBoundedInt(raw.ownershipCount, 'ownershipCount', 0, 20),
    currency: validateCurrency(raw.currency),
    exShowroomPriceMinor: validateOptionalMinorUnits(
      raw.exShowroomPriceMinor,
      'exShowroomPriceMinor'
    ),
    onRoadPriceMinor: validateOptionalMinorUnits(raw.onRoadPriceMinor, 'onRoadPriceMinor'),
    estimatedMarketValueMinor: validateOptionalMinorUnits(
      raw.estimatedMarketValueMinor,
      'estimatedMarketValueMinor'
    ),
    existingHypothecation:
      typeof raw.existingHypothecation === 'boolean' ? raw.existingHypothecation : false,
    existingLenderName: validateOptionalText(raw.existingLenderName, 'existingLenderName', 120),
  };
}
