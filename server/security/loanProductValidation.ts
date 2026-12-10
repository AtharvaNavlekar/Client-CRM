import { AppError } from '../middleware/errorHandler';
import { assertAllowedKeys as assertAllowedKeySet } from './requestValidation';
import type {
  InterestRateType,
  LoanCustomerCategory,
  LoanDocumentCategory,
  LoanEligibilityOperator,
  LoanEligibilityRuleType,
  LoanProductCategory,
  LoanProductStatus,
  LoanWorkflowOwnerRole,
  LoanWorkflowStageType,
} from '../../src/types';

function assertAllowedKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  assertAllowedKeySet(value, new Set(keys), label);
}

// Maximum supported loan amount in minor units: ₹100 Billion (10,000 Cr) in paise = 10^13
// Well within IEEE-754 exact safe integer limit (9.007 * 10^15).
export const MAX_LOAN_AMOUNT_MINOR = 10_000_000_000_000;
export const MIN_TENURE_MONTHS = 1;
export const MAX_TENURE_MONTHS = 600;
export const MAX_ELIGIBILITY_RULES = 50;
export const MAX_DOCUMENT_REQUIREMENTS = 50;
export const MAX_WORKFLOW_STAGES = 30;
export const MAX_RULE_IN_VALUES = 30;

export const ALLOWED_PRODUCT_CATEGORIES: readonly LoanProductCategory[] = [
  'personal_loan',
  'business_loan',
  'car_personal_loan',
  'car_loan',
  'used_car_loan',
  'car_loan_top_up',
  'loan_against_car',
  'custom_loan_product',
] as const;

export const ALLOWED_PRODUCT_STATUSES: readonly LoanProductStatus[] = ['active', 'inactive'] as const;

export const ALLOWED_INTEREST_RATE_TYPES: readonly InterestRateType[] = [
  'unconfigured',
  'fixed',
  'reducing_balance',
  'floating',
  'flat',
  'hybrid',
] as const;

export const ALLOWED_CUSTOMER_CATEGORIES: readonly LoanCustomerCategory[] = [
  'salaried',
  'self_employed_professional',
  'self_employed_business',
  'corporate',
  'partnership',
  'nri',
  'other',
] as const;

export const ALLOWED_CURRENCIES = new Set<string>(['INR', 'USD', 'AED', 'GBP', 'EUR', 'SGD']);

export const ALLOWED_ELIGIBILITY_RULE_TYPES: readonly LoanEligibilityRuleType[] = [
  'customer_category',
  'income',
  'age',
  'employment',
  'vehicle_age',
  'credit_bureau',
  'ltv',
  'custom',
] as const;

export const ALLOWED_ELIGIBILITY_OPERATORS: readonly LoanEligibilityOperator[] = [
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'in',
  'between',
  'boolean',
  'manual_review',
] as const;

export const ALLOWED_DOCUMENT_CATEGORIES: readonly LoanDocumentCategory[] = [
  'identity',
  'address',
  'income',
  'banking',
  'vehicle',
  'business',
  'collateral',
  'other',
] as const;

export const ALLOWED_WORKFLOW_STAGE_TYPES: readonly LoanWorkflowStageType[] = [
  'intake',
  'profiling',
  'document_collection',
  'eligibility_check',
  'login',
  'sanction',
  'disbursement',
  'handover',
  'custom',
] as const;

export const ALLOWED_WORKFLOW_OWNER_ROLES: readonly LoanWorkflowOwnerRole[] = [
  'telecaller',
  'tl',
  'tl_head',
  'owner',
  'cto',
  'it',
] as const;

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function validationError(message: string): never {
  throw new AppError('VALIDATION_ERROR', 400, message);
}

function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    validationError(`${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function validateText(value: unknown, field: string, minLen: number, maxLen: number): string {
  if (typeof value !== 'string') {
    validationError(`${field} must be a string`);
  }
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
  if (typeof value !== 'string') {
    validationError(`${field} must be a string`);
  }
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

export function validateProductIdParam(value: unknown): string {
  if (typeof value !== 'string') validationError('Invalid product ID');
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    validationError('Invalid product ID format');
  }
  return trimmed;
}

function validateProductCode(value: unknown): string {
  const raw = validateText(value, 'code', 2, 40).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(raw)) {
    validationError('code must be 2-40 characters using uppercase letters, digits, underscores, or hyphens');
  }
  if (RESERVED_KEYS.has(raw.toLowerCase())) {
    validationError('code uses a reserved identifier');
  }
  return raw;
}

function validateMoneyMinorUnits(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new AppError('VALIDATION_ERROR', 400, `${field} must be an exact safe integer in minor currency units (no floats or strings)`);
  }
  if (value < 0 || value > MAX_LOAN_AMOUNT_MINOR) {
    throw new AppError('VALIDATION_ERROR', 400, `${field} must be between 0 and ${MAX_LOAN_AMOUNT_MINOR} minor units`);
  }
  return value;
}

function validateTenureMonths(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new AppError('VALIDATION_ERROR', 400, `${field} must be an integer number of months`);
  }
  if (value < MIN_TENURE_MONTHS || value > MAX_TENURE_MONTHS) {
    throw new AppError('VALIDATION_ERROR', 400, `${field} must be between ${MIN_TENURE_MONTHS} and ${MAX_TENURE_MONTHS} months`);
  }
  return value;
}

function validatePositiveVersion(value: unknown, field: string = 'version'): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 1_000_000_000
  ) {
    throw new AppError('VALIDATION_ERROR', 400, `${field} must be a positive integer`);
  }
  return value;
}

function validateCurrency(value: unknown): string {
  if (value === undefined) return 'INR';
  if (typeof value !== 'string') validationError('currency must be an ISO currency code string');
  const code = value.trim().toUpperCase();
  if (!ALLOWED_CURRENCIES.has(code)) {
    validationError(`Unsupported currency "${code}". Allowed: ${Array.from(ALLOWED_CURRENCIES).join(', ')}`);
  }
  return code;
}

function validateCategory(value: unknown): LoanProductCategory {
  if (typeof value !== 'string' || !ALLOWED_PRODUCT_CATEGORIES.includes(value as LoanProductCategory)) {
    validationError(`Invalid product category. Allowed: ${ALLOWED_PRODUCT_CATEGORIES.join(', ')}`);
  }
  return value as LoanProductCategory;
}

function validateStatus(value: unknown): LoanProductStatus {
  if (typeof value !== 'string' || !ALLOWED_PRODUCT_STATUSES.includes(value as LoanProductStatus)) {
    validationError('status must be either "active" or "inactive"');
  }
  return value as LoanProductStatus;
}

function validateInterestRateType(value: unknown): InterestRateType {
  if (value === undefined) return 'unconfigured';
  if (typeof value !== 'string' || !ALLOWED_INTEREST_RATE_TYPES.includes(value as InterestRateType)) {
    validationError(`Invalid interestRateType. Allowed: ${ALLOWED_INTEREST_RATE_TYPES.join(', ')}`);
  }
  return value as InterestRateType;
}

function validateCustomerCategories(value: unknown, field: string = 'applicableCustomerCategories'): LoanCustomerCategory[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 400, `${field} must be an array of valid customer categories`);
  }
  const count = value.length;
  if (!Number.isSafeInteger(count) || count < 0 || count > ALLOWED_CUSTOMER_CATEGORIES.length) {
    throw new AppError('VALIDATION_ERROR', 400, `${field} must be an array of at most ${ALLOWED_CUSTOMER_CATEGORIES.length} valid customer categories`);
  }
  const unique: LoanCustomerCategory[] = [];
  for (const [idx, item] of value.entries()) {
    if (idx >= ALLOWED_CUSTOMER_CATEGORIES.length) {
      throw new AppError('VALIDATION_ERROR', 400, `${field} exceeds maximum supported customer categories`);
    }
    if (typeof item !== 'string' || !ALLOWED_CUSTOMER_CATEGORIES.includes(item as LoanCustomerCategory)) {
      throw new AppError('VALIDATION_ERROR', 400, `Invalid customer category "${String(item)}" in ${field}`);
    }
    if (!unique.includes(item as LoanCustomerCategory)) {
      unique.push(item as LoanCustomerCategory);
    }
  }
  return unique;
}

function validateRuleValue(value: unknown, operator: LoanEligibilityOperator, label: string): unknown {
  if (value === undefined || value === null) {
    return null;
  }
  if (operator === 'boolean') {
    if (typeof value !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 400, `Eligibility rule "${label}" with operator "boolean" requires a boolean ruleValue or null`);
    }
    return value;
  }
  if (operator === 'in') {
    if (!Array.isArray(value)) {
      throw new AppError('VALIDATION_ERROR', 400, `Eligibility rule "${label}" with operator "in" requires a non-empty array of up to ${MAX_RULE_IN_VALUES} primitives`);
    }
    const count = value.length;
    if (!Number.isSafeInteger(count) || count < 1 || count > MAX_RULE_IN_VALUES) {
      throw new AppError('VALIDATION_ERROR', 400, `Eligibility rule "${label}" with operator "in" requires a non-empty array of up to ${MAX_RULE_IN_VALUES} primitives`);
    }
    for (const [idx, entry] of value.entries()) {
      if (idx >= MAX_RULE_IN_VALUES) {
        throw new AppError('VALIDATION_ERROR', 400, `Eligibility rule "${label}" with operator "in" exceeds maximum ${MAX_RULE_IN_VALUES} entries`);
      }
      if (typeof entry !== 'string' && (typeof entry !== 'number' || !Number.isFinite(entry))) {
        throw new AppError('VALIDATION_ERROR', 400, `Eligibility rule "${label}" array values must be finite numbers or strings`);
      }
      if (typeof entry === 'string' && entry.length > 100) {
        throw new AppError('VALIDATION_ERROR', 400, `Eligibility rule "${label}" string entries must be <= 100 chars`);
      }
    }
    return value;
  }
  if (operator === 'between') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      validationError(`Eligibility rule "${label}" with operator "between" requires { min, max }`);
    }
    assertAllowedKeys(value as Record<string, unknown>, ['min', 'max'], `eligibility rule "${label}" ruleValue`);
    const { min, max } = value as { min: unknown; max: unknown };
    if (
      typeof min !== 'number' || !Number.isFinite(min) ||
      typeof max !== 'number' || !Number.isFinite(max) ||
      min > max || Math.abs(min) > MAX_LOAN_AMOUNT_MINOR || Math.abs(max) > MAX_LOAN_AMOUNT_MINOR
    ) {
      validationError(`Eligibility rule "${label}" between range requires finite numbers with min <= max`);
    }
    return { min, max };
  }
  if (operator === 'gt' || operator === 'gte' || operator === 'lt' || operator === 'lte') {
    if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX_LOAN_AMOUNT_MINOR) {
      validationError(`Eligibility rule "${label}" with operator "${operator}" requires a finite numeric ruleValue or null`);
    }
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > 200 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
      validationError(`Eligibility rule "${label}" string ruleValue is invalid or exceeds 200 chars`);
    }
    return value.trim();
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Math.abs(value) > MAX_LOAN_AMOUNT_MINOR) {
      validationError(`Eligibility rule "${label}" numeric ruleValue is out of bounds`);
    }
    return value;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  validationError(`Eligibility rule "${label}" has an unsupported ruleValue type`);
}

export interface ValidatedEligibilityRuleInput {
  ruleKey: string;
  label: string;
  ruleType: LoanEligibilityRuleType;
  operator: LoanEligibilityOperator;
  ruleValue: unknown;
  unit: string | null;
  isMandatory: boolean;
  enabled: boolean;
  sortOrder: number;
  notes: string | null;
}

export function validateEligibilityRulesList(input: unknown): ValidatedEligibilityRuleInput[] {
  if (!Array.isArray(input)) {
    throw new AppError('VALIDATION_ERROR', 400, 'eligibilityRules must be an array');
  }
  const ruleCount = input.length;
  if (!Number.isSafeInteger(ruleCount) || ruleCount < 0 || ruleCount > MAX_ELIGIBILITY_RULES) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `At most ${MAX_ELIGIBILITY_RULES} eligibility rules are supported per revision`
    );
  }
  const seenKeys = new Set<string>();
  const results: ValidatedEligibilityRuleInput[] = [];

  for (const [i, entry] of input.entries()) {
    if (i >= MAX_ELIGIBILITY_RULES) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        `At most ${MAX_ELIGIBILITY_RULES} eligibility rules are supported per revision`
      );
    }
    const raw = assertPlainObject(entry, `eligibilityRules[${i}]`);
    assertAllowedKeys(
      raw,
      ['ruleKey', 'label', 'ruleType', 'operator', 'ruleValue', 'unit', 'isMandatory', 'enabled', 'sortOrder', 'notes'],
      `eligibilityRules[${i}]`
    );

    const ruleKey = validateText(raw.ruleKey, `eligibilityRules[${i}].ruleKey`, 2, 60).toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,59}$/.test(ruleKey) || RESERVED_KEYS.has(ruleKey)) {
      throw new AppError('VALIDATION_ERROR', 400, `eligibilityRules[${i}].ruleKey must use lowercase letters, digits, underscores, or hyphens`);
    }
    if (seenKeys.has(ruleKey)) {
      throw new AppError('VALIDATION_ERROR', 400, `Duplicate eligibility ruleKey "${ruleKey}"`);
    }
    seenKeys.add(ruleKey);

    const label = validateText(raw.label, `eligibilityRules[${i}].label`, 1, 120);
    if (typeof raw.ruleType !== 'string' || !ALLOWED_ELIGIBILITY_RULE_TYPES.includes(raw.ruleType as LoanEligibilityRuleType)) {
      throw new AppError('VALIDATION_ERROR', 400, `eligibilityRules[${i}].ruleType is invalid`);
    }
    if (typeof raw.operator !== 'string' || !ALLOWED_ELIGIBILITY_OPERATORS.includes(raw.operator as LoanEligibilityOperator)) {
      throw new AppError('VALIDATION_ERROR', 400, `eligibilityRules[${i}].operator is invalid`);
    }

    const operator = raw.operator as LoanEligibilityOperator;
    const ruleValue = validateRuleValue(raw.ruleValue, operator, label);
    const unit = validateOptionalText(raw.unit, `eligibilityRules[${i}].unit`, 40);
    const notes = validateOptionalText(raw.notes, `eligibilityRules[${i}].notes`, 500);

    if (raw.isMandatory !== undefined && typeof raw.isMandatory !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 400, `eligibilityRules[${i}].isMandatory must be a boolean`);
    }
    if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 400, `eligibilityRules[${i}].enabled must be a boolean`);
    }
    if (
      raw.sortOrder !== undefined &&
      (typeof raw.sortOrder !== 'number' ||
        !Number.isFinite(raw.sortOrder) ||
        !Number.isSafeInteger(raw.sortOrder) ||
        raw.sortOrder < 0 ||
        raw.sortOrder > 1000)
    ) {
      throw new AppError('VALIDATION_ERROR', 400, `eligibilityRules[${i}].sortOrder must be an integer between 0 and 1000`);
    }

    results.push({
      ruleKey,
      label,
      ruleType: raw.ruleType as LoanEligibilityRuleType,
      operator,
      ruleValue,
      unit,
      isMandatory: typeof raw.isMandatory === 'boolean' ? raw.isMandatory : true,
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : false,
      sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : i,
      notes,
    });
  }

  return results
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((rule, idx) => ({ ...rule, sortOrder: idx }));
}

export interface ValidatedDocumentRequirementInput {
  documentCode: string;
  documentName: string;
  category: LoanDocumentCategory;
  mandatory: boolean;
  applicableCustomerCategories: LoanCustomerCategory[];
  stageKey: string | null;
  description: string | null;
  enabled: boolean;
  sortOrder: number;
}

export function validateDocumentRequirementsList(input: unknown): ValidatedDocumentRequirementInput[] {
  if (!Array.isArray(input)) {
    throw new AppError('VALIDATION_ERROR', 400, 'documentRequirements must be an array');
  }
  const documentCount = input.length;
  if (!Number.isSafeInteger(documentCount) || documentCount < 0 || documentCount > MAX_DOCUMENT_REQUIREMENTS) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `At most ${MAX_DOCUMENT_REQUIREMENTS} document requirements are supported per revision`
    );
  }
  const seenCodes = new Set<string>();
  const results: ValidatedDocumentRequirementInput[] = [];

  for (const [i, entry] of input.entries()) {
    if (i >= MAX_DOCUMENT_REQUIREMENTS) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        `At most ${MAX_DOCUMENT_REQUIREMENTS} document requirements are supported per revision`
      );
    }
    const raw = assertPlainObject(entry, `documentRequirements[${i}]`);
    assertAllowedKeys(
      raw,
      ['documentCode', 'documentName', 'category', 'mandatory', 'applicableCustomerCategories', 'stageKey', 'description', 'enabled', 'sortOrder'],
      `documentRequirements[${i}]`
    );

    const documentCode = validateText(raw.documentCode, `documentRequirements[${i}].documentCode`, 2, 40).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(documentCode) || RESERVED_KEYS.has(documentCode.toLowerCase())) {
      throw new AppError('VALIDATION_ERROR', 400, `documentRequirements[${i}].documentCode must use uppercase letters, digits, underscores, or hyphens`);
    }
    if (seenCodes.has(documentCode)) {
      throw new AppError('VALIDATION_ERROR', 400, `Duplicate documentCode "${documentCode}"`);
    }
    seenCodes.add(documentCode);

    const documentName = validateText(raw.documentName, `documentRequirements[${i}].documentName`, 1, 120);
    if (typeof raw.category !== 'string' || !ALLOWED_DOCUMENT_CATEGORIES.includes(raw.category as LoanDocumentCategory)) {
      throw new AppError('VALIDATION_ERROR', 400, `documentRequirements[${i}].category is invalid`);
    }
    if (raw.mandatory !== undefined && typeof raw.mandatory !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 400, `documentRequirements[${i}].mandatory must be a boolean`);
    }
    if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 400, `documentRequirements[${i}].enabled must be a boolean`);
    }
    if (
      raw.sortOrder !== undefined &&
      (typeof raw.sortOrder !== 'number' ||
        !Number.isFinite(raw.sortOrder) ||
        !Number.isSafeInteger(raw.sortOrder) ||
        raw.sortOrder < 0 ||
        raw.sortOrder > 1000)
    ) {
      throw new AppError('VALIDATION_ERROR', 400, `documentRequirements[${i}].sortOrder must be an integer between 0 and 1000`);
    }

    const stageKey = validateOptionalText(raw.stageKey, `documentRequirements[${i}].stageKey`, 60);
    if (stageKey !== null && !/^[a-z0-9][a-z0-9_-]{1,59}$/.test(stageKey)) {
      throw new AppError('VALIDATION_ERROR', 400, `documentRequirements[${i}].stageKey must use lowercase letters, digits, underscores, or hyphens`);
    }

    results.push({
      documentCode,
      documentName,
      category: raw.category as LoanDocumentCategory,
      mandatory: typeof raw.mandatory === 'boolean' ? raw.mandatory : true,
      applicableCustomerCategories: validateCustomerCategories(raw.applicableCustomerCategories, `documentRequirements[${i}].applicableCustomerCategories`),
      stageKey,
      description: validateOptionalText(raw.description, `documentRequirements[${i}].description`, 500),
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
      sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : i,
    });
  }

  return results
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((doc, idx) => ({ ...doc, sortOrder: idx }));
}

export interface ValidatedWorkflowStageInput {
  stageKey: string;
  stageName: string;
  stageOrder: number;
  stageType: LoanWorkflowStageType;
  ownerRole: LoanWorkflowOwnerRole;
  slaHours: number | null;
  requiresApproval: boolean;
  enabled: boolean;
  description: string | null;
}

export function validateWorkflowStagesList(input: unknown): ValidatedWorkflowStageInput[] {
  if (!Array.isArray(input)) {
    throw new AppError('VALIDATION_ERROR', 400, 'workflowStages must be an array');
  }
  const stageCount = input.length;
  if (!Number.isSafeInteger(stageCount) || stageCount < 0 || stageCount > MAX_WORKFLOW_STAGES) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `At most ${MAX_WORKFLOW_STAGES} workflow stages are supported per revision`
    );
  }
  const seenKeys = new Set<string>();
  const results: ValidatedWorkflowStageInput[] = [];

  for (const [i, entry] of input.entries()) {
    if (i >= MAX_WORKFLOW_STAGES) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        `At most ${MAX_WORKFLOW_STAGES} workflow stages are supported per revision`
      );
    }
    const raw = assertPlainObject(entry, `workflowStages[${i}]`);
    assertAllowedKeys(
      raw,
      ['stageKey', 'stageName', 'stageOrder', 'stageType', 'ownerRole', 'slaHours', 'requiresApproval', 'enabled', 'description'],
      `workflowStages[${i}]`
    );

    const stageKey = validateText(raw.stageKey, `workflowStages[${i}].stageKey`, 2, 60).toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,59}$/.test(stageKey) || RESERVED_KEYS.has(stageKey)) {
      throw new AppError('VALIDATION_ERROR', 400, `workflowStages[${i}].stageKey must use lowercase letters, digits, underscores, or hyphens`);
    }
    if (seenKeys.has(stageKey)) {
      throw new AppError('VALIDATION_ERROR', 400, `Duplicate workflow stageKey "${stageKey}"`);
    }
    seenKeys.add(stageKey);

    const stageName = validateText(raw.stageName, `workflowStages[${i}].stageName`, 1, 100);
    if (typeof raw.stageType !== 'string' || !ALLOWED_WORKFLOW_STAGE_TYPES.includes(raw.stageType as LoanWorkflowStageType)) {
      throw new AppError('VALIDATION_ERROR', 400, `workflowStages[${i}].stageType is invalid`);
    }
    if (typeof raw.ownerRole !== 'string' || !ALLOWED_WORKFLOW_OWNER_ROLES.includes(raw.ownerRole as LoanWorkflowOwnerRole)) {
      throw new AppError('VALIDATION_ERROR', 400, `workflowStages[${i}].ownerRole is invalid`);
    }

    let slaHours: number | null = null;
    if (raw.slaHours !== undefined && raw.slaHours !== null) {
      if (
        typeof raw.slaHours !== 'number' ||
        !Number.isFinite(raw.slaHours) ||
        !Number.isSafeInteger(raw.slaHours) ||
        raw.slaHours < 1 ||
        raw.slaHours > 8760
      ) {
        throw new AppError('VALIDATION_ERROR', 400, `workflowStages[${i}].slaHours must be an integer between 1 and 8760 or null`);
      }
      slaHours = raw.slaHours;
    }

    if (raw.requiresApproval !== undefined && typeof raw.requiresApproval !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 400, `workflowStages[${i}].requiresApproval must be a boolean`);
    }
    if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 400, `workflowStages[${i}].enabled must be a boolean`);
    }
    if (
      raw.stageOrder !== undefined &&
      (typeof raw.stageOrder !== 'number' ||
        !Number.isFinite(raw.stageOrder) ||
        !Number.isSafeInteger(raw.stageOrder) ||
        raw.stageOrder < 0 ||
        raw.stageOrder > 1000)
    ) {
      throw new AppError('VALIDATION_ERROR', 400, `workflowStages[${i}].stageOrder must be an integer between 0 and 1000`);
    }

    results.push({
      stageKey,
      stageName,
      stageOrder: typeof raw.stageOrder === 'number' ? raw.stageOrder : i,
      stageType: raw.stageType as LoanWorkflowStageType,
      ownerRole: raw.ownerRole as LoanWorkflowOwnerRole,
      slaHours,
      requiresApproval: typeof raw.requiresApproval === 'boolean' ? raw.requiresApproval : false,
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
      description: validateOptionalText(raw.description, `workflowStages[${i}].description`, 500),
    });
  }

  return results
    .sort((a, b) => a.stageOrder - b.stageOrder)
    .map((stage, idx) => ({ ...stage, stageOrder: idx }));
}

export interface ValidatedListLoanProductsQuery {
  search?: string;
  category?: LoanProductCategory;
  status?: LoanProductStatus;
}

export function validateListLoanProductsQuery(query: Record<string, unknown>): ValidatedListLoanProductsQuery {
  assertAllowedKeys(query, ['search', 'category', 'status'], 'loan products query');
  const out: ValidatedListLoanProductsQuery = {};
  if (query.search !== undefined) {
    const s = validateOptionalText(query.search, 'search', 100);
    if (s) out.search = s;
  }
  if (query.category !== undefined && query.category !== '') {
    out.category = validateCategory(query.category);
  }
  if (query.status !== undefined && query.status !== '') {
    out.status = validateStatus(query.status);
  }
  return out;
}

export interface ValidatedCreateLoanProductPayload {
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
  changeSummary: string;
  eligibilityRules: ValidatedEligibilityRuleInput[];
  documentRequirements: ValidatedDocumentRequirementInput[];
  workflowStages: ValidatedWorkflowStageInput[];
}

export function validateCreateLoanProductPayload(body: unknown): ValidatedCreateLoanProductPayload {
  const raw = assertPlainObject(body, 'loan product payload');
  assertAllowedKeys(
    raw,
    [
      'code',
      'name',
      'category',
      'description',
      'status',
      'currency',
      'minAmountMinor',
      'maxAmountMinor',
      'minTenureMonths',
      'maxTenureMonths',
      'interestRateType',
      'applicableCustomerCategories',
      'changeSummary',
      'eligibilityRules',
      'documentRequirements',
      'workflowStages',
    ],
    'loan product create payload'
  );

  const code = validateProductCode(raw.code);
  const name = validateText(raw.name, 'name', 2, 120);
  const category = validateCategory(raw.category);
  const description = validateOptionalText(raw.description, 'description', 1000) ?? '';
  const status = raw.status === undefined ? 'inactive' : validateStatus(raw.status);
  const currency = validateCurrency(raw.currency);
  const minAmountMinor = validateMoneyMinorUnits(raw.minAmountMinor, 'minAmountMinor');
  const maxAmountMinor = validateMoneyMinorUnits(raw.maxAmountMinor, 'maxAmountMinor');
  if (minAmountMinor > maxAmountMinor) {
    validationError('minAmountMinor cannot exceed maxAmountMinor');
  }
  const minTenureMonths = validateTenureMonths(raw.minTenureMonths, 'minTenureMonths');
  const maxTenureMonths = validateTenureMonths(raw.maxTenureMonths, 'maxTenureMonths');
  if (minTenureMonths > maxTenureMonths) {
    validationError('minTenureMonths cannot exceed maxTenureMonths');
  }
  const interestRateType = validateInterestRateType(raw.interestRateType);
  const applicableCustomerCategories = validateCustomerCategories(raw.applicableCustomerCategories);
  const changeSummary = validateOptionalText(raw.changeSummary, 'changeSummary', 300) ?? 'Initial product policy revision';
  const eligibilityRules = raw.eligibilityRules === undefined ? [] : validateEligibilityRulesList(raw.eligibilityRules);
  const documentRequirements = raw.documentRequirements === undefined ? [] : validateDocumentRequirementsList(raw.documentRequirements);
  const workflowStages = raw.workflowStages === undefined ? [] : validateWorkflowStagesList(raw.workflowStages);

  return {
    code,
    name,
    category,
    description,
    status,
    currency,
    minAmountMinor,
    maxAmountMinor,
    minTenureMonths,
    maxTenureMonths,
    interestRateType,
    applicableCustomerCategories,
    changeSummary,
    eligibilityRules,
    documentRequirements,
    workflowStages,
  };
}

export interface ValidatedUpdateLoanProductPayload {
  version: number;
  code?: string;
  name?: string;
  category?: LoanProductCategory;
  description?: string;
  currency?: string;
  minAmountMinor?: number;
  maxAmountMinor?: number;
  minTenureMonths?: number;
  maxTenureMonths?: number;
  interestRateType?: InterestRateType;
  applicableCustomerCategories?: LoanCustomerCategory[];
  changeSummary?: string;
}

export function validateUpdateLoanProductPayload(body: unknown): ValidatedUpdateLoanProductPayload {
  const raw = assertPlainObject(body, 'loan product update payload');
  assertAllowedKeys(
    raw,
    [
      'version',
      'code',
      'name',
      'category',
      'description',
      'currency',
      'minAmountMinor',
      'maxAmountMinor',
      'minTenureMonths',
      'maxTenureMonths',
      'interestRateType',
      'applicableCustomerCategories',
      'changeSummary',
    ],
    'loan product update payload'
  );

  const out: ValidatedUpdateLoanProductPayload = {
    version: validatePositiveVersion(raw.version, 'version'),
  };

  if (raw.code !== undefined) out.code = validateProductCode(raw.code);
  if (raw.name !== undefined) out.name = validateText(raw.name, 'name', 2, 120);
  if (raw.category !== undefined) out.category = validateCategory(raw.category);
  if (raw.description !== undefined) out.description = validateOptionalText(raw.description, 'description', 1000) ?? '';
  if (raw.currency !== undefined) out.currency = validateCurrency(raw.currency);
  if (raw.minAmountMinor !== undefined) out.minAmountMinor = validateMoneyMinorUnits(raw.minAmountMinor, 'minAmountMinor');
  if (raw.maxAmountMinor !== undefined) out.maxAmountMinor = validateMoneyMinorUnits(raw.maxAmountMinor, 'maxAmountMinor');
  if (raw.minTenureMonths !== undefined) out.minTenureMonths = validateTenureMonths(raw.minTenureMonths, 'minTenureMonths');
  if (raw.maxTenureMonths !== undefined) out.maxTenureMonths = validateTenureMonths(raw.maxTenureMonths, 'maxTenureMonths');
  if (raw.interestRateType !== undefined) out.interestRateType = validateInterestRateType(raw.interestRateType);
  if (raw.applicableCustomerCategories !== undefined) {
    out.applicableCustomerCategories = validateCustomerCategories(raw.applicableCustomerCategories);
  }
  if (raw.changeSummary !== undefined) {
    out.changeSummary = validateOptionalText(raw.changeSummary, 'changeSummary', 300) ?? '';
  }

  if (out.minAmountMinor !== undefined && out.maxAmountMinor !== undefined && out.minAmountMinor > out.maxAmountMinor) {
    validationError('minAmountMinor cannot exceed maxAmountMinor');
  }
  if (out.minTenureMonths !== undefined && out.maxTenureMonths !== undefined && out.minTenureMonths > out.maxTenureMonths) {
    validationError('minTenureMonths cannot exceed maxTenureMonths');
  }

  const mutableKeys = Object.keys(out).filter((k) => k !== 'version' && k !== 'changeSummary');
  if (mutableKeys.length === 0) {
    validationError('At least one updatable loan product field must be provided');
  }

  return out;
}

export interface ValidatedStatusTogglePayload {
  version: number;
  reason?: string;
}

export function validateStatusTogglePayload(body: unknown): ValidatedStatusTogglePayload {
  const raw = assertPlainObject(body, 'loan product status payload');
  assertAllowedKeys(raw, ['version', 'reason'], 'loan product status payload');
  const version = validatePositiveVersion(raw.version, 'version');
  const reason = validateOptionalText(raw.reason, 'reason', 300) ?? undefined;
  return { version, reason };
}

export interface ValidatedCreatePolicyRevisionPayload {
  version: number;
  expectedRevisionNumber?: number;
  changeSummary: string;
  currency?: string;
  minAmountMinor?: number;
  maxAmountMinor?: number;
  minTenureMonths?: number;
  maxTenureMonths?: number;
  interestRateType?: InterestRateType;
  applicableCustomerCategories?: LoanCustomerCategory[];
  eligibilityRules?: ValidatedEligibilityRuleInput[];
  documentRequirements?: ValidatedDocumentRequirementInput[];
  workflowStages?: ValidatedWorkflowStageInput[];
}

export function validateCreatePolicyRevisionPayload(body: unknown): ValidatedCreatePolicyRevisionPayload {
  const raw = assertPlainObject(body, 'policy revision payload');
  assertAllowedKeys(
    raw,
    [
      'version',
      'expectedRevisionNumber',
      'changeSummary',
      'currency',
      'minAmountMinor',
      'maxAmountMinor',
      'minTenureMonths',
      'maxTenureMonths',
      'interestRateType',
      'applicableCustomerCategories',
      'eligibilityRules',
      'documentRequirements',
      'workflowStages',
    ],
    'policy revision payload'
  );

  const out: ValidatedCreatePolicyRevisionPayload = {
    version: validatePositiveVersion(raw.version, 'version'),
    changeSummary: validateText(raw.changeSummary, 'changeSummary', 2, 300),
  };

  if (raw.expectedRevisionNumber !== undefined) {
    out.expectedRevisionNumber = validatePositiveVersion(raw.expectedRevisionNumber, 'expectedRevisionNumber');
  }
  if (raw.currency !== undefined) out.currency = validateCurrency(raw.currency);
  if (raw.minAmountMinor !== undefined) out.minAmountMinor = validateMoneyMinorUnits(raw.minAmountMinor, 'minAmountMinor');
  if (raw.maxAmountMinor !== undefined) out.maxAmountMinor = validateMoneyMinorUnits(raw.maxAmountMinor, 'maxAmountMinor');
  if (raw.minTenureMonths !== undefined) out.minTenureMonths = validateTenureMonths(raw.minTenureMonths, 'minTenureMonths');
  if (raw.maxTenureMonths !== undefined) out.maxTenureMonths = validateTenureMonths(raw.maxTenureMonths, 'maxTenureMonths');
  if (raw.interestRateType !== undefined) out.interestRateType = validateInterestRateType(raw.interestRateType);
  if (raw.applicableCustomerCategories !== undefined) {
    out.applicableCustomerCategories = validateCustomerCategories(raw.applicableCustomerCategories);
  }
  if (raw.eligibilityRules !== undefined) out.eligibilityRules = validateEligibilityRulesList(raw.eligibilityRules);
  if (raw.documentRequirements !== undefined) out.documentRequirements = validateDocumentRequirementsList(raw.documentRequirements);
  if (raw.workflowStages !== undefined) out.workflowStages = validateWorkflowStagesList(raw.workflowStages);

  if (out.minAmountMinor !== undefined && out.maxAmountMinor !== undefined && out.minAmountMinor > out.maxAmountMinor) {
    validationError('minAmountMinor cannot exceed maxAmountMinor');
  }
  if (out.minTenureMonths !== undefined && out.maxTenureMonths !== undefined && out.minTenureMonths > out.maxTenureMonths) {
    validationError('minTenureMonths cannot exceed maxTenureMonths');
  }

  return out;
}

export function validateEligibilityUpdatePayload(body: unknown): {
  version: number;
  expectedRevisionNumber?: number;
  changeSummary: string;
  eligibilityRules: ValidatedEligibilityRuleInput[];
} {
  const raw = assertPlainObject(body, 'eligibility update payload');
  assertAllowedKeys(raw, ['version', 'expectedRevisionNumber', 'changeSummary', 'eligibilityRules'], 'eligibility update payload');
  return {
    version: validatePositiveVersion(raw.version, 'version'),
    expectedRevisionNumber:
      raw.expectedRevisionNumber !== undefined
        ? validatePositiveVersion(raw.expectedRevisionNumber, 'expectedRevisionNumber')
        : undefined,
    changeSummary: validateOptionalText(raw.changeSummary, 'changeSummary', 300) ?? 'Updated eligibility rules',
    eligibilityRules: validateEligibilityRulesList(raw.eligibilityRules),
  };
}

export function validateDocumentsUpdatePayload(body: unknown): {
  version: number;
  expectedRevisionNumber?: number;
  changeSummary: string;
  documentRequirements: ValidatedDocumentRequirementInput[];
} {
  const raw = assertPlainObject(body, 'documents update payload');
  assertAllowedKeys(raw, ['version', 'expectedRevisionNumber', 'changeSummary', 'documentRequirements'], 'documents update payload');
  return {
    version: validatePositiveVersion(raw.version, 'version'),
    expectedRevisionNumber:
      raw.expectedRevisionNumber !== undefined
        ? validatePositiveVersion(raw.expectedRevisionNumber, 'expectedRevisionNumber')
        : undefined,
    changeSummary: validateOptionalText(raw.changeSummary, 'changeSummary', 300) ?? 'Updated required document checklist',
    documentRequirements: validateDocumentRequirementsList(raw.documentRequirements),
  };
}

export function validateWorkflowUpdatePayload(body: unknown): {
  version: number;
  expectedRevisionNumber?: number;
  changeSummary: string;
  workflowStages: ValidatedWorkflowStageInput[];
} {
  const raw = assertPlainObject(body, 'workflow update payload');
  assertAllowedKeys(raw, ['version', 'expectedRevisionNumber', 'changeSummary', 'workflowStages'], 'workflow update payload');
  return {
    version: validatePositiveVersion(raw.version, 'version'),
    expectedRevisionNumber:
      raw.expectedRevisionNumber !== undefined
        ? validatePositiveVersion(raw.expectedRevisionNumber, 'expectedRevisionNumber')
        : undefined,
    changeSummary: validateOptionalText(raw.changeSummary, 'changeSummary', 300) ?? 'Updated workflow configuration',
    workflowStages: validateWorkflowStagesList(raw.workflowStages),
  };
}
