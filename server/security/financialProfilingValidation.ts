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
  FinancialInformationSource,
  FinancialObligationCategory,
  FinancialObligationType,
  FinancialVerificationStatus,
  IncomeProofAvailability,
  LoanCustomerCategory,
  ObligationBorrowerRelationship,
  ObligationInterestRateType,
  ObligationLifecycleStatus,
  ObligationOverdueStatus,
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

export const ALLOWED_OBLIGATION_CATEGORIES: readonly FinancialObligationCategory[] = [
  'secured_loan',
  'unsecured_loan',
  'revolving_credit',
  'other_declared',
] as const;

export const ALLOWED_OBLIGATION_TYPES: readonly FinancialObligationType[] = [
  'car_loan',
  'auto_loan',
  'two_wheeler_loan',
  'home_loan',
  'loan_against_property',
  'commercial_vehicle_loan',
  'gold_loan',
  'equipment_loan',
  'other_secured_loan',
  'personal_loan',
  'business_loan',
  'professional_loan',
  'education_loan',
  'consumer_durable',
  'other_unsecured_loan',
  'credit_card',
  'overdraft',
  'cash_credit',
  'other_revolving_credit',
  'bnpl',
  'informal_borrowing',
  'contractual_commitment',
  'other',
] as const;

export const OBLIGATION_TYPE_TO_CATEGORY: Record<
  FinancialObligationType,
  FinancialObligationCategory
> = {
  car_loan: 'secured_loan',
  auto_loan: 'secured_loan',
  two_wheeler_loan: 'secured_loan',
  home_loan: 'secured_loan',
  loan_against_property: 'secured_loan',
  commercial_vehicle_loan: 'secured_loan',
  gold_loan: 'secured_loan',
  equipment_loan: 'secured_loan',
  other_secured_loan: 'secured_loan',
  personal_loan: 'unsecured_loan',
  business_loan: 'unsecured_loan',
  professional_loan: 'unsecured_loan',
  education_loan: 'unsecured_loan',
  consumer_durable: 'unsecured_loan',
  other_unsecured_loan: 'unsecured_loan',
  credit_card: 'revolving_credit',
  overdraft: 'revolving_credit',
  cash_credit: 'revolving_credit',
  other_revolving_credit: 'revolving_credit',
  bnpl: 'other_declared',
  informal_borrowing: 'other_declared',
  contractual_commitment: 'other_declared',
  other: 'other_declared',
};

export const ALLOWED_BORROWER_RELATIONSHIPS: readonly ObligationBorrowerRelationship[] = [
  'primary_borrower',
  'co_borrower',
  'joint_borrower',
  'guarantor',
  'other_responsible',
] as const;

export const ALLOWED_OBLIGATION_LIFECYCLE_STATUSES: readonly ObligationLifecycleStatus[] = [
  'active',
  'closed',
  'foreclosed',
  'settled',
  'written_off',
  'unknown',
] as const;

export const ALLOWED_OBLIGATION_INTEREST_RATE_TYPES: readonly ObligationInterestRateType[] = [
  'fixed',
  'floating',
  'reducing_balance',
  'flat',
  'hybrid',
  'unknown',
] as const;

export const ALLOWED_OBLIGATION_OVERDUE_STATUSES: readonly ObligationOverdueStatus[] = [
  'none',
  'overdue',
  'unknown',
] as const;

export const ALLOWED_INFORMATION_SOURCES: readonly FinancialInformationSource[] = [
  'not_recorded',
  'customer_reported',
  'staff_entered',
] as const;

export const ALLOWED_VERIFICATION_STATUSES: readonly FinancialVerificationStatus[] = [
  'unverified',
  'customer_confirmed',
] as const;

export const ALLOWED_VEHICLE_RELATIONSHIP_TYPES: readonly VehicleRelationshipType[] = [
  'target_purchase',
  'existing_owned',
  'collateral',
  'trade_in',
] as const;

export const ALLOWED_VEHICLE_CONDITIONS: readonly VehicleCondition[] = ['new', 'used'] as const;

// Explicitly prohibited fields: Aadhaar/PAN/KYC documents, bank/loan/card credentials,
// card security secrets, premature eligibility/affordability calculations, and client-supplied aggregates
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
  /loan.?account.?num/i,
  /loan.?acc.?no/i,
  /account.?number/i,
  /account.?no/i,
  /card.?num/i,
  /card.?no/i,
  /primary.?account.?num/i,
  /^(?:card_?)?cvv2?$/i,
  /^(?:card_?)?cvc2?$/i,
  /^(?:atm_?|card_?|upi_?)?pin$/i,
  /^(?:sms_?|email_?|auth_?)?otp$/i,
  /card.?expiry/i,
  /expiry.?date/i,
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
  /^foir/i,
  /foir.?ratio/i,
  /^dti/i,
  /dti.?ratio/i,
  /debt.?to.?income/i,
  /^ltv/i,
  /ltv.?ratio/i,
  /loan.?to.?value/i,
  /disposable.?income/i,
  /amortization/i,
  /^monthlyExistingObligationsMinor$/i,
  /^knownActiveMonthlyObligationsMinor$/i,
  /^totalMonthlyObligations/i,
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

function validateOptionalIsoDate(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') validationError(`${field} must be a YYYY-MM-DD date string`);
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    validationError(`${field} must be formatted as YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1950 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    validationError(`${field} is not a valid calendar date`);
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    validationError(`${field} is not a valid calendar date`);
  }
  return trimmed;
}

export interface ObligationConsistencyState {
  obligationCategory: FinancialObligationCategory;
  obligationType: FinancialObligationType;
  borrowerRelationship?: ObligationBorrowerRelationship;
  isSecured: boolean | null;
  informationSource: FinancialInformationSource;
  verificationStatus: FinancialVerificationStatus;
  repaymentKnown: boolean;
  monthlyEmiMinor: number | null;
  customerAttributableMonthlyMinor: number | null;
  originalTenureMonths: number | null;
  remainingTenureMonths: number | null;
  emisPaidCount: number | null;
  emisRemainingCount: number | null;
  commencementDate: string | null;
  expectedMaturityDate: string | null;
  lastMissedRepaymentDate: string | null;
  closureDate: string | null;
  overdueStatus: ObligationOverdueStatus;
  overdueAmountMinor: number | null;
  bounceCount3m: number | null;
  bounceCount6m: number | null;
  bounceCount12m: number | null;
  missedCount3m: number | null;
  missedCount6m: number | null;
  missedCount12m: number | null;
  isSettled: boolean;
  lifecycleStatus: ObligationLifecycleStatus;
  toBeForeclosed: boolean;
}

export function validateMergedObligationConsistency(state: ObligationConsistencyState): void {
  const expectedCategory = OBLIGATION_TYPE_TO_CATEGORY[state.obligationType];
  if (state.obligationCategory !== expectedCategory) {
    validationError(
      `obligationCategory "${state.obligationCategory}" does not match obligationType "${state.obligationType}" (expected "${expectedCategory}")`
    );
  }

  if (state.obligationCategory === 'secured_loan' && state.isSecured === false) {
    validationError('isSecured cannot be false for a secured_loan obligation');
  }
  if (state.obligationCategory === 'unsecured_loan' && state.isSecured === true) {
    validationError('isSecured cannot be true for an unsecured_loan obligation');
  }

  if (
    state.verificationStatus === 'customer_confirmed' &&
    state.informationSource === 'not_recorded'
  ) {
    validationError('Record an informationSource before setting verificationStatus to customer_confirmed');
  }

  if (!state.repaymentKnown) {
    if (state.monthlyEmiMinor !== null || state.customerAttributableMonthlyMinor !== null) {
      validationError(
        'monthlyEmiMinor and customerAttributableMonthlyMinor must be null or omitted when repaymentKnown is false'
      );
    }
  } else {
    if (state.monthlyEmiMinor === null) {
      validationError('monthlyEmiMinor is required when repaymentKnown is true');
    }
    if (
      state.customerAttributableMonthlyMinor !== null &&
      state.customerAttributableMonthlyMinor > state.monthlyEmiMinor
    ) {
      validationError('customerAttributableMonthlyMinor cannot exceed monthlyEmiMinor');
    }
    if (
      state.borrowerRelationship === 'primary_borrower' &&
      state.customerAttributableMonthlyMinor !== null &&
      state.customerAttributableMonthlyMinor < state.monthlyEmiMinor
    ) {
      validationError(
        'primary_borrower liability cannot be understated via customerAttributableMonthlyMinor; use co_borrower, joint_borrower, or other_responsible for shared repayments'
      );
    }
  }

  if (
    state.originalTenureMonths !== null &&
    state.remainingTenureMonths !== null &&
    state.remainingTenureMonths > state.originalTenureMonths
  ) {
    validationError('remainingTenureMonths cannot exceed originalTenureMonths');
  }
  if (
    state.originalTenureMonths !== null &&
    state.emisPaidCount !== null &&
    state.emisPaidCount > state.originalTenureMonths
  ) {
    validationError('emisPaidCount cannot exceed originalTenureMonths');
  }
  if (
    state.originalTenureMonths !== null &&
    state.emisRemainingCount !== null &&
    state.emisRemainingCount > state.originalTenureMonths
  ) {
    validationError('emisRemainingCount cannot exceed originalTenureMonths');
  }

  if (
    state.commencementDate !== null &&
    state.expectedMaturityDate !== null &&
    state.commencementDate > state.expectedMaturityDate
  ) {
    validationError('commencementDate cannot be after expectedMaturityDate');
  }
  if (
    state.commencementDate !== null &&
    state.closureDate !== null &&
    state.commencementDate > state.closureDate
  ) {
    validationError('closureDate cannot be before commencementDate');
  }
  if (
    state.commencementDate !== null &&
    state.lastMissedRepaymentDate !== null &&
    state.commencementDate > state.lastMissedRepaymentDate
  ) {
    validationError('lastMissedRepaymentDate cannot be before commencementDate');
  }

  if (state.overdueStatus === 'none' && state.overdueAmountMinor !== null && state.overdueAmountMinor > 0) {
    validationError('overdueAmountMinor must be 0 or null when overdueStatus is "none"');
  }
  if (state.overdueStatus === 'unknown' && state.overdueAmountMinor !== null) {
    validationError('overdueAmountMinor must be null when overdueStatus is "unknown"');
  }

  if (
    state.bounceCount3m !== null &&
    state.bounceCount6m !== null &&
    state.bounceCount3m > state.bounceCount6m
  ) {
    validationError('bounceCount3m cannot exceed bounceCount6m');
  }
  if (
    state.bounceCount6m !== null &&
    state.bounceCount12m !== null &&
    state.bounceCount6m > state.bounceCount12m
  ) {
    validationError('bounceCount6m cannot exceed bounceCount12m');
  }
  if (
    state.bounceCount3m !== null &&
    state.bounceCount12m !== null &&
    state.bounceCount3m > state.bounceCount12m
  ) {
    validationError('bounceCount3m cannot exceed bounceCount12m');
  }

  if (
    state.missedCount3m !== null &&
    state.missedCount6m !== null &&
    state.missedCount3m > state.missedCount6m
  ) {
    validationError('missedCount3m cannot exceed missedCount6m');
  }
  if (
    state.missedCount6m !== null &&
    state.missedCount12m !== null &&
    state.missedCount6m > state.missedCount12m
  ) {
    validationError('missedCount6m cannot exceed missedCount12m');
  }
  if (
    state.missedCount3m !== null &&
    state.missedCount12m !== null &&
    state.missedCount3m > state.missedCount12m
  ) {
    validationError('missedCount3m cannot exceed missedCount12m');
  }

  if (state.lifecycleStatus === 'settled' && !state.isSettled) {
    validationError('isSettled cannot be false when lifecycleStatus is "settled"');
  }
  if (state.isSettled && (state.lifecycleStatus === 'closed' || state.lifecycleStatus === 'foreclosed')) {
    validationError('Settled obligations cannot be classified as repaid closed or foreclosed');
  }
  if (
    state.isSettled &&
    state.lifecycleStatus !== 'settled' &&
    state.lifecycleStatus !== 'written_off'
  ) {
    validationError('isSettled cannot be true unless lifecycleStatus is "settled" or "written_off"');
  }
  if (
    state.toBeForeclosed &&
    (state.lifecycleStatus === 'closed' ||
      state.lifecycleStatus === 'foreclosed' ||
      state.lifecycleStatus === 'settled' ||
      state.lifecycleStatus === 'written_off')
  ) {
    validationError(
      'toBeForeclosed cannot be true for an already closed, foreclosed, settled, or written_off obligation'
    );
  }
  if (
    state.closureDate !== null &&
    state.lifecycleStatus !== 'closed' &&
    state.lifecycleStatus !== 'foreclosed' &&
    state.lifecycleStatus !== 'settled' &&
    state.lifecycleStatus !== 'written_off'
  ) {
    validationError('closureDate is only valid for closed, foreclosed, settled, or written_off obligations');
  }
}

export interface ValidatedCreateFinancialObligationApiInput {
  obligationCategory: FinancialObligationCategory;
  obligationType: FinancialObligationType;
  isSecured: boolean | null;
  lenderName: string | null;
  borrowerRelationship: ObligationBorrowerRelationship;
  loanPurpose: string | null;
  informationSource: FinancialInformationSource;
  verificationStatus: FinancialVerificationStatus;
  currency: string;
  repaymentKnown: boolean;
  monthlyEmiMinor: number | null;
  customerAttributableMonthlyMinor: number | null;
  outstandingPrincipalMinor: number | null;
  originalSanctionedAmountMinor: number | null;
  originalDisbursedAmountMinor: number | null;
  creditLimitMinor: number | null;
  minimumMonthlyRepaymentMinor: number | null;
  interestRateBps: number | null;
  interestRateType: ObligationInterestRateType | null;
  originalTenureMonths: number | null;
  remainingTenureMonths: number | null;
  commencementDate: string | null;
  expectedMaturityDate: string | null;
  nextRepaymentDate: string | null;
  emisPaidCount: number | null;
  emisRemainingCount: number | null;
  overdueStatus: ObligationOverdueStatus;
  overdueAmountMinor: number | null;
  bounceCount3m: number | null;
  bounceCount6m: number | null;
  bounceCount12m: number | null;
  missedCount3m: number | null;
  missedCount6m: number | null;
  missedCount12m: number | null;
  lastMissedRepaymentDate: string | null;
  isRestructured: boolean;
  isSettled: boolean;
  lifecycleStatus: ObligationLifecycleStatus;
  closureDate: string | null;
  toBeForeclosed: boolean;
  notes: string | null;
}

const CREATE_OBLIGATION_ALLOWED_KEYS = [
  'obligationCategory',
  'obligationType',
  'isSecured',
  'lenderName',
  'borrowerRelationship',
  'loanPurpose',
  'informationSource',
  'verificationStatus',
  'currency',
  'repaymentKnown',
  'monthlyEmiMinor',
  'customerAttributableMonthlyMinor',
  'outstandingPrincipalMinor',
  'originalSanctionedAmountMinor',
  'originalDisbursedAmountMinor',
  'creditLimitMinor',
  'minimumMonthlyRepaymentMinor',
  'interestRateBps',
  'interestRateType',
  'originalTenureMonths',
  'remainingTenureMonths',
  'commencementDate',
  'expectedMaturityDate',
  'nextRepaymentDate',
  'emisPaidCount',
  'emisRemainingCount',
  'overdueStatus',
  'overdueAmountMinor',
  'bounceCount3m',
  'bounceCount6m',
  'bounceCount12m',
  'missedCount3m',
  'missedCount6m',
  'missedCount12m',
  'lastMissedRepaymentDate',
  'isRestructured',
  'isSettled',
  'lifecycleStatus',
  'closureDate',
  'toBeForeclosed',
  'notes',
] as const;

export function validateCreateFinancialObligationApiInput(
  body: unknown
): ValidatedCreateFinancialObligationApiInput {
  const raw = assertPlainObject(body, 'customer financial obligation');
  assertAllowedKeys(raw, CREATE_OBLIGATION_ALLOWED_KEYS, 'customer financial obligation');

  const obligationType = validateEnum(raw.obligationType, ALLOWED_OBLIGATION_TYPES, 'obligationType');
  const derivedCategory = OBLIGATION_TYPE_TO_CATEGORY[obligationType];
  const obligationCategory =
    raw.obligationCategory === undefined
      ? derivedCategory
      : validateEnum(raw.obligationCategory, ALLOWED_OBLIGATION_CATEGORIES, 'obligationCategory');

  if (raw.isSecured !== undefined && raw.isSecured !== null && typeof raw.isSecured !== 'boolean') {
    validationError('isSecured must be a boolean or null');
  }
  const defaultIsSecured =
    obligationCategory === 'secured_loan'
      ? true
      : obligationCategory === 'unsecured_loan' || obligationCategory === 'revolving_credit'
        ? false
        : null;
  const isSecured = raw.isSecured === undefined ? defaultIsSecured : (raw.isSecured as boolean | null);

  if (raw.repaymentKnown !== undefined && typeof raw.repaymentKnown !== 'boolean') {
    validationError('repaymentKnown must be a boolean');
  }
  const repaymentKnown = typeof raw.repaymentKnown === 'boolean' ? raw.repaymentKnown : true;

  let monthlyEmiMinor: number | null = null;
  let customerAttributableMonthlyMinor: number | null = null;
  if (repaymentKnown) {
    monthlyEmiMinor = validateMinorUnits(raw.monthlyEmiMinor, 'monthlyEmiMinor');
    customerAttributableMonthlyMinor = validateOptionalMinorUnits(
      raw.customerAttributableMonthlyMinor,
      'customerAttributableMonthlyMinor'
    );
  } else if (
    (raw.monthlyEmiMinor !== undefined && raw.monthlyEmiMinor !== null) ||
    (raw.customerAttributableMonthlyMinor !== undefined &&
      raw.customerAttributableMonthlyMinor !== null)
  ) {
    validationError(
      'monthlyEmiMinor and customerAttributableMonthlyMinor must be null or omitted when repaymentKnown is false'
    );
  }

  if (raw.isRestructured !== undefined && typeof raw.isRestructured !== 'boolean') {
    validationError('isRestructured must be a boolean');
  }
  if (raw.isSettled !== undefined && typeof raw.isSettled !== 'boolean') {
    validationError('isSettled must be a boolean');
  }
  if (raw.toBeForeclosed !== undefined && typeof raw.toBeForeclosed !== 'boolean') {
    validationError('toBeForeclosed must be a boolean');
  }

  const rawLifecycleStatus =
    raw.lifecycleStatus === undefined
      ? raw.isSettled === true
        ? 'settled'
        : 'active'
      : validateEnum(raw.lifecycleStatus, ALLOWED_OBLIGATION_LIFECYCLE_STATUSES, 'lifecycleStatus');
  const isSettled =
    raw.isSettled === undefined ? rawLifecycleStatus === 'settled' : (raw.isSettled as boolean);

  const out: ValidatedCreateFinancialObligationApiInput = {
    obligationCategory,
    obligationType,
    isSecured,
    lenderName: validateOptionalText(raw.lenderName, 'lenderName', 120),
    borrowerRelationship:
      raw.borrowerRelationship === undefined
        ? 'primary_borrower'
        : validateEnum(
            raw.borrowerRelationship,
            ALLOWED_BORROWER_RELATIONSHIPS,
            'borrowerRelationship'
          ),
    loanPurpose: validateOptionalText(raw.loanPurpose, 'loanPurpose', 160),
    informationSource:
      raw.informationSource === undefined
        ? 'not_recorded'
        : validateEnum(raw.informationSource, ALLOWED_INFORMATION_SOURCES, 'informationSource'),
    verificationStatus:
      raw.verificationStatus === undefined
        ? 'unverified'
        : validateEnum(raw.verificationStatus, ALLOWED_VERIFICATION_STATUSES, 'verificationStatus'),
    currency: validateCurrency(raw.currency),
    repaymentKnown,
    monthlyEmiMinor,
    customerAttributableMonthlyMinor,
    outstandingPrincipalMinor: validateOptionalMinorUnits(
      raw.outstandingPrincipalMinor,
      'outstandingPrincipalMinor'
    ),
    originalSanctionedAmountMinor: validateOptionalMinorUnits(
      raw.originalSanctionedAmountMinor,
      'originalSanctionedAmountMinor'
    ),
    originalDisbursedAmountMinor: validateOptionalMinorUnits(
      raw.originalDisbursedAmountMinor,
      'originalDisbursedAmountMinor'
    ),
    creditLimitMinor: validateOptionalMinorUnits(raw.creditLimitMinor, 'creditLimitMinor'),
    minimumMonthlyRepaymentMinor: validateOptionalMinorUnits(
      raw.minimumMonthlyRepaymentMinor,
      'minimumMonthlyRepaymentMinor'
    ),
    interestRateBps: validateOptionalBoundedInt(raw.interestRateBps, 'interestRateBps', 0, 100000),
    interestRateType:
      raw.interestRateType === undefined || raw.interestRateType === null
        ? null
        : validateEnum(
            raw.interestRateType,
            ALLOWED_OBLIGATION_INTEREST_RATE_TYPES,
            'interestRateType'
          ),
    originalTenureMonths: validateOptionalBoundedInt(
      raw.originalTenureMonths,
      'originalTenureMonths',
      1,
      600
    ),
    remainingTenureMonths: validateOptionalBoundedInt(
      raw.remainingTenureMonths,
      'remainingTenureMonths',
      0,
      600
    ),
    commencementDate: validateOptionalIsoDate(raw.commencementDate, 'commencementDate'),
    expectedMaturityDate: validateOptionalIsoDate(raw.expectedMaturityDate, 'expectedMaturityDate'),
    nextRepaymentDate: validateOptionalIsoDate(raw.nextRepaymentDate, 'nextRepaymentDate'),
    emisPaidCount: validateOptionalBoundedInt(raw.emisPaidCount, 'emisPaidCount', 0, 600),
    emisRemainingCount: validateOptionalBoundedInt(
      raw.emisRemainingCount,
      'emisRemainingCount',
      0,
      600
    ),
    overdueStatus:
      raw.overdueStatus === undefined
        ? 'unknown'
        : validateEnum(raw.overdueStatus, ALLOWED_OBLIGATION_OVERDUE_STATUSES, 'overdueStatus'),
    overdueAmountMinor: validateOptionalMinorUnits(raw.overdueAmountMinor, 'overdueAmountMinor'),
    bounceCount3m: validateOptionalBoundedInt(raw.bounceCount3m, 'bounceCount3m', 0, 366),
    bounceCount6m: validateOptionalBoundedInt(raw.bounceCount6m, 'bounceCount6m', 0, 366),
    bounceCount12m: validateOptionalBoundedInt(raw.bounceCount12m, 'bounceCount12m', 0, 366),
    missedCount3m: validateOptionalBoundedInt(raw.missedCount3m, 'missedCount3m', 0, 366),
    missedCount6m: validateOptionalBoundedInt(raw.missedCount6m, 'missedCount6m', 0, 366),
    missedCount12m: validateOptionalBoundedInt(raw.missedCount12m, 'missedCount12m', 0, 366),
    lastMissedRepaymentDate: validateOptionalIsoDate(
      raw.lastMissedRepaymentDate,
      'lastMissedRepaymentDate'
    ),
    isRestructured: typeof raw.isRestructured === 'boolean' ? raw.isRestructured : false,
    isSettled,
    lifecycleStatus: rawLifecycleStatus,
    closureDate: validateOptionalIsoDate(raw.closureDate, 'closureDate'),
    toBeForeclosed: typeof raw.toBeForeclosed === 'boolean' ? raw.toBeForeclosed : false,
    notes: validateOptionalText(raw.notes, 'notes', 500),
  };

  validateMergedObligationConsistency(out);
  return out;
}

export interface ValidatedUpdateFinancialObligationInput {
  version: number;
  obligationCategory?: FinancialObligationCategory;
  obligationType?: FinancialObligationType;
  isSecured?: boolean | null;
  lenderName?: string | null;
  borrowerRelationship?: ObligationBorrowerRelationship;
  loanPurpose?: string | null;
  informationSource?: FinancialInformationSource;
  verificationStatus?: FinancialVerificationStatus;
  currency?: string;
  repaymentKnown?: boolean;
  monthlyEmiMinor?: number | null;
  customerAttributableMonthlyMinor?: number | null;
  outstandingPrincipalMinor?: number | null;
  originalSanctionedAmountMinor?: number | null;
  originalDisbursedAmountMinor?: number | null;
  creditLimitMinor?: number | null;
  minimumMonthlyRepaymentMinor?: number | null;
  interestRateBps?: number | null;
  interestRateType?: ObligationInterestRateType | null;
  originalTenureMonths?: number | null;
  remainingTenureMonths?: number | null;
  commencementDate?: string | null;
  expectedMaturityDate?: string | null;
  nextRepaymentDate?: string | null;
  emisPaidCount?: number | null;
  emisRemainingCount?: number | null;
  overdueStatus?: ObligationOverdueStatus;
  overdueAmountMinor?: number | null;
  bounceCount3m?: number | null;
  bounceCount6m?: number | null;
  bounceCount12m?: number | null;
  missedCount3m?: number | null;
  missedCount6m?: number | null;
  missedCount12m?: number | null;
  lastMissedRepaymentDate?: string | null;
  isRestructured?: boolean;
  isSettled?: boolean;
  lifecycleStatus?: Exclude<ObligationLifecycleStatus, 'closed' | 'foreclosed'>;
  toBeForeclosed?: boolean;
  notes?: string | null;
}

const UPDATE_OBLIGATION_ALLOWED_KEYS = [
  'version',
  'obligationCategory',
  'obligationType',
  'isSecured',
  'lenderName',
  'borrowerRelationship',
  'loanPurpose',
  'informationSource',
  'verificationStatus',
  'currency',
  'repaymentKnown',
  'monthlyEmiMinor',
  'customerAttributableMonthlyMinor',
  'outstandingPrincipalMinor',
  'originalSanctionedAmountMinor',
  'originalDisbursedAmountMinor',
  'creditLimitMinor',
  'minimumMonthlyRepaymentMinor',
  'interestRateBps',
  'interestRateType',
  'originalTenureMonths',
  'remainingTenureMonths',
  'commencementDate',
  'expectedMaturityDate',
  'nextRepaymentDate',
  'emisPaidCount',
  'emisRemainingCount',
  'overdueStatus',
  'overdueAmountMinor',
  'bounceCount3m',
  'bounceCount6m',
  'bounceCount12m',
  'missedCount3m',
  'missedCount6m',
  'missedCount12m',
  'lastMissedRepaymentDate',
  'isRestructured',
  'isSettled',
  'lifecycleStatus',
  'toBeForeclosed',
  'notes',
] as const;

export function validateUpdateFinancialObligationInput(
  body: unknown
): ValidatedUpdateFinancialObligationInput {
  const raw = assertPlainObject(body, 'customer financial obligation update');
  assertAllowedKeys(raw, UPDATE_OBLIGATION_ALLOWED_KEYS, 'customer financial obligation update');

  const out: ValidatedUpdateFinancialObligationInput = {
    version: validatePositiveVersion(raw.version, 'version'),
  };

  if (Object.keys(raw).length < 2) {
    validationError('At least one editable field is required');
  }

  if (raw.obligationCategory !== undefined) {
    out.obligationCategory = validateEnum(
      raw.obligationCategory,
      ALLOWED_OBLIGATION_CATEGORIES,
      'obligationCategory'
    );
  }
  if (raw.obligationType !== undefined) {
    out.obligationType = validateEnum(raw.obligationType, ALLOWED_OBLIGATION_TYPES, 'obligationType');
  }
  if (raw.isSecured !== undefined) {
    if (raw.isSecured !== null && typeof raw.isSecured !== 'boolean') {
      validationError('isSecured must be a boolean or null');
    }
    out.isSecured = raw.isSecured as boolean | null;
  }
  if (raw.lenderName !== undefined) {
    out.lenderName = validateOptionalText(raw.lenderName, 'lenderName', 120);
  }
  if (raw.borrowerRelationship !== undefined) {
    out.borrowerRelationship = validateEnum(
      raw.borrowerRelationship,
      ALLOWED_BORROWER_RELATIONSHIPS,
      'borrowerRelationship'
    );
  }
  if (raw.loanPurpose !== undefined) {
    out.loanPurpose = validateOptionalText(raw.loanPurpose, 'loanPurpose', 160);
  }
  if (raw.informationSource !== undefined) {
    out.informationSource = validateEnum(
      raw.informationSource,
      ALLOWED_INFORMATION_SOURCES,
      'informationSource'
    );
  }
  if (raw.verificationStatus !== undefined) {
    out.verificationStatus = validateEnum(
      raw.verificationStatus,
      ALLOWED_VERIFICATION_STATUSES,
      'verificationStatus'
    );
  }
  if (raw.currency !== undefined) {
    out.currency = validateCurrency(raw.currency);
  }
  if (raw.repaymentKnown !== undefined) {
    if (typeof raw.repaymentKnown !== 'boolean') {
      validationError('repaymentKnown must be a boolean');
    }
    out.repaymentKnown = raw.repaymentKnown;
  }
  if (raw.monthlyEmiMinor !== undefined) {
    out.monthlyEmiMinor =
      raw.monthlyEmiMinor === null
        ? null
        : validateMinorUnits(raw.monthlyEmiMinor, 'monthlyEmiMinor');
  }
  if (raw.customerAttributableMonthlyMinor !== undefined) {
    out.customerAttributableMonthlyMinor =
      raw.customerAttributableMonthlyMinor === null
        ? null
        : validateMinorUnits(
            raw.customerAttributableMonthlyMinor,
            'customerAttributableMonthlyMinor'
          );
  }
  if (raw.outstandingPrincipalMinor !== undefined) {
    out.outstandingPrincipalMinor = validateOptionalMinorUnits(
      raw.outstandingPrincipalMinor,
      'outstandingPrincipalMinor'
    );
  }
  if (raw.originalSanctionedAmountMinor !== undefined) {
    out.originalSanctionedAmountMinor = validateOptionalMinorUnits(
      raw.originalSanctionedAmountMinor,
      'originalSanctionedAmountMinor'
    );
  }
  if (raw.originalDisbursedAmountMinor !== undefined) {
    out.originalDisbursedAmountMinor = validateOptionalMinorUnits(
      raw.originalDisbursedAmountMinor,
      'originalDisbursedAmountMinor'
    );
  }
  if (raw.creditLimitMinor !== undefined) {
    out.creditLimitMinor = validateOptionalMinorUnits(raw.creditLimitMinor, 'creditLimitMinor');
  }
  if (raw.minimumMonthlyRepaymentMinor !== undefined) {
    out.minimumMonthlyRepaymentMinor = validateOptionalMinorUnits(
      raw.minimumMonthlyRepaymentMinor,
      'minimumMonthlyRepaymentMinor'
    );
  }
  if (raw.interestRateBps !== undefined) {
    out.interestRateBps = validateOptionalBoundedInt(
      raw.interestRateBps,
      'interestRateBps',
      0,
      100000
    );
  }
  if (raw.interestRateType !== undefined) {
    out.interestRateType =
      raw.interestRateType === null
        ? null
        : validateEnum(
            raw.interestRateType,
            ALLOWED_OBLIGATION_INTEREST_RATE_TYPES,
            'interestRateType'
          );
  }
  if (raw.originalTenureMonths !== undefined) {
    out.originalTenureMonths = validateOptionalBoundedInt(
      raw.originalTenureMonths,
      'originalTenureMonths',
      1,
      600
    );
  }
  if (raw.remainingTenureMonths !== undefined) {
    out.remainingTenureMonths = validateOptionalBoundedInt(
      raw.remainingTenureMonths,
      'remainingTenureMonths',
      0,
      600
    );
  }
  if (raw.commencementDate !== undefined) {
    out.commencementDate = validateOptionalIsoDate(raw.commencementDate, 'commencementDate');
  }
  if (raw.expectedMaturityDate !== undefined) {
    out.expectedMaturityDate = validateOptionalIsoDate(
      raw.expectedMaturityDate,
      'expectedMaturityDate'
    );
  }
  if (raw.nextRepaymentDate !== undefined) {
    out.nextRepaymentDate = validateOptionalIsoDate(raw.nextRepaymentDate, 'nextRepaymentDate');
  }
  if (raw.emisPaidCount !== undefined) {
    out.emisPaidCount = validateOptionalBoundedInt(raw.emisPaidCount, 'emisPaidCount', 0, 600);
  }
  if (raw.emisRemainingCount !== undefined) {
    out.emisRemainingCount = validateOptionalBoundedInt(
      raw.emisRemainingCount,
      'emisRemainingCount',
      0,
      600
    );
  }
  if (raw.overdueStatus !== undefined) {
    out.overdueStatus = validateEnum(
      raw.overdueStatus,
      ALLOWED_OBLIGATION_OVERDUE_STATUSES,
      'overdueStatus'
    );
  }
  if (raw.overdueAmountMinor !== undefined) {
    out.overdueAmountMinor = validateOptionalMinorUnits(
      raw.overdueAmountMinor,
      'overdueAmountMinor'
    );
  }
  if (raw.bounceCount3m !== undefined) {
    out.bounceCount3m = validateOptionalBoundedInt(raw.bounceCount3m, 'bounceCount3m', 0, 366);
  }
  if (raw.bounceCount6m !== undefined) {
    out.bounceCount6m = validateOptionalBoundedInt(raw.bounceCount6m, 'bounceCount6m', 0, 366);
  }
  if (raw.bounceCount12m !== undefined) {
    out.bounceCount12m = validateOptionalBoundedInt(raw.bounceCount12m, 'bounceCount12m', 0, 366);
  }
  if (raw.missedCount3m !== undefined) {
    out.missedCount3m = validateOptionalBoundedInt(raw.missedCount3m, 'missedCount3m', 0, 366);
  }
  if (raw.missedCount6m !== undefined) {
    out.missedCount6m = validateOptionalBoundedInt(raw.missedCount6m, 'missedCount6m', 0, 366);
  }
  if (raw.missedCount12m !== undefined) {
    out.missedCount12m = validateOptionalBoundedInt(raw.missedCount12m, 'missedCount12m', 0, 366);
  }
  if (raw.lastMissedRepaymentDate !== undefined) {
    out.lastMissedRepaymentDate = validateOptionalIsoDate(
      raw.lastMissedRepaymentDate,
      'lastMissedRepaymentDate'
    );
  }
  if (raw.isRestructured !== undefined) {
    if (typeof raw.isRestructured !== 'boolean') {
      validationError('isRestructured must be a boolean');
    }
    out.isRestructured = raw.isRestructured;
  }
  if (raw.isSettled !== undefined) {
    if (typeof raw.isSettled !== 'boolean') {
      validationError('isSettled must be a boolean');
    }
    out.isSettled = raw.isSettled;
  }
  if (raw.lifecycleStatus !== undefined) {
    const parsedLifecycle = validateEnum(
      raw.lifecycleStatus,
      ALLOWED_OBLIGATION_LIFECYCLE_STATUSES,
      'lifecycleStatus'
    );
    if (parsedLifecycle === 'closed' || parsedLifecycle === 'foreclosed') {
      validationError(
        'Cannot mark an obligation closed or foreclosed via update; use the controlled close endpoint'
      );
    }
    out.lifecycleStatus = parsedLifecycle;
  }
  if (raw.toBeForeclosed !== undefined) {
    if (typeof raw.toBeForeclosed !== 'boolean') {
      validationError('toBeForeclosed must be a boolean');
    }
    out.toBeForeclosed = raw.toBeForeclosed;
  }
  if (raw.notes !== undefined) {
    out.notes = validateOptionalText(raw.notes, 'notes', 500);
  }

  return out;
}

export interface ValidatedObligationLifecycleActionInput {
  version: number;
}

export function validateObligationLifecycleActionInput(
  body: unknown
): ValidatedObligationLifecycleActionInput {
  const raw = assertPlainObject(body, 'obligation lifecycle action');
  assertAllowedKeys(raw, ['version'], 'obligation lifecycle action');
  return {
    version: validatePositiveVersion(raw.version, 'version'),
  };
}

export interface ValidatedCloseObligationInput {
  version: number;
  closureStatus: 'closed' | 'foreclosed';
  closureDate: string | null;
  notes?: string | null;
}

export function validateCloseObligationInput(body: unknown): ValidatedCloseObligationInput {
  const raw = assertPlainObject(body, 'obligation closure');
  assertAllowedKeys(raw, ['version', 'closureStatus', 'closureDate', 'notes'], 'obligation closure');
  const closureStatus =
    raw.closureStatus === undefined
      ? 'closed'
      : validateEnum(raw.closureStatus, ['closed', 'foreclosed'] as const, 'closureStatus');
  const out: ValidatedCloseObligationInput = {
    version: validatePositiveVersion(raw.version, 'version'),
    closureStatus,
    closureDate: validateOptionalIsoDate(raw.closureDate, 'closureDate'),
  };
  if (raw.notes !== undefined) {
    out.notes = validateOptionalText(raw.notes, 'notes', 500);
  }
  return out;
}

export interface ValidatedListObligationsQuery {
  includeInactive: boolean;
  lifecycleStatus?: ObligationLifecycleStatus;
  obligationCategory?: FinancialObligationCategory;
  borrowerRelationship?: ObligationBorrowerRelationship;
}

export function validateListObligationsQuery(
  query: Record<string, unknown>
): ValidatedListObligationsQuery {
  assertAllowedKeys(
    query,
    ['includeInactive', 'lifecycleStatus', 'obligationCategory', 'borrowerRelationship'],
    'query'
  );
  let includeInactive = true;
  if (query.includeInactive !== undefined) {
    if (query.includeInactive === 'true') includeInactive = true;
    else if (query.includeInactive === 'false') includeInactive = false;
    else validationError('includeInactive must be "true" or "false"');
  }
  const out: ValidatedListObligationsQuery = { includeInactive };
  if (query.lifecycleStatus !== undefined) {
    out.lifecycleStatus = validateEnum(
      query.lifecycleStatus,
      ALLOWED_OBLIGATION_LIFECYCLE_STATUSES,
      'lifecycleStatus'
    );
  }
  if (query.obligationCategory !== undefined) {
    out.obligationCategory = validateEnum(
      query.obligationCategory,
      ALLOWED_OBLIGATION_CATEGORIES,
      'obligationCategory'
    );
  }
  if (query.borrowerRelationship !== undefined) {
    out.borrowerRelationship = validateEnum(
      query.borrowerRelationship,
      ALLOWED_BORROWER_RELATIONSHIPS,
      'borrowerRelationship'
    );
  }
  return out;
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
