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

export type FinancialObligationCategory =
  | 'secured_loan'
  | 'unsecured_loan'
  | 'revolving_credit'
  | 'other_declared';

export type FinancialObligationType =
  | 'car_loan'
  | 'auto_loan'
  | 'two_wheeler_loan'
  | 'home_loan'
  | 'loan_against_property'
  | 'commercial_vehicle_loan'
  | 'gold_loan'
  | 'equipment_loan'
  | 'other_secured_loan'
  | 'personal_loan'
  | 'business_loan'
  | 'professional_loan'
  | 'education_loan'
  | 'consumer_durable'
  | 'other_unsecured_loan'
  | 'credit_card'
  | 'overdraft'
  | 'cash_credit'
  | 'other_revolving_credit'
  | 'bnpl'
  | 'informal_borrowing'
  | 'contractual_commitment'
  | 'other';

export type ObligationBorrowerRelationship =
  | 'primary_borrower'
  | 'co_borrower'
  | 'joint_borrower'
  | 'guarantor'
  | 'other_responsible';

export type ObligationLifecycleStatus =
  | 'active'
  | 'closed'
  | 'foreclosed'
  | 'settled'
  | 'written_off'
  | 'unknown';

export type ObligationInterestRateType =
  | 'fixed'
  | 'floating'
  | 'reducing_balance'
  | 'flat'
  | 'hybrid'
  | 'unknown';

export type ObligationOverdueStatus = 'none' | 'overdue' | 'unknown';

export type ObligationAggregateCompletenessStatus = 'complete' | 'incomplete' | 'requires_review';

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
  active: boolean;
  version: number;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerFinancialObligationView
  extends Omit<CustomerFinancialObligation, 'tenantId'> {
  consistencyReviewRequired: boolean;
}

export interface CustomerObligationAggregateSummary {
  currency: string;
  /**
   * Exact minor-unit sum of current known monthly repayments for active direct/attributable
   * obligations. Active loans marked `toBeForeclosed: true` REMAIN INCLUDED until actually
   * closed or foreclosed; planned foreclosure metadata is strictly informational.
   */
  knownActiveMonthlyObligationsMinor: number;
  activeObligationCount: number;
  totalObligationCount: number;
  knownRepaymentCount: number;
  unknownRepaymentCount: number;
  contingentLiabilityCount: number;
  closedObligationCount: number;
  unresolvedSpecialStatusCount: number;
  /**
   * Informational count of active non-closed, non-settled, non-written-off, non-guarantor
   * obligations currently flagged as planned for future foreclosure (`toBeForeclosed === true`).
   */
  plannedForeclosureCount: number;
  /**
   * Informational minor-unit sum of known direct/attributable monthly repayments on active
   * obligations flagged `toBeForeclosed === true`. Already included in
   * `knownActiveMonthlyObligationsMinor` and NEVER subtracted from current liabilities.
   */
  plannedForeclosureKnownMonthlyMinor: number;
  completenessStatus: ObligationAggregateCompletenessStatus;
}

export type ObligationReconciliationErrorCode =
  | 'currency_mismatch'
  | 'arithmetic_overflow'
  | 'invalid_monetary_value'
  | 'concurrent_modification'
  | 'authorization_failure'
  | 'audit_failure'
  | 'database_failure';

export type ObligationReconciliationSkipReason = 'archived_profile' | 'active_profile';

export type ObligationReconciliationReviewReason =
  | 'incomplete_obligations'
  | 'unresolved_special_status'
  | 'consistency_review_required'
  | 'currency_mismatch'
  | 'arithmetic_overflow'
  | 'invalid_monetary_value'
  | 'archived_profile_inconsistent'
  | 'active_profile_inconsistent'
  | 'concurrent_modification';

export interface ObligationReconciliationCursorPayload {
  v: 1;
  createdAt: string;
  id: string;
}

export interface ObligationReconciliationProfileResult {
  financialProfileId: string;
  leadId: string;
  profileStatus: CustomerFinancialProfileStatus;
  currency: string;
  changed: boolean;
  skipped: boolean;
  skipReason: ObligationReconciliationSkipReason | null;
  failed: boolean;
  errorCode: ObligationReconciliationErrorCode | null;
  dryRun: boolean;
  previousMonthlyExistingObligationsMinor: number;
  nextMonthlyExistingObligationsMinor: number;
  previousProfileVersion: number;
  nextProfileVersion: number;
  previousVerificationStatus: FinancialVerificationStatus;
  nextVerificationStatus: FinancialVerificationStatus;
  verificationInvalidated: boolean;
  manualReviewRequired: boolean;
  reviewReasons: ObligationReconciliationReviewReason[];
  aggregate: CustomerObligationAggregateSummary | null;
}

export interface ObligationReconciliationChangedProfileMeta {
  financialProfileId: string;
  previousProfileVersion: number;
  nextProfileVersion: number;
  verificationInvalidated: boolean;
}

export interface ObligationReconciliationManualReviewMeta {
  financialProfileId: string;
  profileStatus: CustomerFinancialProfileStatus;
  reviewReasons: ObligationReconciliationReviewReason[];
}

export interface ObligationReconciliationFailedProfileMeta {
  financialProfileId: string;
  errorCode: ObligationReconciliationErrorCode;
}

export interface ObligationReconciliationSummary {
  tenantId: string;
  dryRun: boolean;
  scannedCount: number;
  reconciledCount: number;
  unchangedCount: number;
  skippedCount: number;
  failedCount: number;
  verificationInvalidatedCount: number;
  manualReviewCount: number;
  batchesProcessed: number;
  batchSize: number;
  nextCursor: string | null;
  completed: boolean;
  changedProfiles: ObligationReconciliationChangedProfileMeta[];
  manualReviewProfiles: ObligationReconciliationManualReviewMeta[];
  failedProfiles: ObligationReconciliationFailedProfileMeta[];
  summaryTruncated: boolean;
  results?: ObligationReconciliationProfileResult[];
}

export interface CustomerFinancialObligationListResponse {
  financialProfileId: string;
  currency: string;
  profileVersion: number;
  verificationStatus: FinancialVerificationStatus;
  aggregate: CustomerObligationAggregateSummary;
  canEditFinancial: boolean;
  items: CustomerFinancialObligationView[];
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
