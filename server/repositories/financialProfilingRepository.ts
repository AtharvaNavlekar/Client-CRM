import crypto from 'crypto';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { db } from '../db/client';
import * as schema from '../db/schema';
import { AppError } from '../middleware/errorHandler';
import { MAX_LOAN_AMOUNT_MINOR } from '../security/loanProductValidation';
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
  CustomerResidenceType,
  CustomerVehicleRelationship,
  FinancialObligationType,
  HydratedCustomerFinancialProfile,
  IncomeProofAvailability,
  LoanCustomerCategory,
  VehicleCondition,
  VehicleRelationshipType,
} from '../../src/types';

function toExactMinorUnits(value: unknown, field: string): number {
  let bi: bigint;
  if (typeof value === 'bigint') {
    bi = value;
  } else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new AppError('DATABASE_ERROR', 500, `Unsafe numeric precision encountered for ${field}`);
    }
    bi = BigInt(value);
  } else if (typeof value === 'string' && /^\d+$/.test(value)) {
    bi = BigInt(value);
  } else {
    throw new AppError('DATABASE_ERROR', 500, `Invalid exact integer representation for ${field}`);
  }
  if (bi < 0n || bi > BigInt(MAX_LOAN_AMOUNT_MINOR)) {
    throw new AppError('DATABASE_ERROR', 500, `Monetary value out of exact safe bounds for ${field}`);
  }
  const num = Number(bi);
  if (!Number.isSafeInteger(num)) {
    throw new AppError('DATABASE_ERROR', 500, `Unsafe integer conversion for ${field}`);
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
      throw new AppError('VALIDATION_ERROR', 400, `Aggregate ${field} exceeds supported monetary bounds`);
    }
  }
  return Number(total);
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
    obligationType: row.obligationType as FinancialObligationType,
    lenderName: row.lenderName ?? null,
    currency: row.currency,
    monthlyEmiMinor: toExactMinorUnits(row.monthlyEmiMinor, 'monthlyEmiMinor'),
    outstandingPrincipalMinor: toNullableExactMinorUnits(
      row.outstandingPrincipalMinor,
      'outstandingPrincipalMinor'
    ),
    remainingTenureMonths: row.remainingTenureMonths ?? null,
    toBeForeclosed: row.toBeForeclosed,
    active: row.active,
    notes: row.notes ?? null,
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
    options: { activeOnly?: boolean } = { activeOnly: true },
    executor: any = db
  ): Promise<CustomerFinancialObligation[]> {
    const conditions = [
      eq(schema.customerFinancialObligations.tenantId, tenantId),
      eq(schema.customerFinancialObligations.financialProfileId, financialProfileId),
    ];
    if (options.activeOnly !== false) {
      conditions.push(eq(schema.customerFinancialObligations.active, true));
    }
    const rows = await executor
      .select()
      .from(schema.customerFinancialObligations)
      .where(and(...conditions))
      .orderBy(asc(schema.customerFinancialObligations.createdAt));
    return rows.map(toObligation);
  },

  async insertObligation(
    values: typeof schema.customerFinancialObligations.$inferInsert,
    executor: any = db
  ): Promise<CustomerFinancialObligation> {
    const [row] = await executor
      .insert(schema.customerFinancialObligations)
      .values(values)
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

    const [incomes, obligations] = await Promise.all([
      this.listIncomeEmploymentByProfileId(
        tenantId,
        financialProfileId,
        { activeOnly: true },
        executor
      ),
      this.listObligationsByProfileId(tenantId, financialProfileId, { activeOnly: true }, executor),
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
    const monthlyExistingObligationsMinor = sumExactMinorUnits(
      obligations.filter((o) => !o.toBeForeclosed).map((o) => o.monthlyEmiMinor),
      'monthlyExistingObligationsMinor'
    );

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
