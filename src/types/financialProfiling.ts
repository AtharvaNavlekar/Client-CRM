import type { LoanCustomerCategory } from '../types';

// ============================================================================
// DP-CRM-002-B01: CUSTOMER FINANCIAL PROFILING CONTRACTS
// - Anchored to existing tenant leads (no duplicate customer identity records).
// - All monetary figures use exact integer minor currency units (e.g. INR paise).
// - Explicitly excludes Aadhaar, PAN, KYC document payloads, bank account
//   numbers, and eligibility/approval decision outputs.
// ============================================================================

export type CustomerResidenceType =
  | 'owned_self'
  | 'owned_family'
  | 'rented'
  | 'company_provided'
  | 'other';

export type CustomerCreditScoreBand =
  | 'unknown'
  | 'below_600'
  | '600_649'
  | '650_699'
  | '700_749'
  | '750_plus';

export type CustomerFinancialProfileStatus = 'draft' | 'active' | 'archived';

export type CustomerLoanEnquiryStatus =
  | 'draft'
  | 'profiling'
  | 'submitted_for_review'
  | 'withdrawn'
  | 'closed';

export type CustomerEmploymentType =
  | 'salaried'
  | 'self_employed_professional'
  | 'self_employed_business'
  | 'corporate'
  | 'partnership'
  | 'pension'
  | 'rental'
  | 'other';

export type IncomeProofAvailability =
  | 'not_declared'
  | 'salary_slip_available'
  | 'itr_available'
  | 'bank_statement_available'
  | 'audited_financials_available'
  | 'other_available';

export type FinancialObligationType =
  | 'home_loan'
  | 'auto_loan'
  | 'personal_loan'
  | 'business_loan'
  | 'credit_card'
  | 'consumer_durable'
  | 'education_loan'
  | 'other';

export type VehicleRelationshipType =
  | 'target_purchase'
  | 'existing_owned'
  | 'collateral'
  | 'trade_in';

export type VehicleCondition = 'new' | 'used';

export type FinancialInformationSource = 'not_recorded' | 'customer_reported' | 'staff_entered';
export type FinancialVerificationStatus = 'unverified' | 'customer_confirmed';

export interface CustomerFinancialProfile {
  id: string;
  tenantId: string;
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
  informationSource: FinancialInformationSource;
  verificationStatus: FinancialVerificationStatus;
  currency: string;
  monthlyNetIncomeMinor: number;
  monthlyExistingObligationsMinor: number;
  profileStatus: CustomerFinancialProfileStatus;
  currentRevisionNumber: number;
  currentRevisionId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export interface CustomerLoanEnquiry {
  id: string;
  tenantId: string;
  leadId: string;
  financialProfileId: string;
  loanProductId: string;
  policyRevisionId: string;
  enquiryCode: string;
  status: CustomerLoanEnquiryStatus;
  currency: string;
  requestedAmountMinor: number;
  requestedTenureMonths: number;
  downPaymentMinor: number | null;
  purposeNotes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export interface CustomerIncomeEmployment {
  id: string;
  tenantId: string;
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
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerIncomeEmploymentView {
  id: string;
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
  active: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerIncomeEmploymentListResponse {
  financialProfileId: string;
  currency: string;
  profileVersion: number;
  verificationStatus: FinancialVerificationStatus;
  aggregateActiveNetMonthlyIncomeMinor: number;
  activeIncomeCount: number;
  totalIncomeCount: number;
  primaryIncomeId: string | null;
  canEditFinancial: boolean;
  items: CustomerIncomeEmploymentView[];
}

export interface CustomerFinancialObligation {
  id: string;
  tenantId: string;
  financialProfileId: string;
  obligationType: FinancialObligationType;
  lenderName: string | null;
  currency: string;
  monthlyEmiMinor: number;
  outstandingPrincipalMinor: number | null;
  remainingTenureMonths: number | null;
  toBeForeclosed: boolean;
  active: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerVehicleRelationship {
  id: string;
  tenantId: string;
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
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerFinancialProfileRevisionSnapshot {
  profile: Omit<CustomerFinancialProfile, 'currentRevisionId'>;
  enquiries: CustomerLoanEnquiry[];
  incomeEmployment: CustomerIncomeEmployment[];
  obligations: CustomerFinancialObligation[];
  vehicles: CustomerVehicleRelationship[];
}

export interface CustomerFinancialProfileRevision {
  id: string;
  tenantId: string;
  financialProfileId: string;
  leadId: string;
  revisionNumber: number;
  changeSummary: string;
  currency: string;
  monthlyNetIncomeMinor: number;
  monthlyExistingObligationsMinor: number;
  snapshot: CustomerFinancialProfileRevisionSnapshot;
  createdAt: string;
  createdBy: string;
}

export interface HydratedCustomerFinancialProfile {
  profile: CustomerFinancialProfile;
  enquiries: CustomerLoanEnquiry[];
  incomeEmployment: CustomerIncomeEmployment[];
  obligations: CustomerFinancialObligation[];
  vehicles: CustomerVehicleRelationship[];
  revisionCount: number;
}
