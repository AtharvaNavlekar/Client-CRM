import crypto from 'crypto';
import { and, asc, desc, eq, gt, ne, or, sql } from 'drizzle-orm';
import { db, isCurrentTenantTransaction } from '../db/client';
import * as schema from '../db/schema';
import { AppError } from '../middleware/errorHandler';
import { MAX_LOAN_AMOUNT_MINOR } from '../security/loanProductValidation';
import { OBLIGATION_TYPE_TO_CATEGORY } from '../security/financialProfilingValidation';
import {
  assertVerifiedReconciliationAuthority,
  verifyReconciliationAuthority,
  type VerifiedReconciliationAuthority,
} from '../security/reconciliationAuthority';
import { auditService } from '../services/auditService';
import { AuditEvents, AuditOutcomes } from '../constants/auditEvents';
import type {
  CustomerCreditScoreBand,
  CustomerEmploymentType,
  CustomerFinancialObligation,
  CustomerFinancialProfile,
  CustomerFinancialProfileRevision,
  CustomerFinancialProfileRevisionSnapshot,
  CustomerFinancialProfileStatus,
  CustomerIncomeEmployment,
  CustomerLoanEnquiry,
  CustomerLoanEnquiryStatus,
  CustomerObligationAggregateSummary,
  CustomerResidenceType,
  CustomerVehicleRelationship,
  FinancialInformationSource,
  FinancialObligationCategory,
  FinancialObligationType,
  FinancialVerificationStatus,
  HydratedCustomerFinancialProfile,
  IncomeProofAvailability,
  LoanCustomerCategory,
  ObligationBorrowerRelationship,
  ObligationInterestRateType,
  ObligationLifecycleStatus,
  ObligationOverdueStatus,
  ObligationReconciliationChangedProfileMeta,
  ObligationReconciliationCursorPayload,
  ObligationReconciliationErrorCode,
  ObligationReconciliationFailedProfileMeta,
  ObligationReconciliationManualReviewMeta,
  ObligationReconciliationProfileResult,
  ObligationReconciliationReviewReason,
  ObligationReconciliationSkipReason,
  ObligationReconciliationSummary,
  VehicleCondition,
  VehicleRelationshipType,
} from '../../src/types';

export type ObligationAggregationErrorCode =
  | 'currency_mismatch'
  | 'arithmetic_overflow'
  | 'invalid_monetary_value';

export class ObligationAggregationError extends AppError {
  readonly reconciliationCode: ObligationAggregationErrorCode;

  constructor(
    reconciliationCode: ObligationAggregationErrorCode,
    message: string,
    statusCode = 400
  ) {
    const category =
      reconciliationCode === 'invalid_monetary_value' && statusCode >= 500
        ? 'DATABASE_ERROR'
        : 'VALIDATION_ERROR';
    super(category, statusCode, message);
    this.name = 'ObligationAggregationError';
    this.reconciliationCode = reconciliationCode;
  }
}

function toExactMinorUnits(value: unknown, field: string): number {
  let bi: bigint;
  if (typeof value === 'bigint') {
    bi = value;
  } else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new ObligationAggregationError(
        'invalid_monetary_value',
        `Unsafe numeric precision encountered for ${field}`,
        500
      );
    }
    bi = BigInt(value);
  } else if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    bi = BigInt(value);
  } else {
    throw new ObligationAggregationError(
      'invalid_monetary_value',
      `Invalid exact integer representation for ${field}`,
      500
    );
  }
  if (bi < 0n) {
    throw new ObligationAggregationError(
      'invalid_monetary_value',
      `Negative monetary value encountered for ${field}`,
      500
    );
  }
  if (bi > BigInt(MAX_LOAN_AMOUNT_MINOR)) {
    throw new ObligationAggregationError(
      'arithmetic_overflow',
      `Monetary value exceeds supported exact safe bounds for ${field}`,
      500
    );
  }
  const num = Number(bi);
  if (!Number.isSafeInteger(num)) {
    throw new ObligationAggregationError(
      'invalid_monetary_value',
      `Unsafe integer conversion for ${field}`,
      500
    );
  }
  return num;
}

function toNullableExactMinorUnits(value: unknown, field: string): number | null {
  if (value === null || value === undefined) return null;
  return toExactMinorUnits(value, field);
}

export function sumExactMinorUnits(values: readonly number[], field: string): number {
  let total = 0n;
  for (const v of values) {
    total += BigInt(toExactMinorUnits(v, field));
    if (total > BigInt(MAX_LOAN_AMOUNT_MINOR)) {
      throw new ObligationAggregationError(
        'arithmetic_overflow',
        `Aggregate ${field} exceeds supported monetary bounds`,
        400
      );
    }
  }
  return Number(total);
}

/**
 * Pure server-side exact aggregation of financial obligations.
 * - Excludes inactive records, confirmed closed/foreclosed loans,
 *   guarantor contingent liabilities, settled/written_off special statuses, and unknown repayments.
 * - Active loans marked `toBeForeclosed: true` REMAIN INCLUDED in current monthly liabilities
 *   until actually closed or foreclosed; planned foreclosure metadata is tracked separately for
 *   informational purposes only and is NEVER subtracted from `knownActiveMonthlyObligationsMinor`.
 * - Never invents minimum payments or treats outstanding balance/credit limit as monthly EMI.
 * - For co-borrower / joint / other responsible roles, sums ONLY declared customerAttributableMonthlyMinor;
 *   if undeclared, flags as unknown repayment (aggregate marked incomplete) rather than guessing 100% or 0.
 */
export function computeObligationAggregate(
  obligations: readonly CustomerFinancialObligation[],
  currency: string
): CustomerObligationAggregateSummary {
  const activeRows = obligations.filter((o) => o.active);
  const directMonthlyValues: number[] = [];
  const plannedForeclosureMonthlyValues: number[] = [];
  let knownRepaymentCount = 0;
  let unknownRepaymentCount = 0;
  let contingentLiabilityCount = 0;
  let closedObligationCount = 0;
  let unresolvedSpecialStatusCount = 0;
  let plannedForeclosureCount = 0;

  for (const o of activeRows) {
    if (o.currency !== currency) {
      throw new ObligationAggregationError(
        'currency_mismatch',
        'Cannot aggregate obligation records with mismatched currencies',
        400
      );
    }

    if (o.lifecycleStatus === 'closed' || o.lifecycleStatus === 'foreclosed') {
      closedObligationCount += 1;
      continue;
    }

    if (o.lifecycleStatus === 'settled' || o.lifecycleStatus === 'written_off') {
      unresolvedSpecialStatusCount += 1;
      continue;
    }

    if (o.borrowerRelationship === 'guarantor') {
      contingentLiabilityCount += 1;
      continue;
    }

    if (o.lifecycleStatus === 'unknown') {
      unknownRepaymentCount += 1;
      if (o.toBeForeclosed) {
        plannedForeclosureCount += 1;
      }
      continue;
    }

    // Active direct or shared obligation — planned foreclosure remains a current active liability
    if (o.toBeForeclosed) {
      plannedForeclosureCount += 1;
    }

    if (o.borrowerRelationship === 'primary_borrower') {
      if (o.repaymentKnown && o.monthlyEmiMinor !== null) {
        // A primary borrower is directly liable for the full monthly EMI; never allow
        // customerAttributableMonthlyMinor to understate direct primary liability.
        const directMinor = o.monthlyEmiMinor;
        directMonthlyValues.push(directMinor);
        knownRepaymentCount += 1;
        if (o.toBeForeclosed) {
          plannedForeclosureMonthlyValues.push(directMinor);
        }
      } else {
        unknownRepaymentCount += 1;
      }
      continue;
    }

    // co_borrower, joint_borrower, other_responsible: require explicit attributable share
    if (o.repaymentKnown && o.customerAttributableMonthlyMinor !== null) {
      directMonthlyValues.push(o.customerAttributableMonthlyMinor);
      knownRepaymentCount += 1;
      if (o.toBeForeclosed) {
        plannedForeclosureMonthlyValues.push(o.customerAttributableMonthlyMinor);
      }
    } else {
      unknownRepaymentCount += 1;
    }
  }

  const knownActiveMonthlyObligationsMinor = sumExactMinorUnits(
    directMonthlyValues,
    'monthlyExistingObligationsMinor'
  );
  const plannedForeclosureKnownMonthlyMinor = sumExactMinorUnits(
    plannedForeclosureMonthlyValues,
    'plannedForeclosureKnownMonthlyMinor'
  );

  const completenessStatus =
    unknownRepaymentCount > 0
      ? 'incomplete'
      : unresolvedSpecialStatusCount > 0
        ? 'requires_review'
        : 'complete';

  return {
    currency,
    knownActiveMonthlyObligationsMinor,
    activeObligationCount: activeRows.length,
    totalObligationCount: obligations.length,
    knownRepaymentCount,
    unknownRepaymentCount,
    contingentLiabilityCount,
    closedObligationCount,
    unresolvedSpecialStatusCount,
    plannedForeclosureCount,
    plannedForeclosureKnownMonthlyMinor,
    completenessStatus,
  };
}

function toFinancialProfile(
  row: typeof schema.customerFinancialProfiles.$inferSelect
): CustomerFinancialProfile {
  return {
    id: row.id,
    tenantId: row.tenantId,
    leadId: row.leadId,
    customerCategory: row.customerCategory as LoanCustomerCategory,
    residenceType: row.residenceType as CustomerResidenceType,
    city: row.city ?? null,
    state: row.state ?? null,
    postalCode: row.postalCode ?? null,
    ageYears: row.ageYears ?? null,
    dependentsCount: row.dependentsCount ?? null,
    bankingVintageMonths: row.bankingVintageMonths ?? null,
    primaryBankName: row.primaryBankName ?? null,
    creditScoreBand: row.creditScoreBand as CustomerCreditScoreBand,
    informationSource: row.informationSource as CustomerFinancialProfile['informationSource'],
    verificationStatus: row.verificationStatus as CustomerFinancialProfile['verificationStatus'],
    currency: row.currency,
    monthlyNetIncomeMinor: toExactMinorUnits(row.monthlyNetIncomeMinor, 'monthlyNetIncomeMinor'),
    monthlyExistingObligationsMinor: toExactMinorUnits(
      row.monthlyExistingObligationsMinor,
      'monthlyExistingObligationsMinor'
    ),
    profileStatus: row.profileStatus as CustomerFinancialProfileStatus,
    currentRevisionNumber: row.currentRevisionNumber,
    currentRevisionId: row.currentRevisionId ?? null,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
  };
}

function toLoanEnquiry(
  row: typeof schema.customerLoanEnquiries.$inferSelect
): CustomerLoanEnquiry {
  return {
    id: row.id,
    tenantId: row.tenantId,
    leadId: row.leadId,
    financialProfileId: row.financialProfileId,
    loanProductId: row.loanProductId,
    policyRevisionId: row.policyRevisionId,
    enquiryCode: row.enquiryCode,
    status: row.status as CustomerLoanEnquiryStatus,
    currency: row.currency,
    requestedAmountMinor: toExactMinorUnits(row.requestedAmountMinor, 'requestedAmountMinor'),
    requestedTenureMonths: row.requestedTenureMonths,
    downPaymentMinor: toNullableExactMinorUnits(row.downPaymentMinor, 'downPaymentMinor'),
    purposeNotes: row.purposeNotes,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
  };
}

function toIncomeEmployment(
  row: typeof schema.customerIncomeEmployment.$inferSelect
): CustomerIncomeEmployment {
  return {
    id: row.id,
    tenantId: row.tenantId,
    financialProfileId: row.financialProfileId,
    employmentType: row.employmentType as CustomerEmploymentType,
    employerOrBusinessName: row.employerOrBusinessName,
    industrySector: row.industrySector ?? null,
    designationOrRole: row.designationOrRole ?? null,
    currentTenureMonths: row.currentTenureMonths ?? null,
    totalExperienceMonths: row.totalExperienceMonths ?? null,
    currency: row.currency,
    incomeKnown: row.incomeKnown,
    grossMonthlyIncomeMinor: toNullableExactMinorUnits(
      row.grossMonthlyIncomeMinor,
      'grossMonthlyIncomeMinor'
    ),
    netMonthlyIncomeMinor: toNullableExactMinorUnits(
      row.netMonthlyIncomeMinor,
      'netMonthlyIncomeMinor'
    ),
    annualTurnoverMinor: toNullableExactMinorUnits(row.annualTurnoverMinor, 'annualTurnoverMinor'),
    incomeProofAvailability: row.incomeProofAvailability as IncomeProofAvailability,
    isPrimary: row.isPrimary,
    active: row.active,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toObligation(
  row: typeof schema.customerFinancialObligations.$inferSelect
): CustomerFinancialObligation {
  return {
    id: row.id,
    tenantId: row.tenantId,
    financialProfileId: row.financialProfileId,
    obligationCategory: row.obligationCategory as FinancialObligationCategory,
    obligationType: row.obligationType as FinancialObligationType,
    isSecured: row.isSecured ?? null,
    lenderName: row.lenderName ?? null,
    borrowerRelationship: row.borrowerRelationship as ObligationBorrowerRelationship,
    loanPurpose: row.loanPurpose ?? null,
    informationSource: row.informationSource as FinancialInformationSource,
    verificationStatus: row.verificationStatus as FinancialVerificationStatus,
    currency: row.currency,
    repaymentKnown: row.repaymentKnown,
    monthlyEmiMinor: toNullableExactMinorUnits(row.monthlyEmiMinor, 'monthlyEmiMinor'),
    customerAttributableMonthlyMinor: toNullableExactMinorUnits(
      row.customerAttributableMonthlyMinor,
      'customerAttributableMonthlyMinor'
    ),
    outstandingPrincipalMinor: toNullableExactMinorUnits(
      row.outstandingPrincipalMinor,
      'outstandingPrincipalMinor'
    ),
    originalSanctionedAmountMinor: toNullableExactMinorUnits(
      row.originalSanctionedAmountMinor,
      'originalSanctionedAmountMinor'
    ),
    originalDisbursedAmountMinor: toNullableExactMinorUnits(
      row.originalDisbursedAmountMinor,
      'originalDisbursedAmountMinor'
    ),
    creditLimitMinor: toNullableExactMinorUnits(row.creditLimitMinor, 'creditLimitMinor'),
    minimumMonthlyRepaymentMinor: toNullableExactMinorUnits(
      row.minimumMonthlyRepaymentMinor,
      'minimumMonthlyRepaymentMinor'
    ),
    interestRateBps: row.interestRateBps ?? null,
    interestRateType: (row.interestRateType as ObligationInterestRateType | null) ?? null,
    originalTenureMonths: row.originalTenureMonths ?? null,
    remainingTenureMonths: row.remainingTenureMonths ?? null,
    commencementDate: row.commencementDate ?? null,
    expectedMaturityDate: row.expectedMaturityDate ?? null,
    nextRepaymentDate: row.nextRepaymentDate ?? null,
    emisPaidCount: row.emisPaidCount ?? null,
    emisRemainingCount: row.emisRemainingCount ?? null,
    overdueStatus: row.overdueStatus as ObligationOverdueStatus,
    overdueAmountMinor: toNullableExactMinorUnits(row.overdueAmountMinor, 'overdueAmountMinor'),
    bounceCount3m: row.bounceCount3m ?? null,
    bounceCount6m: row.bounceCount6m ?? null,
    bounceCount12m: row.bounceCount12m ?? null,
    missedCount3m: row.missedCount3m ?? null,
    missedCount6m: row.missedCount6m ?? null,
    missedCount12m: row.missedCount12m ?? null,
    lastMissedRepaymentDate: row.lastMissedRepaymentDate ?? null,
    isRestructured: row.isRestructured,
    isSettled: row.isSettled,
    lifecycleStatus: row.lifecycleStatus as ObligationLifecycleStatus,
    closureDate: row.closureDate ?? null,
    toBeForeclosed: row.toBeForeclosed,
    active: row.active,
    version: row.version,
    notes: row.notes ?? null,
    createdBy: row.createdBy ?? null,
    updatedBy: row.updatedBy ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toVehicleRelationship(
  row: typeof schema.customerVehicleRelationships.$inferSelect
): CustomerVehicleRelationship {
  return {
    id: row.id,
    tenantId: row.tenantId,
    financialProfileId: row.financialProfileId,
    enquiryId: row.enquiryId ?? null,
    relationshipType: row.relationshipType as VehicleRelationshipType,
    vehicleCondition: row.vehicleCondition as VehicleCondition,
    make: row.make,
    model: row.model,
    variant: row.variant ?? null,
    manufactureYear: row.manufactureYear ?? null,
    registrationStateCode: row.registrationStateCode ?? null,
    odometerKm: row.odometerKm ?? null,
    ownershipCount: row.ownershipCount ?? null,
    currency: row.currency,
    exShowroomPriceMinor: toNullableExactMinorUnits(
      row.exShowroomPriceMinor,
      'exShowroomPriceMinor'
    ),
    onRoadPriceMinor: toNullableExactMinorUnits(row.onRoadPriceMinor, 'onRoadPriceMinor'),
    estimatedMarketValueMinor: toNullableExactMinorUnits(
      row.estimatedMarketValueMinor,
      'estimatedMarketValueMinor'
    ),
    existingHypothecation: row.existingHypothecation,
    existingLenderName: row.existingLenderName ?? null,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toProfileRevision(
  row: typeof schema.customerFinancialProfileRevisions.$inferSelect
): CustomerFinancialProfileRevision {
  return {
    id: row.id,
    tenantId: row.tenantId,
    financialProfileId: row.financialProfileId,
    leadId: row.leadId,
    revisionNumber: row.revisionNumber,
    changeSummary: row.changeSummary,
    currency: row.currency,
    monthlyNetIncomeMinor: toExactMinorUnits(row.monthlyNetIncomeMinor, 'monthlyNetIncomeMinor'),
    monthlyExistingObligationsMinor: toExactMinorUnits(
      row.monthlyExistingObligationsMinor,
      'monthlyExistingObligationsMinor'
    ),
    snapshot: row.snapshot as CustomerFinancialProfileRevisionSnapshot,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
  };
}

export const financialProfilingRepository = {
  // -------------------------------------------------------------------------
  // Customer Financial Profiles (anchored 1:1 per tenant + existing lead)
  // -------------------------------------------------------------------------
  async findProfileByLeadId(
    tenantId: string,
    leadId: string,
    options: { forUpdate?: boolean } = {},
    executor: any = db
  ): Promise<CustomerFinancialProfile | null> {
    const query = executor
      .select()
      .from(schema.customerFinancialProfiles)
      .where(
        and(
          eq(schema.customerFinancialProfiles.tenantId, tenantId),
          eq(schema.customerFinancialProfiles.leadId, leadId)
        )
      )
      .limit(1);
    const rows = options.forUpdate ? await query.for('update') : await query;
    return rows.length > 0 ? toFinancialProfile(rows[0]) : null;
  },

  async findProfileById(
    tenantId: string,
    profileId: string,
    options: { forUpdate?: boolean } = {},
    executor: any = db
  ): Promise<CustomerFinancialProfile | null> {
    const query = executor
      .select()
      .from(schema.customerFinancialProfiles)
      .where(
        and(
          eq(schema.customerFinancialProfiles.tenantId, tenantId),
          eq(schema.customerFinancialProfiles.id, profileId)
        )
      )
      .limit(1);
    const rows = options.forUpdate ? await query.for('update') : await query;
    return rows.length > 0 ? toFinancialProfile(rows[0]) : null;
  },

  async insertProfile(
    values: typeof schema.customerFinancialProfiles.$inferInsert,
    executor: any = db
  ): Promise<CustomerFinancialProfile> {
    const [row] = await executor
      .insert(schema.customerFinancialProfiles)
      .values(values)
      .returning();
    return toFinancialProfile(row);
  },

  async updateProfileWithVersionCheck(
    tenantId: string,
    profileId: string,
    expectedVersion: number,
    patch: Partial<typeof schema.customerFinancialProfiles.$inferInsert>,
    executor: any = db
  ): Promise<CustomerFinancialProfile | null> {
    const rows = await executor
      .update(schema.customerFinancialProfiles)
      .set(patch)
      .where(
        and(
          eq(schema.customerFinancialProfiles.tenantId, tenantId),
          eq(schema.customerFinancialProfiles.id, profileId),
          eq(schema.customerFinancialProfiles.version, expectedVersion)
        )
      )
      .returning();
    return rows.length > 0 ? toFinancialProfile(rows[0]) : null;
  },

  // -------------------------------------------------------------------------
  // Loan Enquiries (linked to existing profile, lead, loan product & revision)
  // -------------------------------------------------------------------------
  async listEnquiriesByProfileId(
    tenantId: string,
    financialProfileId: string,
    executor: any = db,
    limit?: number
  ): Promise<CustomerLoanEnquiry[]> {
    const query = executor
      .select()
      .from(schema.customerLoanEnquiries)
      .where(
        and(
          eq(schema.customerLoanEnquiries.tenantId, tenantId),
          eq(schema.customerLoanEnquiries.financialProfileId, financialProfileId)
        )
      )
      .orderBy(desc(schema.customerLoanEnquiries.createdAt), desc(schema.customerLoanEnquiries.id));
    const rows = limit === undefined ? await query : await query.limit(limit);
    return rows.map(toLoanEnquiry);
  },

  async listEnquiriesByLeadId(
    tenantId: string,
    leadId: string,
    executor: any = db
  ): Promise<CustomerLoanEnquiry[]> {
    const rows = await executor
      .select()
      .from(schema.customerLoanEnquiries)
      .where(
        and(
          eq(schema.customerLoanEnquiries.tenantId, tenantId),
          eq(schema.customerLoanEnquiries.leadId, leadId)
        )
      )
      .orderBy(desc(schema.customerLoanEnquiries.createdAt));
    return rows.map(toLoanEnquiry);
  },

  async findEnquiryById(
    tenantId: string,
    enquiryId: string,
    options: { forUpdate?: boolean } = {},
    executor: any = db
  ): Promise<CustomerLoanEnquiry | null> {
    const query = executor
      .select()
      .from(schema.customerLoanEnquiries)
      .where(
        and(
          eq(schema.customerLoanEnquiries.tenantId, tenantId),
          eq(schema.customerLoanEnquiries.id, enquiryId)
        )
      )
      .limit(1);
    const rows = options.forUpdate ? await query.for('update') : await query;
    return rows.length > 0 ? toLoanEnquiry(rows[0]) : null;
  },

  async insertEnquiry(
    values: typeof schema.customerLoanEnquiries.$inferInsert,
    executor: any = db
  ): Promise<CustomerLoanEnquiry> {
    const [row] = await executor
      .insert(schema.customerLoanEnquiries)
      .values(values)
      .returning();
    return toLoanEnquiry(row);
  },

  async updateEnquiryWithVersionCheck(
    tenantId: string,
    enquiryId: string,
    expectedVersion: number,
    patch: Partial<typeof schema.customerLoanEnquiries.$inferInsert>,
    executor: any = db
  ): Promise<CustomerLoanEnquiry | null> {
    const rows = await executor
      .update(schema.customerLoanEnquiries)
      .set(patch)
      .where(
        and(
          eq(schema.customerLoanEnquiries.tenantId, tenantId),
          eq(schema.customerLoanEnquiries.id, enquiryId),
          eq(schema.customerLoanEnquiries.version, expectedVersion)
        )
      )
      .returning();
    return rows.length > 0 ? toLoanEnquiry(rows[0]) : null;
  },

  // -------------------------------------------------------------------------
  // Income & Employment
  // -------------------------------------------------------------------------
  async listIncomeEmploymentByProfileId(
    tenantId: string,
    financialProfileId: string,
    options: { activeOnly?: boolean; limit?: number } = { activeOnly: true },
    executor: any = db
  ): Promise<CustomerIncomeEmployment[]> {
    const conditions = [
      eq(schema.customerIncomeEmployment.tenantId, tenantId),
      eq(schema.customerIncomeEmployment.financialProfileId, financialProfileId),
    ];
    if (options.activeOnly !== false) {
      conditions.push(eq(schema.customerIncomeEmployment.active, true));
    }
    const query = executor
      .select()
      .from(schema.customerIncomeEmployment)
      .where(and(...conditions))
      .orderBy(
        desc(schema.customerIncomeEmployment.active),
        desc(schema.customerIncomeEmployment.isPrimary),
        asc(schema.customerIncomeEmployment.createdAt)
      );
    const rows = options.limit ? await query.limit(options.limit) : await query;
    return rows.map(toIncomeEmployment);
  },

  async findIncomeEmploymentById(
    tenantId: string,
    incomeId: string,
    options: { financialProfileId?: string; forUpdate?: boolean } = {},
    executor: any = db
  ): Promise<CustomerIncomeEmployment | null> {
    const conditions = [
      eq(schema.customerIncomeEmployment.tenantId, tenantId),
      eq(schema.customerIncomeEmployment.id, incomeId),
    ];
    if (options.financialProfileId) {
      conditions.push(
        eq(schema.customerIncomeEmployment.financialProfileId, options.financialProfileId)
      );
    }
    const query = executor
      .select()
      .from(schema.customerIncomeEmployment)
      .where(and(...conditions))
      .limit(1);
    const rows = options.forUpdate ? await query.for('update') : await query;
    return rows.length > 0 ? toIncomeEmployment(rows[0]) : null;
  },

  async insertIncomeEmployment(
    values: typeof schema.customerIncomeEmployment.$inferInsert,
    executor: any = db
  ): Promise<CustomerIncomeEmployment> {
    const [row] = await executor
      .insert(schema.customerIncomeEmployment)
      .values(values)
      .returning();
    return toIncomeEmployment(row);
  },

  async updateIncomeEmployment(
    tenantId: string,
    incomeId: string,
    financialProfileId: string,
    patch: Partial<typeof schema.customerIncomeEmployment.$inferInsert>,
    executor: any = db
  ): Promise<CustomerIncomeEmployment | null> {
    const rows = await executor
      .update(schema.customerIncomeEmployment)
      .set(patch)
      .where(
        and(
          eq(schema.customerIncomeEmployment.tenantId, tenantId),
          eq(schema.customerIncomeEmployment.id, incomeId),
          eq(schema.customerIncomeEmployment.financialProfileId, financialProfileId)
        )
      )
      .returning();
    return rows.length > 0 ? toIncomeEmployment(rows[0]) : null;
  },

  async updateIncomeEmploymentWithVersionCheck(
    tenantId: string,
    incomeId: string,
    financialProfileId: string,
    expectedVersion: number,
    patch: Partial<typeof schema.customerIncomeEmployment.$inferInsert>,
    executor: any = db
  ): Promise<CustomerIncomeEmployment | null> {
    const rows = await executor
      .update(schema.customerIncomeEmployment)
      .set(patch)
      .where(
        and(
          eq(schema.customerIncomeEmployment.tenantId, tenantId),
          eq(schema.customerIncomeEmployment.id, incomeId),
          eq(schema.customerIncomeEmployment.financialProfileId, financialProfileId),
          eq(schema.customerIncomeEmployment.version, expectedVersion)
        )
      )
      .returning();
    return rows.length > 0 ? toIncomeEmployment(rows[0]) : null;
  },

  async clearPrimaryIncomeForProfile(
    tenantId: string,
    financialProfileId: string,
    updatedAt: string,
    excludeIncomeId?: string,
    executor: any = db
  ): Promise<number> {
    const conditions = [
      eq(schema.customerIncomeEmployment.tenantId, tenantId),
      eq(schema.customerIncomeEmployment.financialProfileId, financialProfileId),
      eq(schema.customerIncomeEmployment.isPrimary, true),
    ];
    if (excludeIncomeId) {
      conditions.push(ne(schema.customerIncomeEmployment.id, excludeIncomeId));
    }
    const updated = await executor
      .update(schema.customerIncomeEmployment)
      .set({
        isPrimary: false,
        version: sql`${schema.customerIncomeEmployment.version} + 1`,
        updatedAt,
      })
      .where(and(...conditions))
      .returning({ id: schema.customerIncomeEmployment.id });
    return updated.length;
  },

  // -------------------------------------------------------------------------
  // Existing Financial Obligations
  // -------------------------------------------------------------------------
  async listObligationsByProfileId(
    tenantId: string,
    financialProfileId: string,
    options: { activeOnly?: boolean; limit?: number } = { activeOnly: true },
    executor: any = db
  ): Promise<CustomerFinancialObligation[]> {
    const conditions = [
      eq(schema.customerFinancialObligations.tenantId, tenantId),
      eq(schema.customerFinancialObligations.financialProfileId, financialProfileId),
    ];
    if (options.activeOnly !== false) {
      conditions.push(eq(schema.customerFinancialObligations.active, true));
    }
    const query = executor
      .select()
      .from(schema.customerFinancialObligations)
      .where(and(...conditions))
      .orderBy(
        desc(schema.customerFinancialObligations.active),
        asc(schema.customerFinancialObligations.createdAt),
        asc(schema.customerFinancialObligations.id)
      );
    const rows = options.limit ? await query.limit(options.limit) : await query;
    return rows.map(toObligation);
  },

  async findObligationById(
    tenantId: string,
    obligationId: string,
    options: { financialProfileId?: string; forUpdate?: boolean } = {},
    executor: any = db
  ): Promise<CustomerFinancialObligation | null> {
    const conditions = [
      eq(schema.customerFinancialObligations.tenantId, tenantId),
      eq(schema.customerFinancialObligations.id, obligationId),
    ];
    if (options.financialProfileId) {
      conditions.push(
        eq(schema.customerFinancialObligations.financialProfileId, options.financialProfileId)
      );
    }
    const query = executor
      .select()
      .from(schema.customerFinancialObligations)
      .where(and(...conditions))
      .limit(1);
    const rows = options.forUpdate ? await query.for('update') : await query;
    return rows.length > 0 ? toObligation(rows[0]) : null;
  },

  async insertObligation(
    values: typeof schema.customerFinancialObligations.$inferInsert,
    executor: any = db
  ): Promise<CustomerFinancialObligation> {
    const derivedCategory =
      OBLIGATION_TYPE_TO_CATEGORY[values.obligationType as FinancialObligationType];
    const resolvedCategory = values.obligationCategory ?? derivedCategory ?? 'other_declared';
    const resolvedIsSecured =
      values.isSecured !== undefined
        ? values.isSecured
        : resolvedCategory === 'secured_loan'
          ? true
          : resolvedCategory === 'unsecured_loan'
            ? false
            : null;
    const [row] = await executor
      .insert(schema.customerFinancialObligations)
      .values({
        ...values,
        obligationCategory: resolvedCategory,
        isSecured: resolvedIsSecured,
      })
      .returning();
    return toObligation(row);
  },

  async updateObligation(
    tenantId: string,
    obligationId: string,
    financialProfileId: string,
    patch: Partial<typeof schema.customerFinancialObligations.$inferInsert>,
    executor: any = db
  ): Promise<CustomerFinancialObligation | null> {
    const rows = await executor
      .update(schema.customerFinancialObligations)
      .set(patch)
      .where(
        and(
          eq(schema.customerFinancialObligations.tenantId, tenantId),
          eq(schema.customerFinancialObligations.id, obligationId),
          eq(schema.customerFinancialObligations.financialProfileId, financialProfileId)
        )
      )
      .returning();
    return rows.length > 0 ? toObligation(rows[0]) : null;
  },

  async updateObligationWithVersionCheck(
    tenantId: string,
    obligationId: string,
    financialProfileId: string,
    expectedVersion: number,
    patch: Partial<typeof schema.customerFinancialObligations.$inferInsert>,
    executor: any = db
  ): Promise<CustomerFinancialObligation | null> {
    const rows = await executor
      .update(schema.customerFinancialObligations)
      .set(patch)
      .where(
        and(
          eq(schema.customerFinancialObligations.tenantId, tenantId),
          eq(schema.customerFinancialObligations.id, obligationId),
          eq(schema.customerFinancialObligations.financialProfileId, financialProfileId),
          eq(schema.customerFinancialObligations.version, expectedVersion)
        )
      )
      .returning();
    return rows.length > 0 ? toObligation(rows[0]) : null;
  },

  // -------------------------------------------------------------------------
  // Vehicle Relationships
  // -------------------------------------------------------------------------
  async listVehicleRelationshipsByProfileId(
    tenantId: string,
    financialProfileId: string,
    options: { activeOnly?: boolean } = { activeOnly: true },
    executor: any = db
  ): Promise<CustomerVehicleRelationship[]> {
    const conditions = [
      eq(schema.customerVehicleRelationships.tenantId, tenantId),
      eq(schema.customerVehicleRelationships.financialProfileId, financialProfileId),
    ];
    if (options.activeOnly !== false) {
      conditions.push(eq(schema.customerVehicleRelationships.active, true));
    }
    const rows = await executor
      .select()
      .from(schema.customerVehicleRelationships)
      .where(and(...conditions))
      .orderBy(asc(schema.customerVehicleRelationships.createdAt));
    return rows.map(toVehicleRelationship);
  },

  async listVehicleRelationshipsByEnquiryId(
    tenantId: string,
    enquiryId: string,
    executor: any = db
  ): Promise<CustomerVehicleRelationship[]> {
    const rows = await executor
      .select()
      .from(schema.customerVehicleRelationships)
      .where(
        and(
          eq(schema.customerVehicleRelationships.tenantId, tenantId),
          eq(schema.customerVehicleRelationships.enquiryId, enquiryId),
          eq(schema.customerVehicleRelationships.active, true)
        )
      )
      .orderBy(asc(schema.customerVehicleRelationships.createdAt));
    return rows.map(toVehicleRelationship);
  },

  async insertVehicleRelationship(
    values: typeof schema.customerVehicleRelationships.$inferInsert,
    executor: any = db
  ): Promise<CustomerVehicleRelationship> {
    const [row] = await executor
      .insert(schema.customerVehicleRelationships)
      .values(values)
      .returning();
    return toVehicleRelationship(row);
  },

  async updateVehicleRelationship(
    tenantId: string,
    vehicleId: string,
    financialProfileId: string,
    patch: Partial<typeof schema.customerVehicleRelationships.$inferInsert>,
    executor: any = db
  ): Promise<CustomerVehicleRelationship | null> {
    const rows = await executor
      .update(schema.customerVehicleRelationships)
      .set(patch)
      .where(
        and(
          eq(schema.customerVehicleRelationships.tenantId, tenantId),
          eq(schema.customerVehicleRelationships.id, vehicleId),
          eq(schema.customerVehicleRelationships.financialProfileId, financialProfileId)
        )
      )
      .returning();
    return rows.length > 0 ? toVehicleRelationship(rows[0]) : null;
  },

  // -------------------------------------------------------------------------
  // Profile Totals & Immutable Revisions
  // -------------------------------------------------------------------------
  async recomputeAndPersistProfileTotals(
    tenantId: string,
    financialProfileId: string,
    updatedBy: string,
    executor: any = db,
    options: { invalidateVerification?: boolean; bumpVersion?: boolean } = {}
  ): Promise<{
    monthlyNetIncomeMinor: number;
    monthlyExistingObligationsMinor: number;
    profileVersion: number;
    verificationStatus: CustomerFinancialProfile['verificationStatus'];
    verificationInvalidated: boolean;
    activeIncomeCount: number;
    obligationAggregate: CustomerObligationAggregateSummary;
  }> {
    const profile = await this.findProfileById(
      tenantId,
      financialProfileId,
      { forUpdate: true },
      executor
    );
    if (!profile) {
      throw new AppError('NOT_FOUND', 404, 'Customer financial profile not found');
    }

    const [incomes, allObligations] = await Promise.all([
      this.listIncomeEmploymentByProfileId(
        tenantId,
        financialProfileId,
        { activeOnly: true },
        executor
      ),
      this.listObligationsByProfileId(
        tenantId,
        financialProfileId,
        { activeOnly: false },
        executor
      ),
    ]);

    for (const income of incomes) {
      if (income.currency !== profile.currency) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Cannot aggregate income records with mismatched currencies'
        );
      }
    }

    // Aggregate ONLY active records with known net monthly income.
    // Never include inactive records, unknown income, gross income, or business annual turnover.
    const knownActiveNetIncomes = incomes
      .filter((i) => i.active && i.incomeKnown && i.netMonthlyIncomeMinor !== null)
      .map((i) => i.netMonthlyIncomeMinor as number);

    const monthlyNetIncomeMinor = sumExactMinorUnits(
      knownActiveNetIncomes,
      'monthlyNetIncomeMinor'
    );
    const obligationAggregate = computeObligationAggregate(allObligations, profile.currency);
    const monthlyExistingObligationsMinor = obligationAggregate.knownActiveMonthlyObligationsMinor;

    const verificationInvalidated =
      Boolean(options.invalidateVerification) && profile.verificationStatus === 'customer_confirmed';
    const nextVerificationStatus = verificationInvalidated
      ? 'unverified'
      : profile.verificationStatus;
    const nextVersion = options.bumpVersion ? profile.version + 1 : profile.version;

    await executor
      .update(schema.customerFinancialProfiles)
      .set({
        monthlyNetIncomeMinor,
        monthlyExistingObligationsMinor,
        verificationStatus: nextVerificationStatus,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
        updatedBy,
      })
      .where(
        and(
          eq(schema.customerFinancialProfiles.tenantId, tenantId),
          eq(schema.customerFinancialProfiles.id, financialProfileId)
        )
      );

    return {
      monthlyNetIncomeMinor,
      monthlyExistingObligationsMinor,
      profileVersion: nextVersion,
      verificationStatus: nextVerificationStatus,
      verificationInvalidated,
      activeIncomeCount: incomes.length,
      obligationAggregate,
    };
  },

  /**
   * Lists a bounded keyset-paginated slice of profile keys for tenant-wide reconciliation
   * in deterministic `(created_at ASC, id ASC)` order. Fetches `batchSize + 1` rows so
   * callers know accurately whether more batches remain.
   */
  async listProfileKeysForReconciliationBatch(
    tenantId: string,
    options: {
      batchSize: number;
      cursor?: ObligationReconciliationCursorPayload | null;
    },
    executor: any = db
  ): Promise<{
    items: Array<{ id: string; createdAt: string }>;
    hasMore: boolean;
  }> {
    const batchSize = options.batchSize;
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) {
      throw new AppError('VALIDATION_ERROR', 400, 'Reconciliation batchSize must be an integer between 1 and 500');
    }

    const cursor = options.cursor ?? null;
    const whereClause = cursor
      ? and(
          eq(schema.customerFinancialProfiles.tenantId, tenantId),
          or(
            gt(schema.customerFinancialProfiles.createdAt, cursor.createdAt),
            and(
              eq(schema.customerFinancialProfiles.createdAt, cursor.createdAt),
              gt(schema.customerFinancialProfiles.id, cursor.id)
            )
          )
        )
      : eq(schema.customerFinancialProfiles.tenantId, tenantId);

    const rows = await executor
      .select({
        id: schema.customerFinancialProfiles.id,
        createdAt: schema.customerFinancialProfiles.createdAt,
      })
      .from(schema.customerFinancialProfiles)
      .where(whereClause)
      .orderBy(asc(schema.customerFinancialProfiles.createdAt), asc(schema.customerFinancialProfiles.id))
      .limit(batchSize + 1);

    const hasMore = rows.length > batchSize;
    const items = hasMore ? rows.slice(0, batchSize) : rows;
    return { items, hasMore };
  },

  /**
   * Idempotently reconciles a single financial profile's persisted
   * `monthly_existing_obligations_minor` against corrected active obligation aggregation.
   *
   * Security & integrity invariants:
   * - Requires an unforgeable `VerifiedReconciliationAuthority` verified from DB records.
   * - Runs strictly within the caller's tenant-scoped RLS executor (never bypasses RLS).
   * - Only automatically mutates editable `'draft'` profiles. Finalized (`'active'`) and
   *   `'archived'` profiles are NEVER automatically modified; inconsistent non-draft profiles
   *   are flagged for authorized manual review.
   * - Never mutates immutable `customer_financial_profile_revisions` snapshots.
   * - Verifies `.returning({ id })` row count on optimistic version UPDATE; zero-row updates
   *   are reported as `concurrent_modification` failure rather than silent success.
   * - Writes critical audit events inside the SAME database transaction as the profile update
   *   so an audit failure atomically rolls back the financial mutation.
   * - Classifies currency mismatch, arithmetic overflow, and invalid monetary values distinctly.
   */
  async reconcileProfileObligationAggregate(
    tenantId: string,
    financialProfileId: string,
    authority: VerifiedReconciliationAuthority,
    executor: any = db,
    options: {
      dryRun?: boolean;
      auditLogger?: Pick<typeof auditService, 'logCritical'>;
    } = {}
  ): Promise<ObligationReconciliationProfileResult | null> {
    assertVerifiedReconciliationAuthority(authority, tenantId);
    if (!isCurrentTenantTransaction(tenantId, authority.actorUserId, executor)) {
      throw new AppError('AUTHORIZATION_ERROR', 403, 'Reconciliation requires an active tenant transaction');
    }
    authority = await verifyReconciliationAuthority(tenantId, authority.actorUserId, { requestId: authority.securityContext.requestId });

    const dryRun = options.dryRun !== false;
    const auditLogger = options.auditLogger ?? auditService;
    const actorUserId = authority.actorUserId;

    let profile: CustomerFinancialProfile | null;
    try {
      profile = await this.findProfileById(
        tenantId,
        financialProfileId,
        { forUpdate: !dryRun },
        executor
      );
    } catch (err) {
      if (err instanceof ObligationAggregationError) {
        return {
          financialProfileId,
          leadId: '',
          profileStatus: 'draft',
          currency: 'INR',
          changed: false,
          skipped: false,
          skipReason: null,
          failed: true,
          errorCode: err.reconciliationCode,
          dryRun,
          previousMonthlyExistingObligationsMinor: 0,
          nextMonthlyExistingObligationsMinor: 0,
          previousProfileVersion: 0,
          nextProfileVersion: 0,
          previousVerificationStatus: 'unverified',
          nextVerificationStatus: 'unverified',
          verificationInvalidated: false,
          manualReviewRequired: true,
          reviewReasons: [err.reconciliationCode],
          aggregate: null,
        };
      }
      throw err;
    }

    if (!profile) {
      return null;
    }

    const reviewReasons: ObligationReconciliationReviewReason[] = [];
    const buildFailedResult = (
      errorCode: ObligationReconciliationErrorCode,
      extraReason?: ObligationReconciliationReviewReason
    ): ObligationReconciliationProfileResult => {
      if (extraReason && !reviewReasons.includes(extraReason)) {
        reviewReasons.push(extraReason);
      }
      return {
        financialProfileId: profile.id,
        leadId: profile.leadId,
        profileStatus: profile.profileStatus,
        currency: profile.currency,
        changed: false,
        skipped: false,
        skipReason: null,
        failed: true,
        errorCode,
        dryRun,
        previousMonthlyExistingObligationsMinor: profile.monthlyExistingObligationsMinor,
        nextMonthlyExistingObligationsMinor: profile.monthlyExistingObligationsMinor,
        previousProfileVersion: profile.version,
        nextProfileVersion: profile.version,
        previousVerificationStatus: profile.verificationStatus,
        nextVerificationStatus: profile.verificationStatus,
        verificationInvalidated: false,
        manualReviewRequired: true,
        reviewReasons,
        aggregate: null,
      };
    };

    let allObligations: CustomerFinancialObligation[];
    try {
      allObligations = await this.listObligationsByProfileId(
        tenantId,
        financialProfileId,
        { activeOnly: false },
        executor
      );
    } catch (err) {
      if (err instanceof ObligationAggregationError) {
        return buildFailedResult(err.reconciliationCode, err.reconciliationCode);
      }
      throw err;
    }

    const hasConsistencyReview = allObligations.some(
      (o) =>
        o.active &&
        ((o.outstandingPrincipalMinor !== null &&
          o.originalSanctionedAmountMinor !== null &&
          o.outstandingPrincipalMinor > o.originalSanctionedAmountMinor) ||
          (o.borrowerRelationship === 'primary_borrower' &&
            o.monthlyEmiMinor !== null &&
            o.customerAttributableMonthlyMinor !== null &&
            o.customerAttributableMonthlyMinor < o.monthlyEmiMinor) ||
          (o.isSettled && o.lifecycleStatus === 'active'))
    );
    if (hasConsistencyReview) {
      reviewReasons.push('consistency_review_required');
    }

    let obligationAggregate: CustomerObligationAggregateSummary;
    try {
      obligationAggregate = computeObligationAggregate(allObligations, profile.currency);
    } catch (err) {
      if (err instanceof ObligationAggregationError) {
        return buildFailedResult(err.reconciliationCode, err.reconciliationCode);
      }
      throw err;
    }

    if (obligationAggregate.unknownRepaymentCount > 0) {
      reviewReasons.push('incomplete_obligations');
    }
    if (obligationAggregate.unresolvedSpecialStatusCount > 0) {
      reviewReasons.push('unresolved_special_status');
    }

    const nextTotalMinor = obligationAggregate.knownActiveMonthlyObligationsMinor;
    const totalDiffers = profile.monthlyExistingObligationsMinor !== nextTotalMinor;

    // Enforce canonical financial profile lifecycle:
    // Only 'draft' working profiles are eligible for automatic reconciliation writes.
    // Finalized ('active') and 'archived' profiles are NEVER auto-mutated; inconsistent totals
    // are flagged for authorized manual review.
    if (profile.profileStatus !== 'draft') {
      const skipReason: ObligationReconciliationSkipReason =
        profile.profileStatus === 'archived' ? 'archived_profile' : 'active_profile';
      if (totalDiffers) {
        reviewReasons.push(
          profile.profileStatus === 'archived'
            ? 'archived_profile_inconsistent'
            : 'active_profile_inconsistent'
        );
      }
      return {
        financialProfileId: profile.id,
        leadId: profile.leadId,
        profileStatus: profile.profileStatus,
        currency: profile.currency,
        changed: false,
        skipped: true,
        skipReason,
        failed: false,
        errorCode: null,
        dryRun,
        previousMonthlyExistingObligationsMinor: profile.monthlyExistingObligationsMinor,
        nextMonthlyExistingObligationsMinor: profile.monthlyExistingObligationsMinor,
        previousProfileVersion: profile.version,
        nextProfileVersion: profile.version,
        previousVerificationStatus: profile.verificationStatus,
        nextVerificationStatus: profile.verificationStatus,
        verificationInvalidated: false,
        manualReviewRequired: reviewReasons.length > 0,
        reviewReasons,
        aggregate: obligationAggregate,
      };
    }

    const changed = totalDiffers;
    const verificationInvalidated =
      changed && profile.verificationStatus === 'customer_confirmed';
    const nextVerificationStatus = verificationInvalidated
      ? 'unverified'
      : profile.verificationStatus;
    const nextVersion = changed ? profile.version + 1 : profile.version;

    if (changed && !dryRun) {
      const updatedRows = await executor
        .update(schema.customerFinancialProfiles)
        .set({
          monthlyExistingObligationsMinor: nextTotalMinor,
          verificationStatus: nextVerificationStatus,
          version: nextVersion,
          updatedAt: new Date().toISOString(),
          updatedBy: actorUserId,
        })
        .where(
          and(
            eq(schema.customerFinancialProfiles.tenantId, tenantId),
            eq(schema.customerFinancialProfiles.id, financialProfileId),
            eq(schema.customerFinancialProfiles.profileStatus, 'draft'),
            eq(schema.customerFinancialProfiles.version, profile.version)
          )
        )
        .returning({ id: schema.customerFinancialProfiles.id });

      if (updatedRows.length !== 1) {
        return buildFailedResult('concurrent_modification', 'concurrent_modification');
      }

      {
        await auditLogger.logCritical({
          eventType: AuditEvents.FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED,
          outcome: AuditOutcomes.SUCCESS,
          securityContext: authority.securityContext,
          resourceType: 'CustomerFinancialProfile',
          resourceId: profile.id,
          action: 'reconcile_financial_obligations',
          metadata: {
            financialProfileId: profile.id,
            reconciliationRun: true,
            activeObligationCount: obligationAggregate.activeObligationCount,
            totalObligationCount: obligationAggregate.totalObligationCount,
            knownRepaymentCount: obligationAggregate.knownRepaymentCount,
            unknownRepaymentCount: obligationAggregate.unknownRepaymentCount,
            plannedForeclosureCount: obligationAggregate.plannedForeclosureCount,
            completenessStatus: obligationAggregate.completenessStatus,
            profileVersion: nextVersion,
          },
          tx: executor,
        });

        if (verificationInvalidated) {
          await auditLogger.logCritical({
            eventType: AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
            outcome: AuditOutcomes.SUCCESS,
            securityContext: authority.securityContext,
            resourceType: 'CustomerFinancialProfile',
            resourceId: profile.id,
            action: 'reconcile_financial_obligations',
            metadata: {
              financialProfileId: profile.id,
              reconciliationRun: true,
              previousVerificationStatus: profile.verificationStatus,
              nextVerificationStatus,
            },
            tx: executor,
          });
        }
      }
    }

    return {
      financialProfileId: profile.id,
      leadId: profile.leadId,
      profileStatus: profile.profileStatus,
      currency: profile.currency,
      changed,
      skipped: false,
      skipReason: null,
      failed: false,
      errorCode: null,
      dryRun,
      previousMonthlyExistingObligationsMinor: profile.monthlyExistingObligationsMinor,
      nextMonthlyExistingObligationsMinor: nextTotalMinor,
      previousProfileVersion: profile.version,
      nextProfileVersion: dryRun ? profile.version : nextVersion,
      previousVerificationStatus: profile.verificationStatus,
      nextVerificationStatus: dryRun ? profile.verificationStatus : nextVerificationStatus,
      verificationInvalidated,
      manualReviewRequired: reviewReasons.length > 0,
      reviewReasons,
      aggregate: obligationAggregate,
    };
  },

  /**
   * Reconciles a single keyset-paginated batch of financial profiles within an active
   * tenant-scoped RLS executor. For multi-batch tenant-wide execution with per-profile
   * atomic transaction boundaries, use `financialObligationReconciliationService`.
   */
  async reconcileTenantObligationAggregates(
    tenantId: string,
    authority: VerifiedReconciliationAuthority,
    executor: any = db,
    options: {
      dryRun?: boolean;
      batchSize?: number;
      cursor?: ObligationReconciliationCursorPayload | null;
      encodeCursor?: (payload: ObligationReconciliationCursorPayload) => string;
      includeResults?: boolean;
      auditLogger?: Pick<typeof auditService, 'logCritical'>;
    } = {}
  ): Promise<ObligationReconciliationSummary> {
    assertVerifiedReconciliationAuthority(authority, tenantId);
    if (!isCurrentTenantTransaction(tenantId, authority.actorUserId, executor)) {
      throw new AppError('AUTHORIZATION_ERROR', 403, 'Reconciliation requires an active tenant transaction');
    }
    authority = await verifyReconciliationAuthority(tenantId, authority.actorUserId, { requestId: authority.securityContext.requestId });

    const dryRun = options.dryRun !== false;
    const batchSize = options.batchSize ?? 100;
    const includeResults = options.includeResults !== false;

    const { items, hasMore } = await this.listProfileKeysForReconciliationBatch(
      tenantId,
      { batchSize, cursor: options.cursor ?? null },
      executor
    );

    const results: ObligationReconciliationProfileResult[] = [];
    const changedProfiles: ObligationReconciliationChangedProfileMeta[] = [];
    const manualReviewProfiles: ObligationReconciliationManualReviewMeta[] = [];
    const failedProfiles: ObligationReconciliationFailedProfileMeta[] = [];
    let scannedCount = 0;
    let reconciledCount = 0;
    let unchangedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let verificationInvalidatedCount = 0;
    let manualReviewCount = 0;
    let lastProcessed: { id: string; createdAt: string } | null = null;

    for (const row of items) {
      lastProcessed = row;
      const result = await this.reconcileProfileObligationAggregate(
        tenantId,
        row.id,
        authority,
        executor,
        {
          dryRun,
          auditLogger: options.auditLogger,
        }
      );
      if (!result) continue;
      scannedCount += 1;
      if (includeResults) {
        results.push(result);
      }
      if (result.failed) {
        failedCount += 1;
        failedProfiles.push({
          financialProfileId: result.financialProfileId,
          errorCode: result.errorCode ?? 'database_failure',
        });
      } else if (result.skipped) {
        skippedCount += 1;
      } else if (result.changed) {
        reconciledCount += 1;
        changedProfiles.push({
          financialProfileId: result.financialProfileId,
          previousProfileVersion: result.previousProfileVersion,
          nextProfileVersion: result.nextProfileVersion,
          verificationInvalidated: result.verificationInvalidated,
        });
      } else {
        unchangedCount += 1;
      }
      if (result.verificationInvalidated) {
        verificationInvalidatedCount += 1;
      }
      if (result.manualReviewRequired) {
        manualReviewCount += 1;
        manualReviewProfiles.push({
          financialProfileId: result.financialProfileId,
          profileStatus: result.profileStatus,
          reviewReasons: result.reviewReasons,
        });
      }
    }

    const nextCursor =
      hasMore && lastProcessed && options.encodeCursor
        ? options.encodeCursor({ v: 1, createdAt: lastProcessed.createdAt, id: lastProcessed.id })
        : null;

    return {
      tenantId,
      dryRun,
      scannedCount,
      reconciledCount,
      unchangedCount,
      skippedCount,
      failedCount,
      verificationInvalidatedCount,
      manualReviewCount,
      batchesProcessed: items.length > 0 ? 1 : 0,
      batchSize,
      nextCursor,
      completed: !hasMore,
      changedProfiles,
      manualReviewProfiles,
      failedProfiles,
      summaryTruncated: false,
      ...(includeResults ? { results } : {}),
    };
  },

  async listRevisions(
    tenantId: string,
    financialProfileId: string,
    executor: any = db
  ): Promise<CustomerFinancialProfileRevision[]> {
    const rows = await executor
      .select()
      .from(schema.customerFinancialProfileRevisions)
      .where(
        and(
          eq(schema.customerFinancialProfileRevisions.tenantId, tenantId),
          eq(schema.customerFinancialProfileRevisions.financialProfileId, financialProfileId)
        )
      )
      .orderBy(desc(schema.customerFinancialProfileRevisions.revisionNumber));
    return rows.map(toProfileRevision);
  },

  async findRevisionByNumber(
    tenantId: string,
    financialProfileId: string,
    revisionNumber: number,
    executor: any = db
  ): Promise<CustomerFinancialProfileRevision | null> {
    const rows = await executor
      .select()
      .from(schema.customerFinancialProfileRevisions)
      .where(
        and(
          eq(schema.customerFinancialProfileRevisions.tenantId, tenantId),
          eq(schema.customerFinancialProfileRevisions.financialProfileId, financialProfileId),
          eq(schema.customerFinancialProfileRevisions.revisionNumber, revisionNumber)
        )
      )
      .limit(1);
    return rows.length > 0 ? toProfileRevision(rows[0]) : null;
  },

  async captureImmutableRevision(
    tenantId: string,
    financialProfileId: string,
    changeSummary: string,
    createdBy: string,
    executor: any = db
  ): Promise<CustomerFinancialProfileRevision> {
    const profile = await this.findProfileById(tenantId, financialProfileId, { forUpdate: true }, executor);
    if (!profile) {
      throw new AppError('NOT_FOUND', 404, 'Customer financial profile not found');
    }

    const [enquiries, incomeEmployment, obligations, vehicles, existingRevisions] = await Promise.all([
      this.listEnquiriesByProfileId(tenantId, financialProfileId, executor),
      this.listIncomeEmploymentByProfileId(tenantId, financialProfileId, { activeOnly: true }, executor),
      this.listObligationsByProfileId(tenantId, financialProfileId, { activeOnly: true }, executor),
      this.listVehicleRelationshipsByProfileId(tenantId, financialProfileId, { activeOnly: true }, executor),
      executor
        .select({
          maxRev: sql<number>`coalesce(max(${schema.customerFinancialProfileRevisions.revisionNumber}), 0)::int`,
        })
        .from(schema.customerFinancialProfileRevisions)
        .where(
          and(
            eq(schema.customerFinancialProfileRevisions.tenantId, tenantId),
            eq(schema.customerFinancialProfileRevisions.financialProfileId, financialProfileId)
          )
        ),
    ]);

    const nextRevisionNumber = Number(existingRevisions[0]?.maxRev ?? 0) + 1;
    const revisionId = `cfprev_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const now = new Date().toISOString();

    const { currentRevisionId: _omitted, ...profileSnapshotBase } = profile;
    const snapshot: CustomerFinancialProfileRevisionSnapshot = {
      profile: {
        ...profileSnapshotBase,
        currentRevisionNumber: nextRevisionNumber,
      },
      enquiries,
      incomeEmployment,
      obligations,
      vehicles,
    };

    const [inserted] = await executor
      .insert(schema.customerFinancialProfileRevisions)
      .values({
        id: revisionId,
        tenantId,
        financialProfileId,
        leadId: profile.leadId,
        revisionNumber: nextRevisionNumber,
        changeSummary,
        currency: profile.currency,
        monthlyNetIncomeMinor: profile.monthlyNetIncomeMinor,
        monthlyExistingObligationsMinor: profile.monthlyExistingObligationsMinor,
        snapshot,
        createdAt: now,
        createdBy,
      })
      .returning();

    await executor
      .update(schema.customerFinancialProfiles)
      .set({
        currentRevisionNumber: nextRevisionNumber,
        currentRevisionId: revisionId,
        updatedAt: now,
        updatedBy: createdBy,
      })
      .where(
        and(
          eq(schema.customerFinancialProfiles.tenantId, tenantId),
          eq(schema.customerFinancialProfiles.id, financialProfileId)
        )
      );

    return toProfileRevision(inserted);
  },

  async getHydratedProfileByLeadId(
    tenantId: string,
    leadId: string,
    executor: any = db
  ): Promise<HydratedCustomerFinancialProfile | null> {
    const profile = await this.findProfileByLeadId(tenantId, leadId, {}, executor);
    if (!profile) return null;

    const [enquiries, incomeEmployment, obligations, vehicles, revCountRows] = await Promise.all([
      this.listEnquiriesByProfileId(tenantId, profile.id, executor),
      this.listIncomeEmploymentByProfileId(tenantId, profile.id, { activeOnly: true }, executor),
      this.listObligationsByProfileId(tenantId, profile.id, { activeOnly: true }, executor),
      this.listVehicleRelationshipsByProfileId(tenantId, profile.id, { activeOnly: true }, executor),
      executor
        .select({ count: sql<number>`count(*)::int` })
        .from(schema.customerFinancialProfileRevisions)
        .where(
          and(
            eq(schema.customerFinancialProfileRevisions.tenantId, tenantId),
            eq(schema.customerFinancialProfileRevisions.financialProfileId, profile.id)
          )
        ),
    ]);

    return {
      profile,
      enquiries,
      incomeEmployment,
      obligations,
      vehicles,
      revisionCount: Number(revCountRows[0]?.count ?? 0),
    };
  },
};
