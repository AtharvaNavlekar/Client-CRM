import type {
  InterestRateType,
  LoanCustomerCategory,
  LoanDocumentCategory,
  LoanEligibilityOperator,
  LoanEligibilityRuleType,
  LoanProductCategory,
  LoanWorkflowOwnerRole,
  LoanWorkflowStageType,
} from '../../types';

export const MAX_LOAN_AMOUNT_MINOR = 10_000_000_000_000;

export const PRODUCT_CATEGORY_LABELS: Record<LoanProductCategory, string> = {
  personal_loan: 'Personal Loan (PL)',
  business_loan: 'Business Loan (BL)',
  car_personal_loan: 'Car Personal Loan (CPL)',
  car_loan: 'Car Loan',
  used_car_loan: 'Used Car Loan',
  car_loan_top_up: 'Car Loan Top-Up',
  loan_against_car: 'Loan Against Car',
  custom_loan_product: 'Custom Loan Product',
};

export const PRODUCT_CATEGORY_SHORT: Record<LoanProductCategory, string> = {
  personal_loan: 'PL',
  business_loan: 'BL',
  car_personal_loan: 'CPL',
  car_loan: 'Car Loan',
  used_car_loan: 'Used Car',
  car_loan_top_up: 'Top-Up',
  loan_against_car: 'LAC',
  custom_loan_product: 'Custom',
};

export const INTEREST_RATE_TYPE_LABELS: Record<InterestRateType, string> = {
  unconfigured: 'Not Configured',
  fixed: 'Fixed Rate',
  reducing_balance: 'Reducing Balance',
  floating: 'Floating / Repo-Linked',
  flat: 'Flat Rate',
  hybrid: 'Hybrid (Fixed + Floating)',
};

export const CUSTOMER_CATEGORY_LABELS: Record<LoanCustomerCategory, string> = {
  salaried: 'Salaried',
  self_employed_professional: 'Self-Employed Professional',
  self_employed_business: 'Self-Employed Business',
  corporate: 'Corporate / Pvt Ltd',
  partnership: 'Partnership / LLP',
  nri: 'NRI',
  other: 'Other',
};

export const ELIGIBILITY_RULE_TYPE_LABELS: Record<LoanEligibilityRuleType, string> = {
  customer_category: 'Customer Category',
  income: 'Income Threshold',
  age: 'Applicant Age',
  employment: 'Employment / Vintage',
  vehicle_age: 'Vehicle Age',
  credit_bureau: 'Credit Bureau',
  ltv: 'Loan-to-Value (LTV)',
  custom: 'Custom Rule',
};

export const ELIGIBILITY_OPERATOR_LABELS: Record<LoanEligibilityOperator, string> = {
  eq: 'Equals (=)',
  neq: 'Not Equals (!=)',
  gt: 'Greater Than (>)',
  gte: 'At Least (>=)',
  lt: 'Less Than (<)',
  lte: 'At Most (<=)',
  in: 'In Allowed List',
  between: 'Between (Min - Max)',
  boolean: 'Yes / No Flag',
  manual_review: 'Manual Underwriting Review',
};

export const DOCUMENT_CATEGORY_LABELS: Record<LoanDocumentCategory, string> = {
  identity: 'Identity Proof',
  address: 'Address Proof',
  income: 'Income Proof',
  banking: 'Bank Statements',
  vehicle: 'Vehicle Papers',
  business: 'Business Proof',
  collateral: 'Collateral',
  other: 'Other',
};

export const WORKFLOW_STAGE_TYPE_LABELS: Record<LoanWorkflowStageType, string> = {
  intake: 'Lead Intake',
  profiling: 'Customer Profiling',
  document_collection: 'Document Collection',
  eligibility_check: 'Eligibility Review',
  login: 'Lender Login',
  sanction: 'Sanction',
  disbursement: 'Disbursement',
  handover: 'Post-Disbursal Handover',
  custom: 'Custom Stage',
};

export const WORKFLOW_OWNER_ROLE_LABELS: Record<LoanWorkflowOwnerRole, string> = {
  telecaller: 'Telecaller',
  tl: 'Team Lead',
  tl_head: 'TL Head',
  owner: 'Owner',
  cto: 'CTO',
  it: 'IT Admin',
};

/**
 * Exact string-based decimal parser converting major currency units (e.g. "150000.50")
 * into exact integer minor units (e.g. 15000050 paise) with ZERO floating-point arithmetic.
 */
export function parseMajorToMinorUnits(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isValidUngrouped = /^\d+(?:\.\d{1,2})?$/.test(trimmed);
  const isValidInternational = /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(trimmed);
  const isValidIndian = /^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d{1,2})?$/.test(trimmed);
  if (!isValidUngrouped && !isValidInternational && !isValidIndian) return null;

  const cleaned = trimmed.replace(/,/g, '');

  const [wholePart, fracPart = ''] = cleaned.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  try {
    const total = BigInt(wholePart) * 100n + BigInt(paddedFrac);
    if (total < 0n || total > BigInt(MAX_LOAN_AMOUNT_MINOR)) return null;
    const asNumber = Number(total);
    if (!Number.isSafeInteger(asNumber)) return null;
    return asNumber;
  } catch {
    return null;
  }
}

/**
 * Exact integer minor units -> editable major units string (no float division).
 */
export function formatMinorUnitsInput(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) return '';
  const digits = String(minor);
  if (digits.length <= 2) {
    const padded = digits.padStart(3, '0');
    const whole = padded.slice(0, -2);
    const frac = padded.slice(-2);
    return frac === '00' ? whole : `${whole}.${frac}`;
  }
  const whole = digits.slice(0, -2);
  const frac = digits.slice(-2);
  return frac === '00' ? whole : `${whole}.${frac}`;
}

/**
 * Exact display formatter for minor currency units (paise/cents) without float rounding drift.
 */
export function formatMinorCurrency(minor: number, currency: string = 'INR'): string {
  if (!Number.isSafeInteger(minor) || minor < 0) return '—';
  const digits = String(minor).padStart(3, '0');
  const wholeBig = BigInt(digits.slice(0, -2));
  const frac = digits.slice(-2);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const symbolMap: Record<string, string> = {
    INR: '₹',
    USD: '$',
    AED: 'AED ',
    GBP: '£',
    EUR: '€',
    SGD: 'S$',
  };
  const prefix = symbolMap[currency] ?? `${currency} `;
  const formattedWhole = new Intl.NumberFormat(locale).format(wholeBig);
  return frac === '00' ? `${prefix}${formattedWhole}` : `${prefix}${formattedWhole}.${frac}`;
}

export function formatTenureRange(minMonths: number, maxMonths: number): string {
  if (minMonths === maxMonths) {
    return `${minMonths} mo`;
  }
  return `${minMonths}–${maxMonths} mo`;
}

export function formatTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
