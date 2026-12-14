import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';

// Use an isolated temporary PGlite directory so tests never mutate development data
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-crm-002-b01-'));
process.env.USE_EMBEDDED_POSTGRES = 'true';
process.env.PGLITE_DATA_DIR = tempDir;

import {
  activateEmbeddedPostgres,
  closeDatabaseConnections,
  db,
  withTenantTransaction,
} from '../server/db/client';
import { runMigrations } from '../server/db/migrate';
import { provisionDevelopmentData } from '../server/db/provisionDev';
import * as schema from '../server/db/schema';
import {
  financialProfilingRepository,
  sumExactMinorUnits,
} from '../server/repositories/financialProfilingRepository';
import {
  encodeReconciliationCursor,
  verifyReconciliationAuthority,
} from '../server/services/financialObligationReconciliationService';
import { loanProductRepository } from '../server/repositories/loanProductRepository';
import {
  assertCanEditCustomerFinancialProfile,
  assertCanViewCustomerFinancialProfile,
  canBindLoanProductToEnquiry,
  canEditCustomerFinancialProfile,
  canViewCustomerFinancialProfile,
  hasCommercialFinancialProfileAccess,
} from '../server/security/financialProfilingAuth';
import {
  assertNoProhibitedFinancialFields,
  validateCreateFinancialObligationInput,
  validateCreateFinancialProfileInput,
  validateCreateIncomeEmploymentInput,
  validateCreateLoanEnquiryInput,
  validateCreateVehicleRelationshipInput,
  validateMinorUnits,
  validateUpdateFinancialProfileInput,
} from '../server/security/financialProfilingValidation';
import type { SecurityContext } from '../src/types';

const NEW_TABLES = [
  'customer_financial_profiles',
  'customer_loan_enquiries',
  'customer_income_employment',
  'customer_financial_obligations',
  'customer_vehicle_relationships',
  'customer_financial_profile_revisions',
] as const;

let apexLeadA: typeof schema.leads.$inferSelect;
let apexLeadB: typeof schema.leads.$inferSelect;
let zenithLead: typeof schema.leads.$inferSelect;
let apexOwner: typeof schema.users.$inferSelect;
let apexTelecaller: typeof schema.users.$inferSelect;
let apexTl: typeof schema.users.$inferSelect;
let apexTlHead: typeof schema.users.$inferSelect;
let apexCto: typeof schema.users.$inferSelect;
let apexIt: typeof schema.users.$inferSelect;
let zenithOwner: typeof schema.users.$inferSelect;
let apexProductAId = '';
let apexRevisionAId = '';
let apexProductBId = '';
let apexRevisionBId = '';

before(async () => {
  await activateEmbeddedPostgres();
  await runMigrations();
  await provisionDevelopmentData();

  const allLeads = await db.select().from(schema.leads);
  const allUsers = await db.select().from(schema.users);

  apexOwner = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'owner')!;
  apexTelecaller = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'telecaller')!;
  apexTl = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'tl')!;
  apexTlHead = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'tl_head')!;
  apexCto = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'cto')!;
  apexIt = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'it')!;
  zenithOwner = allUsers.find((u) => u.tenantId === 'tenant-zenith' && u.role === 'owner')!;

  assert.ok(apexOwner && apexTelecaller && apexTl && apexTlHead && apexCto && apexIt && zenithOwner);

  const apexLeads = allLeads.filter((l) => l.tenantId === 'tenant-apex');
  apexLeadA = apexLeads[0]!;
  apexLeadB = apexLeads[1]!;
  zenithLead = allLeads.find((l) => l.tenantId === 'tenant-zenith')!;
  assert.ok(apexLeadA && apexLeadB && zenithLead);

  // Create two synthetic loan products + policy revisions under tenant-apex
  const now = new Date().toISOString();
  apexProductAId = `lp_b01_a_${randomUUID().slice(0, 8)}`;
  apexRevisionAId = `lprev_b01_a_${randomUUID().slice(0, 8)}`;
  apexProductBId = `lp_b01_b_${randomUUID().slice(0, 8)}`;
  apexRevisionBId = `lprev_b01_b_${randomUUID().slice(0, 8)}`;

  await loanProductRepository.insertProduct({
    id: apexProductAId,
    tenantId: 'tenant-apex',
    code: `CAR_NEW_${randomUUID().slice(0, 6).toUpperCase()}`,
    name: 'Synthetic New Car Loan',
    category: 'car_loan',
    description: 'Synthetic product for B01 verification',
    status: 'active',
    currency: 'INR',
    minAmountMinor: 10_000_000,
    maxAmountMinor: 500_000_000,
    minTenureMonths: 12,
    maxTenureMonths: 84,
    interestRateType: 'reducing_balance',
    applicableCustomerCategories: ['salaried', 'self_employed_professional'],
    currentRevisionNumber: 1,
    currentRevisionId: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: apexOwner.id,
    updatedBy: apexOwner.id,
  });

  await loanProductRepository.insertRevision({
    id: apexRevisionAId,
    tenantId: 'tenant-apex',
    productId: apexProductAId,
    revisionNumber: 1,
    status: 'active',
    changeSummary: 'Initial synthetic policy revision A',
    currency: 'INR',
    minAmountMinor: 10_000_000,
    maxAmountMinor: 500_000_000,
    minTenureMonths: 12,
    maxTenureMonths: 84,
    interestRateType: 'reducing_balance',
    applicableCustomerCategories: ['salaried', 'self_employed_professional'],
    createdAt: now,
    createdBy: apexOwner.id,
  });

  await loanProductRepository.insertProduct({
    id: apexProductBId,
    tenantId: 'tenant-apex',
    code: `CAR_USED_${randomUUID().slice(0, 6).toUpperCase()}`,
    name: 'Synthetic Used Car Loan',
    category: 'used_car_loan',
    description: 'Synthetic inactive product for B01 verification',
    status: 'inactive',
    currency: 'INR',
    minAmountMinor: 5_000_000,
    maxAmountMinor: 250_000_000,
    minTenureMonths: 12,
    maxTenureMonths: 60,
    interestRateType: 'fixed',
    applicableCustomerCategories: ['salaried', 'self_employed_business'],
    currentRevisionNumber: 1,
    currentRevisionId: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    createdBy: apexOwner.id,
    updatedBy: apexOwner.id,
  });

  await loanProductRepository.insertRevision({
    id: apexRevisionBId,
    tenantId: 'tenant-apex',
    productId: apexProductBId,
    revisionNumber: 1,
    status: 'active',
    changeSummary: 'Initial synthetic policy revision B',
    currency: 'INR',
    minAmountMinor: 5_000_000,
    maxAmountMinor: 250_000_000,
    minTenureMonths: 12,
    maxTenureMonths: 60,
    interestRateType: 'fixed',
    applicableCustomerCategories: ['salaried', 'self_employed_business'],
    createdAt: now,
    createdBy: apexOwner.id,
  });
});

after(async () => {
  await closeDatabaseConnections();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('DP-CRM-002-B01: Migration, RLS, Grants, and Runtime Guard Verification', () => {
  test('all 6 customer financial profiling tables exist with RLS enabled and dialpulse_tenant_scope policies', async () => {
    const rlsRows = await db.execute(sql`
      SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname IN (
          'customer_financial_profiles',
          'customer_loan_enquiries',
          'customer_income_employment',
          'customer_financial_obligations',
          'customer_vehicle_relationships',
          'customer_financial_profile_revisions'
        )
      ORDER BY c.relname
    `);
    const rows = (rlsRows as any).rows ?? rlsRows;
    assert.equal(rows.length, 6, 'Expected all 6 financial profiling tables');
    for (const row of rows) {
      assert.equal(row.rls_enabled, true, `Expected RLS enabled on ${row.table_name}`);
    }

    const policyRows = await db.execute(sql`
      SELECT tablename, policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND policyname = 'dialpulse_tenant_scope'
        AND tablename IN (
          'customer_financial_profiles',
          'customer_loan_enquiries',
          'customer_income_employment',
          'customer_financial_obligations',
          'customer_vehicle_relationships',
          'customer_financial_profile_revisions'
        )
    `);
    const policies = (policyRows as any).rows ?? policyRows;
    assert.equal(policies.length, 6, 'Expected dialpulse_tenant_scope RLS policy on all 6 tables');
  });

  test('migration SQL enforces strict least-privilege grants, append-only revisions, and zero KYC/eligibility columns', () => {
    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'server/db/migrations/0009_customer_financial_profiling.sql'),
      'utf8'
    );
    const clientTs = fs.readFileSync(
      path.resolve(process.cwd(), 'server/db/client.ts'),
      'utf8'
    );

    assert.match(migrationSql, /REVOKE ALL ON[\s\S]*FROM PUBLIC, dialpulse_control_runtime;/);
    assert.match(
      migrationSql,
      /GRANT SELECT, INSERT ON "customer_financial_profile_revisions" TO dialpulse_tenant_runtime;/
    );
    assert.doesNotMatch(
      migrationSql,
      /GRANT[^\n;]*(?:UPDATE|DELETE)[^\n;]*customer_financial_profile_revisions/i
    );
    assert.doesNotMatch(migrationSql, /GRANT[^\n;]*DELETE[^\n;]*TO dialpulse_tenant_runtime/i);

    // Ensure no Aadhaar/PAN/KYC or eligibility-decision columns exist in the schema
    for (const forbidden of ['aadhaar', 'aadhar', 'pan_number', 'kyc_document', 'eligibility_decision', 'credit_decision']) {
      assert.equal(
        migrationSql.toLowerCase().includes(forbidden),
        false,
        `Migration must not define forbidden column "${forbidden}"`
      );
    }

    // Verify verifyRuntimeDatabaseRoles covers all 28 protected tables
    assert.match(clientTs, /Number\(row\.protected_count\) !== 28/);
    for (const tbl of NEW_TABLES) {
      assert.ok(clientTs.includes(`'${tbl}'`), `client.ts must guard table ${tbl}`);
    }
  });
});

describe('DP-CRM-002-B01: Referential Integrity, Constraints, and Exact Minor-Unit Precision', () => {
  test('enforces single financial profile per existing customer (lead), cross-tenant FK isolation, and cross-product revision FK safety', async () => {
    const now = new Date().toISOString();
    const profileAId = `cfp_a_${randomUUID().slice(0, 8)}`;

    const createdProfile = await financialProfilingRepository.insertProfile({
      id: profileAId,
      tenantId: 'tenant-apex',
      leadId: apexLeadA.id,
      customerCategory: 'salaried',
      residenceType: 'owned_self',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      ageYears: 34,
      dependentsCount: 2,
      bankingVintageMonths: 72,
      primaryBankName: 'Synthetic National Bank',
      creditScoreBand: '750_plus',
      currency: 'INR',
      monthlyNetIncomeMinor: 0,
      monthlyExistingObligationsMinor: 0,
      profileStatus: 'active',
      currentRevisionNumber: 1,
      currentRevisionId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: apexOwner.id,
      updatedBy: apexOwner.id,
    });
    assert.equal(createdProfile.leadId, apexLeadA.id);

    // 1. Duplicate profile for the same (tenant_id, lead_id) MUST fail
    await assert.rejects(
      financialProfilingRepository.insertProfile({
        id: `cfp_dup_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        leadId: apexLeadA.id,
        customerCategory: 'salaried',
        residenceType: 'rented',
        creditScoreBand: 'unknown',
        currency: 'INR',
        monthlyNetIncomeMinor: 0,
        monthlyExistingObligationsMinor: 0,
        profileStatus: 'draft',
        currentRevisionNumber: 1,
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: apexOwner.id,
        updatedBy: apexOwner.id,
      }),
      'Expected duplicate customer financial profile for same (tenant_id, lead_id) to be rejected'
    );

    // 2. Cross-tenant lead FK MUST fail (tenant-apex profile pointing to tenant-zenith lead)
    await assert.rejects(
      financialProfilingRepository.insertProfile({
        id: `cfp_xtenant_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        leadId: zenithLead.id,
        customerCategory: 'salaried',
        residenceType: 'rented',
        creditScoreBand: 'unknown',
        currency: 'INR',
        monthlyNetIncomeMinor: 0,
        monthlyExistingObligationsMinor: 0,
        profileStatus: 'draft',
        currentRevisionNumber: 1,
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: apexOwner.id,
        updatedBy: apexOwner.id,
      }),
      'Expected cross-tenant lead reference to be rejected by composite FK'
    );

    // 3. Cross-product policy revision mismatch MUST fail (Product A + Revision B)
    await assert.rejects(
      financialProfilingRepository.insertEnquiry({
        id: `cle_badrev_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        leadId: apexLeadA.id,
        financialProfileId: profileAId,
        loanProductId: apexProductAId,
        policyRevisionId: apexRevisionBId,
        enquiryCode: `ENQ-BAD-${randomUUID().slice(0, 6).toUpperCase()}`,
        status: 'draft',
        currency: 'INR',
        requestedAmountMinor: 120_000_000,
        requestedTenureMonths: 60,
        downPaymentMinor: 20_000_000,
        purposeNotes: 'Should fail cross-product revision FK',
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: apexOwner.id,
        updatedBy: apexOwner.id,
      }),
      'Expected mismatched (loan_product_id, policy_revision_id) to be rejected by composite FK'
    );

    // 4. Cross-lead enquiry mismatch MUST fail (Profile A + Lead B)
    await assert.rejects(
      financialProfilingRepository.insertEnquiry({
        id: `cle_badlead_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        leadId: apexLeadB.id,
        financialProfileId: profileAId,
        loanProductId: apexProductAId,
        policyRevisionId: apexRevisionAId,
        enquiryCode: `ENQ-LEAD-${randomUUID().slice(0, 6).toUpperCase()}`,
        status: 'draft',
        currency: 'INR',
        requestedAmountMinor: 120_000_000,
        requestedTenureMonths: 60,
        downPaymentMinor: null,
        purposeNotes: 'Should fail profile-lead composite FK',
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: apexOwner.id,
        updatedBy: apexOwner.id,
      }),
      'Expected enquiry with mismatched (financial_profile_id, lead_id) to be rejected'
    );

    // 5. SQL CHECK constraints: negative minor units & net > gross income MUST fail
    await assert.rejects(
      financialProfilingRepository.insertIncomeEmployment({
        id: `cie_bad_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileAId,
        employmentType: 'salaried',
        employerOrBusinessName: 'Synthetic Corp',
        currency: 'INR',
        grossMonthlyIncomeMinor: 10_000_00,
        netMonthlyIncomeMinor: 12_000_00, // net > gross -> violates CHECK!
        incomeProofAvailability: 'salary_slip_available',
        isPrimary: true,
        active: true,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected net_monthly_income_minor > gross_monthly_income_minor to fail SQL CHECK'
    );

    await assert.rejects(
      financialProfilingRepository.insertObligation({
        id: `cfo_neg_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileAId,
        obligationType: 'auto_loan',
        lenderName: 'Synthetic Lender',
        currency: 'INR',
        monthlyEmiMinor: -100,
        toBeForeclosed: false,
        active: true,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected negative monthly_emi_minor to fail SQL CHECK'
    );

    // 6. Full valid repository lifecycle with exact large minor-unit precision
    const primaryIncome = await financialProfilingRepository.insertIncomeEmployment({
      id: `cie_1_${randomUUID().slice(0, 8)}`,
      tenantId: 'tenant-apex',
      financialProfileId: profileAId,
      employmentType: 'salaried',
      employerOrBusinessName: 'Synthetic Tech Pvt Ltd',
      industrySector: 'Technology',
      designationOrRole: 'Staff Engineer',
      currentTenureMonths: 42,
      totalExperienceMonths: 118,
      currency: 'INR',
      grossMonthlyIncomeMinor: 28_500_075, // ₹2,85,000.75
      netMonthlyIncomeMinor: 21_450_025,   // ₹2,14,500.25
      annualTurnoverMinor: null,
      incomeProofAvailability: 'salary_slip_available',
      isPrimary: true,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    const secondaryIncome = await financialProfilingRepository.insertIncomeEmployment({
      id: `cie_2_${randomUUID().slice(0, 8)}`,
      tenantId: 'tenant-apex',
      financialProfileId: profileAId,
      employmentType: 'rental',
      employerOrBusinessName: 'Synthetic Residential Lease',
      currency: 'INR',
      grossMonthlyIncomeMinor: 3_500_050, // ₹35,000.50
      netMonthlyIncomeMinor: 3_500_050,   // ₹35,000.50
      incomeProofAvailability: 'bank_statement_available',
      isPrimary: false,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    assert.equal(primaryIncome.netMonthlyIncomeMinor, 21_450_025);
    assert.equal(secondaryIncome.netMonthlyIncomeMinor, 3_500_050);

    // Active ongoing EMI + one active obligation marked toBeForeclosed (MUST REMAIN included until actually closed/foreclosed)
    await financialProfilingRepository.insertObligation({
      id: `cfo_1_${randomUUID().slice(0, 8)}`,
      tenantId: 'tenant-apex',
      financialProfileId: profileAId,
      obligationType: 'home_loan',
      lenderName: 'Synthetic Housing Finance',
      currency: 'INR',
      monthlyEmiMinor: 4_825_033, // ₹48,250.33
      outstandingPrincipalMinor: 450_000_000,
      remainingTenureMonths: 144,
      toBeForeclosed: false,
      active: true,
      notes: 'Active housing loan',
      createdAt: now,
      updatedAt: now,
    });

    await financialProfilingRepository.insertObligation({
      id: `cfo_2_${randomUUID().slice(0, 8)}`,
      tenantId: 'tenant-apex',
      financialProfileId: profileAId,
      obligationType: 'auto_loan',
      lenderName: 'Synthetic Auto Finance',
      currency: 'INR',
      monthlyEmiMinor: 1_950_000, // ₹19,500.00 (active, planned to be foreclosed)
      outstandingPrincipalMinor: 12_000_000,
      remainingTenureMonths: 7,
      toBeForeclosed: true,
      active: true,
      notes: 'Closing before new vehicle loan',
      createdAt: now,
      updatedAt: now,
    });

    const totals = await financialProfilingRepository.recomputeAndPersistProfileTotals(
      'tenant-apex',
      profileAId,
      apexOwner.id
    );
    assert.equal(totals.monthlyNetIncomeMinor, 21_450_025 + 3_500_050);
    assert.equal(totals.monthlyExistingObligationsMinor, 4_825_033 + 1_950_000);
    assert.equal(totals.obligationAggregate.plannedForeclosureCount, 1);
    assert.equal(totals.obligationAggregate.plannedForeclosureKnownMonthlyMinor, 1_950_000);

    // Create enquiry bound to valid (product, policy_revision) with large exact paise amount
    const enquiryId = `cle_ok_${randomUUID().slice(0, 8)}`;
    const enquiry = await financialProfilingRepository.insertEnquiry({
      id: enquiryId,
      tenantId: 'tenant-apex',
      leadId: apexLeadA.id,
      financialProfileId: profileAId,
      loanProductId: apexProductAId,
      policyRevisionId: apexRevisionAId,
      enquiryCode: `ENQ-SYN-${randomUUID().slice(0, 6).toUpperCase()}`,
      status: 'profiling',
      currency: 'INR',
      requestedAmountMinor: 1_234_567_897_5, // ₹12,34,56,789.75 exact paise
      requestedTenureMonths: 60,
      downPaymentMinor: 25_000_099,
      purposeNotes: 'Synthetic SUV purchase enquiry',
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: apexOwner.id,
      updatedBy: apexOwner.id,
    });
    assert.equal(enquiry.requestedAmountMinor, 1_234_567_897_5);
    assert.equal(enquiry.downPaymentMinor, 25_000_099);

    // Vehicle relationships: target purchase linked to enquiry + existing vehicle without enquiry
    const targetVehicle = await financialProfilingRepository.insertVehicleRelationship({
      id: `cvr_1_${randomUUID().slice(0, 8)}`,
      tenantId: 'tenant-apex',
      financialProfileId: profileAId,
      enquiryId,
      relationshipType: 'target_purchase',
      vehicleCondition: 'new',
      make: 'Synthetic Motors',
      model: 'Horizon SUV',
      variant: 'ZX AT',
      manufactureYear: 2026,
      registrationStateCode: 'MH',
      odometerKm: 0,
      ownershipCount: 0,
      currency: 'INR',
      exShowroomPriceMinor: 185_000_000,
      onRoadPriceMinor: 214_500_055,
      estimatedMarketValueMinor: null,
      existingHypothecation: false,
      existingLenderName: null,
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    assert.equal(targetVehicle.onRoadPriceMinor, 214_500_055);
    assert.equal(targetVehicle.enquiryId, enquiryId);

    // Cross-profile vehicle-to-enquiry mismatch MUST fail
    const profileBId = `cfp_b_${randomUUID().slice(0, 8)}`;
    await financialProfilingRepository.insertProfile({
      id: profileBId,
      tenantId: 'tenant-apex',
      leadId: apexLeadB.id,
      customerCategory: 'self_employed_business',
      residenceType: 'owned_family',
      creditScoreBand: '700_749',
      currency: 'INR',
      monthlyNetIncomeMinor: 0,
      monthlyExistingObligationsMinor: 0,
      profileStatus: 'draft',
      currentRevisionNumber: 1,
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdBy: apexOwner.id,
      updatedBy: apexOwner.id,
    });

    await assert.rejects(
      financialProfilingRepository.insertVehicleRelationship({
        id: `cvr_cross_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileBId,
        enquiryId, // belongs to profileAId, NOT profileBId!
        relationshipType: 'target_purchase',
        vehicleCondition: 'new',
        make: 'Synthetic Motors',
        model: 'Mismatch',
        currency: 'INR',
        existingHypothecation: false,
        active: true,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected vehicle relationship pointing to another profile enquiry to fail composite FK'
    );

    // Capture immutable revisions 1 and 2 + optimistic concurrency check
    const rev1 = await financialProfilingRepository.captureImmutableRevision(
      'tenant-apex',
      profileAId,
      'Initial verified financial profile snapshot',
      apexOwner.id
    );
    assert.equal(rev1.revisionNumber, 1);
    assert.equal(rev1.snapshot.enquiries.length, 1);
    assert.equal(rev1.snapshot.incomeEmployment.length, 2);
    assert.equal(rev1.snapshot.obligations.length, 2);
    assert.equal(rev1.snapshot.vehicles.length, 1);

    const staleUpdate = await financialProfilingRepository.updateProfileWithVersionCheck(
      'tenant-apex',
      profileAId,
      999,
      { city: 'Pune', version: 1000, updatedAt: new Date().toISOString(), updatedBy: apexOwner.id }
    );
    assert.equal(staleUpdate, null, 'Stale optimistic concurrency version must return null');

    const freshUpdate = await financialProfilingRepository.updateProfileWithVersionCheck(
      'tenant-apex',
      profileAId,
      1,
      { city: 'Pune', version: 2, updatedAt: new Date().toISOString(), updatedBy: apexOwner.id }
    );
    assert.ok(freshUpdate);
    assert.equal(freshUpdate.city, 'Pune');
    assert.equal(freshUpdate.version, 2);

    const rev2 = await financialProfilingRepository.captureImmutableRevision(
      'tenant-apex',
      profileAId,
      'Updated customer city to Pune',
      apexOwner.id
    );
    assert.equal(rev2.revisionNumber, 2);
    assert.equal(rev2.snapshot.profile.city, 'Pune');

    // Revision 1 snapshot remains intact & immutable
    const fetchedRev1 = await financialProfilingRepository.findRevisionByNumber('tenant-apex', profileAId, 1);
    assert.equal(fetchedRev1?.snapshot.profile.city, 'Mumbai');

    const hydrated = await financialProfilingRepository.getHydratedProfileByLeadId('tenant-apex', apexLeadA.id);
    assert.ok(hydrated);
    assert.equal(hydrated.revisionCount, 2);
    assert.equal(hydrated.profile.currentRevisionNumber, 2);
    assert.equal(hydrated.profile.currentRevisionId, rev2.id);
    assert.equal(sumExactMinorUnits([100_000_000_00, 250_000_000_55], 'test'), 350_000_000_55);
  });
});

describe('DP-CRM-002-B01: Validation & Prohibited KYC/Decision Field Rejection', () => {
  test('rejects Aadhaar, PAN, KYC document uploads, bank account numbers, and eligibility/approval decision fields', () => {
    const prohibitedPayloads = [
      { leadId: 'lead-1', customerCategory: 'salaried', aadhaarNumber: '123456789012' },
      { leadId: 'lead-1', customerCategory: 'salaried', pan: 'ABCDE1234F' },
      { leadId: 'lead-1', customerCategory: 'salaried', panNumber: 'ABCDE1234F' },
      { leadId: 'lead-1', customerCategory: 'salaried', kycDocument: 'base64...' },
      { leadId: 'lead-1', customerCategory: 'salaried', documentBase64: 'JVBERi0xLjQ=' },
      { leadId: 'lead-1', customerCategory: 'salaried', bankAccountNumber: '000111222333' },
      { leadId: 'lead-1', customerCategory: 'salaried', ifscCode: 'SYNTH00001' },
      { leadId: 'lead-1', customerCategory: 'salaried', eligibilityDecision: 'approved' },
      { leadId: 'lead-1', customerCategory: 'salaried', eligibilityScore: 810 },
      { leadId: 'lead-1', customerCategory: 'salaried', approved: true },
      { leadId: 'lead-1', customerCategory: 'salaried', sanctionAmount: 50000000 },
    ];

    for (const payload of prohibitedPayloads) {
      assert.throws(() => assertNoProhibitedFinancialFields(payload), /Prohibited field/);
      assert.throws(() => validateCreateFinancialProfileInput(payload));
    }
  });

  test('rejects floats, negative numbers, string amounts, and invalid ranges while accepting valid minor-unit inputs', () => {
    assert.throws(() => validateMinorUnits(15000.5, 'amount'));
    assert.throws(() => validateMinorUnits('15000', 'amount'));
    assert.throws(() => validateMinorUnits(-1, 'amount'));
    assert.throws(() => validateMinorUnits(0, 'requestedAmountMinor', { allowZero: false }));
    assert.equal(validateMinorUnits(12345678975, 'requestedAmountMinor', { allowZero: false }), 12345678975);

    const validProfile = validateCreateFinancialProfileInput({
      leadId: apexLeadA.id,
      customerCategory: 'salaried',
      residenceType: 'owned_self',
      ageYears: 30,
      dependentsCount: 1,
      creditScoreBand: '700_749',
      currency: 'inr',
    });
    assert.equal(validProfile.currency, 'INR');

    assert.throws(() =>
      validateCreateIncomeEmploymentInput({
        financialProfileId: 'cfp_1',
        employmentType: 'salaried',
        employerOrBusinessName: 'Acme',
        grossMonthlyIncomeMinor: 100_000,
        netMonthlyIncomeMinor: 120_000,
      })
    );

    assert.throws(() =>
      validateCreateLoanEnquiryInput({
        financialProfileId: 'cfp_1',
        leadId: 'lead_1',
        loanProductId: 'lp_1',
        policyRevisionId: 'rev_1',
        requestedAmountMinor: 0,
        requestedTenureMonths: 36,
      })
    );

    const validObl = validateCreateFinancialObligationInput({
      financialProfileId: 'cfp_1',
      obligationType: 'personal_loan',
      monthlyEmiMinor: 500_000,
      remainingTenureMonths: 24,
    });
    assert.equal(validObl.monthlyEmiMinor, 500_000);

    const validVeh = validateCreateVehicleRelationshipInput({
      financialProfileId: 'cfp_1',
      relationshipType: 'target_purchase',
      vehicleCondition: 'used',
      make: 'Synthetic Auto',
      model: 'Sedan',
      manufactureYear: 2022,
      registrationStateCode: 'ka',
      estimatedMarketValueMinor: 75_000_000,
    });
    assert.equal(validVeh.registrationStateCode, 'KA');

    const validUpd = validateUpdateFinancialProfileInput({
      version: 2,
      city: 'Bengaluru',
      changeSummary: 'City update',
    });
    assert.equal(validUpd.version, 2);
  });
});

describe('DP-CRM-002-B01: Narrowly Scoped Authorization Matrix (All 9 Canonical Roles)', () => {
  function ctx(overrides: Partial<SecurityContext>): SecurityContext {
    return {
      actorUserId: 'u-test',
      actorRole: 'telecaller',
      isPlatformStaff: false,
      tenantId: 'tenant-apex',
      actorTenantId: 'tenant-apex',
      impersonating: false,
      requestId: 'req-b01-test',
      ipAddress: '127.0.0.1',
      ...overrides,
    };
  }

  test('enforces strict role, tenant, commercial-access, and hierarchical lead-scope boundaries', async () => {
    const ownLead = { tenantId: 'tenant-apex', assignedRepId: apexTelecaller.id, teamId: apexTelecaller.teamId };
    const sameTeamOtherRepLead = { tenantId: 'tenant-apex', assignedRepId: 'rep-other-same-team', teamId: apexTl.teamId };
    const otherTeamLead = { tenantId: 'tenant-apex', assignedRepId: 'rep-other-team', teamId: 'team-unmanaged' };
    const managedTeamId = Array.isArray(apexTlHead.managesTeamIds)
      ? (apexTlHead.managesTeamIds[0] as string)
      : apexTl.teamId;
    const managedTeamLead = { tenantId: 'tenant-apex', assignedRepId: 'rep-managed', teamId: managedTeamId };
    const foreignTenantLead = { tenantId: 'tenant-zenith', assignedRepId: zenithLead.assignedRepId, teamId: zenithLead.teamId };

    // 1. Owner: company-wide within own tenant, denied cross-tenant
    const ownerCtx = ctx({ actorUserId: apexOwner.id, actorRole: 'owner' });
    assert.equal(await canViewCustomerFinancialProfile(ownerCtx, ownLead), true);
    assert.equal(await canEditCustomerFinancialProfile(ownerCtx, otherTeamLead), true);
    assert.equal(await canViewCustomerFinancialProfile(ownerCtx, foreignTenantLead), false);
    assert.equal(await canEditCustomerFinancialProfile(ownerCtx, foreignTenantLead), false);

    // 2. TL Head: managed teams only
    const tlHeadCtx = ctx({
      actorUserId: apexTlHead.id,
      actorRole: 'tl_head',
      actorManagesTeamIds: managedTeamId ? [managedTeamId] : [],
    });
    assert.equal(await canViewCustomerFinancialProfile(tlHeadCtx, managedTeamLead), true);
    assert.equal(await canEditCustomerFinancialProfile(tlHeadCtx, managedTeamLead), true);
    assert.equal(await canViewCustomerFinancialProfile(tlHeadCtx, otherTeamLead), false);
    assert.equal(await canEditCustomerFinancialProfile(tlHeadCtx, otherTeamLead), false);

    // 3. TL: own team only
    const tlCtx = ctx({ actorUserId: apexTl.id, actorRole: 'tl', actorTeamId: apexTl.teamId ?? undefined });
    assert.equal(await canViewCustomerFinancialProfile(tlCtx, sameTeamOtherRepLead), true);
    assert.equal(await canEditCustomerFinancialProfile(tlCtx, sameTeamOtherRepLead), true);
    assert.equal(await canViewCustomerFinancialProfile(tlCtx, otherTeamLead), false);

    // 4. Telecaller: SELF assigned leads only; active loan products only
    const teleCtx = ctx({
      actorUserId: apexTelecaller.id,
      actorRole: 'telecaller',
      actorTeamId: apexTelecaller.teamId ?? undefined,
    });
    assert.equal(await canViewCustomerFinancialProfile(teleCtx, ownLead), true);
    assert.equal(await canEditCustomerFinancialProfile(teleCtx, ownLead), true);
    assert.equal(await canViewCustomerFinancialProfile(teleCtx, sameTeamOtherRepLead), false);
    assert.equal(await canEditCustomerFinancialProfile(teleCtx, sameTeamOtherRepLead), false);
    assert.equal(await canBindLoanProductToEnquiry(teleCtx, { tenantId: 'tenant-apex', status: 'active' }), true);
    assert.equal(await canBindLoanProductToEnquiry(teleCtx, { tenantId: 'tenant-apex', status: 'inactive' }), false);
    assert.equal(await canBindLoanProductToEnquiry(teleCtx, { tenantId: 'tenant-zenith', status: 'active' }), false);

    // 5. Technical roles (CTO & IT) without explicit commercial delegation: DENIED
    const ctoCtx = ctx({ actorUserId: apexCto.id, actorRole: 'cto' });
    const itCtx = ctx({ actorUserId: apexIt.id, actorRole: 'it' });
    assert.equal(await hasCommercialFinancialProfileAccess(ctoCtx), false);
    assert.equal(await hasCommercialFinancialProfileAccess(itCtx), false);
    assert.equal(await canViewCustomerFinancialProfile(ctoCtx, ownLead), false);
    assert.equal(await canEditCustomerFinancialProfile(ctoCtx, ownLead), false);
    assert.equal(await canViewCustomerFinancialProfile(itCtx, ownLead), false);
    assert.equal(await canEditCustomerFinancialProfile(itCtx, ownLead), false);

    // 6. Platform staff (platform_admin, platform_support, platform_security): DENIED even when impersonating
    for (const role of ['platform_admin', 'platform_support', 'platform_security'] as const) {
      const pCtx = ctx({ actorRole: role, isPlatformStaff: true, tenantId: undefined, actorTenantId: undefined });
      const impCtx = ctx({ actorRole: role, isPlatformStaff: true, impersonating: true, tenantId: 'tenant-apex' });
      assert.equal(await canViewCustomerFinancialProfile(pCtx, ownLead), false);
      assert.equal(await canEditCustomerFinancialProfile(pCtx, ownLead), false);
      assert.equal(await canViewCustomerFinancialProfile(impCtx, ownLead), false);
      assert.equal(await canEditCustomerFinancialProfile(impCtx, ownLead), false);
    }

    // 7. mfaSetupOnly sessions: DENIED
    const mfaPendingCtx = ctx({ actorUserId: apexOwner.id, actorRole: 'owner', mfaSetupOnly: true });
    assert.equal(await canViewCustomerFinancialProfile(mfaPendingCtx, ownLead), false);
    await assert.rejects(assertCanViewCustomerFinancialProfile(mfaPendingCtx, ownLead));
    await assert.rejects(assertCanEditCustomerFinancialProfile(ctoCtx, ownLead));
  });
});

describe('DP-CRM-002-B01: Embedded PGlite RLS Isolation & Role Privilege Enforcement', () => {
  test('enforces zero no-context visibility, zero cross-tenant leakage, immutable revisions, and control-role denial', async () => {
    // 1. No tenant context under dialpulse_tenant_runtime returns 0 rows on all 6 tables
    await db.transaction(async (tx) => {
      await tx.execute(sql.raw('SET LOCAL ROLE dialpulse_tenant_runtime'));
      assert.equal((await tx.select().from(schema.customerFinancialProfiles)).length, 0);
      assert.equal((await tx.select().from(schema.customerLoanEnquiries)).length, 0);
      assert.equal((await tx.select().from(schema.customerIncomeEmployment)).length, 0);
      assert.equal((await tx.select().from(schema.customerFinancialObligations)).length, 0);
      assert.equal((await tx.select().from(schema.customerVehicleRelationships)).length, 0);
      assert.equal((await tx.select().from(schema.customerFinancialProfileRevisions)).length, 0);
    });

    // 2. Tenant-apex can read its own financial profiling records under RLS
    await withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
      const hydrated = await financialProfilingRepository.getHydratedProfileByLeadId(
        'tenant-apex',
        apexLeadA.id,
        tx
      );
      assert.ok(hydrated);
      assert.equal(hydrated.profile.tenantId, 'tenant-apex');
      assert.ok(hydrated.enquiries.length >= 1);
      assert.ok(hydrated.incomeEmployment.length >= 1);
      assert.ok(hydrated.obligations.length >= 1);
      assert.ok(hydrated.vehicles.length >= 1);
      assert.ok(hydrated.revisionCount >= 2);
    });

    // 3. Tenant-zenith sees 0 tenant-apex rows across all 6 tables and cannot update them
    await withTenantTransaction('tenant-zenith', zenithOwner.id, async (tx) => {
      assert.equal(
        (await tx.select().from(schema.customerFinancialProfiles).where(eq(schema.customerFinancialProfiles.tenantId, 'tenant-apex'))).length,
        0
      );
      assert.equal(
        (await tx.select().from(schema.customerLoanEnquiries).where(eq(schema.customerLoanEnquiries.tenantId, 'tenant-apex'))).length,
        0
      );
      assert.equal(
        (await tx.select().from(schema.customerIncomeEmployment).where(eq(schema.customerIncomeEmployment.tenantId, 'tenant-apex'))).length,
        0
      );
      assert.equal(
        (await tx.select().from(schema.customerFinancialObligations).where(eq(schema.customerFinancialObligations.tenantId, 'tenant-apex'))).length,
        0
      );
      assert.equal(
        (await tx.select().from(schema.customerVehicleRelationships).where(eq(schema.customerVehicleRelationships.tenantId, 'tenant-apex'))).length,
        0
      );
      assert.equal(
        (await tx.select().from(schema.customerFinancialProfileRevisions).where(eq(schema.customerFinancialProfileRevisions.tenantId, 'tenant-apex'))).length,
        0
      );
      const tamper = await tx
        .update(schema.customerFinancialProfiles)
        .set({ city: 'CrossTenantTamper' })
        .where(eq(schema.customerFinancialProfiles.leadId, apexLeadA.id))
        .returning();
      assert.equal(tamper.length, 0);
    });

    // 4. Immutable revision table denies UPDATE & DELETE for dialpulse_tenant_runtime; mutable tables deny DELETE
    await assert.rejects(
      withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
        await tx
          .update(schema.customerFinancialProfileRevisions)
          .set({ changeSummary: 'Tampered revision' })
          .where(eq(schema.customerFinancialProfileRevisions.tenantId, 'tenant-apex'));
      }),
      'Expected dialpulse_tenant_runtime UPDATE on immutable revisions to be rejected by PostgreSQL grants'
    );

    await assert.rejects(
      withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
        await tx
          .delete(schema.customerFinancialProfileRevisions)
          .where(eq(schema.customerFinancialProfileRevisions.tenantId, 'tenant-apex'));
      }),
      'Expected dialpulse_tenant_runtime DELETE on immutable revisions to be rejected by PostgreSQL grants'
    );

    await assert.rejects(
      withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
        await tx
          .delete(schema.customerFinancialProfiles)
          .where(eq(schema.customerFinancialProfiles.tenantId, 'tenant-apex'));
      }),
      'Expected dialpulse_tenant_runtime DELETE on customer_financial_profiles to be rejected by PostgreSQL grants'
    );

    // 5. dialpulse_control_runtime has ZERO SELECT privilege on all 6 new tenant financial tables
    for (const table of NEW_TABLES) {
      await assert.rejects(
        db.transaction(async (tx) => {
          await tx.execute(sql.raw('SET LOCAL ROLE dialpulse_control_runtime'));
          await tx.execute(sql.raw(`SELECT 1 FROM "${table}" LIMIT 1`));
        }),
        `Expected dialpulse_control_runtime to be denied SELECT on ${table}`
      );
    }
  });
});

describe('DP-CRM-002-B03: Database Constraints & Transaction Rollback Integrity', () => {
  test('enforces idx_cie_single_active_primary, cie_income_bounds_check, cie_tenure_bounds_check, cie_primary_active_check, cie_version_check, and atomic rollback', async () => {
    const hydrated = await financialProfilingRepository.getHydratedProfileByLeadId(
      'tenant-apex',
      apexLeadA.id
    );
    assert.ok(hydrated);
    const profileId = hydrated.profile.id;
    const now = new Date().toISOString();

    // 1. Partial unique index rejects a second active primary income on the same profile
    await assert.rejects(
      financialProfilingRepository.insertIncomeEmployment({
        id: `cie_dup_prim_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        employmentType: 'salaried',
        employerOrBusinessName: 'Duplicate Primary Employer',
        currency: 'INR',
        incomeKnown: true,
        grossMonthlyIncomeMinor: 10_000_000,
        netMonthlyIncomeMinor: 8_000_000,
        incomeProofAvailability: 'not_declared',
        isPrimary: true,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected partial unique index idx_cie_single_active_primary to reject second active primary income'
    );

    // 2. Inactive record cannot be primary (cie_primary_active_check)
    await assert.rejects(
      financialProfilingRepository.insertIncomeEmployment({
        id: `cie_inact_prim_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        employmentType: 'salaried',
        employerOrBusinessName: 'Inactive Primary Employer',
        currency: 'INR',
        incomeKnown: true,
        grossMonthlyIncomeMinor: 10_000_000,
        netMonthlyIncomeMinor: 8_000_000,
        incomeProofAvailability: 'not_declared',
        isPrimary: true,
        active: false,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cie_primary_active_check to reject inactive primary income'
    );

    // 3. Unknown income with non-null amount rejected by cie_income_bounds_check
    await assert.rejects(
      financialProfilingRepository.insertIncomeEmployment({
        id: `cie_unk_amt_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        employmentType: 'rental',
        employerOrBusinessName: 'Unknown With Amount',
        currency: 'INR',
        incomeKnown: false,
        grossMonthlyIncomeMinor: 5_000_000,
        netMonthlyIncomeMinor: 4_000_000,
        incomeProofAvailability: 'not_declared',
        isPrimary: false,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cie_income_bounds_check to reject income_known=false with non-null amounts'
    );

    // 4. Current tenure exceeding total experience rejected by cie_tenure_bounds_check
    await assert.rejects(
      financialProfilingRepository.insertIncomeEmployment({
        id: `cie_bad_ten_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        employmentType: 'salaried',
        employerOrBusinessName: 'Tenure Mismatch Corp',
        currentTenureMonths: 36,
        totalExperienceMonths: 12,
        currency: 'INR',
        incomeKnown: true,
        grossMonthlyIncomeMinor: 10_000_000,
        netMonthlyIncomeMinor: 8_000_000,
        incomeProofAvailability: 'not_declared',
        isPrimary: false,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cie_tenure_bounds_check to reject current_tenure_months > total_experience_months'
    );

    // 5. Version < 1 rejected by cie_version_check
    await assert.rejects(
      financialProfilingRepository.insertIncomeEmployment({
        id: `cie_bad_ver_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        employmentType: 'salaried',
        employerOrBusinessName: 'Bad Version Corp',
        currency: 'INR',
        incomeKnown: true,
        grossMonthlyIncomeMinor: 10_000_000,
        netMonthlyIncomeMinor: 8_000_000,
        incomeProofAvailability: 'not_declared',
        isPrimary: false,
        active: true,
        version: 0,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cie_version_check to reject version < 1'
    );

    // 6. Transaction rollback leaves income records and aggregate totals completely unchanged on failure
    const beforeCount = (
      await financialProfilingRepository.listIncomeEmploymentByProfileId('tenant-apex', profileId, {
        activeOnly: false,
      })
    ).length;
    const beforeTotal = hydrated.profile.monthlyNetIncomeMinor;
    const rolledBackId = `cie_rb_${randomUUID().slice(0, 8)}`;

    await assert.rejects(
      withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
        await financialProfilingRepository.insertIncomeEmployment(
          {
            id: rolledBackId,
            tenantId: 'tenant-apex',
            financialProfileId: profileId,
            employmentType: 'rental',
            employerOrBusinessName: 'Rollback Test Lease',
            currency: 'INR',
            incomeKnown: true,
            grossMonthlyIncomeMinor: 5_000_000,
            netMonthlyIncomeMinor: 5_000_000,
            incomeProofAvailability: 'not_declared',
            isPrimary: false,
            active: true,
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          tx
        );
        await financialProfilingRepository.recomputeAndPersistProfileTotals(
          'tenant-apex',
          profileId,
          apexOwner.id,
          tx,
          { invalidateVerification: true, bumpVersion: true }
        );
        throw new Error('Simulated mid-transaction failure');
      }),
      /Simulated mid-transaction failure/
    );

    const afterRows = await financialProfilingRepository.listIncomeEmploymentByProfileId(
      'tenant-apex',
      profileId,
      { activeOnly: false }
    );
    const afterProfile = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(afterRows.length, beforeCount);
    assert.equal(
      afterRows.some((r) => r.id === rolledBackId),
      false
    );
    assert.equal(afterProfile?.monthlyNetIncomeMinor, beforeTotal);
  });
});

describe('DP-CRM-002-B04: Obligation Database Constraints & Transaction Rollback Atomicity', () => {
  test('enforces migration 0012 CHECK constraints and rolls back failed obligation transactions cleanly', async () => {
    const hydrated = await financialProfilingRepository.getHydratedProfileByLeadId(
      'tenant-apex',
      apexLeadA.id
    );
    assert.ok(hydrated, 'Expected hydrated profile for apexLeadA');
    const profileId = hydrated.profile.id;
    const now = new Date().toISOString();

    // 1. repayment_known=false with non-null monthly_emi_minor rejected by cfo_amount_bounds_check
    await assert.rejects(
      financialProfilingRepository.insertObligation({
        id: `cfo_bad_unk_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        obligationCategory: 'secured_loan',
        obligationType: 'car_loan',
        currency: 'INR',
        repaymentKnown: false,
        monthlyEmiMinor: 500_000,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cfo_amount_bounds_check to reject repayment_known=false with non-null EMI'
    );

    // 2. customer_attributable_monthly_minor > monthly_emi_minor rejected by cfo_amount_bounds_check
    await assert.rejects(
      financialProfilingRepository.insertObligation({
        id: `cfo_bad_attr_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        obligationCategory: 'secured_loan',
        obligationType: 'home_loan',
        borrowerRelationship: 'co_borrower',
        currency: 'INR',
        repaymentKnown: true,
        monthlyEmiMinor: 1_000_000,
        customerAttributableMonthlyMinor: 1_200_000,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cfo_amount_bounds_check to reject attributable share > monthly_emi_minor'
    );

    // 3. remaining_tenure_months > original_tenure_months rejected by cfo_tenure_bounds_check
    await assert.rejects(
      financialProfilingRepository.insertObligation({
        id: `cfo_bad_ten_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        obligationCategory: 'unsecured_loan',
        obligationType: 'personal_loan',
        currency: 'INR',
        repaymentKnown: true,
        monthlyEmiMinor: 500_000,
        originalTenureMonths: 24,
        remainingTenureMonths: 36,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cfo_tenure_bounds_check to reject remaining_tenure_months > original_tenure_months'
    );

    // 4. Non-monotonic bounce counts (3m > 6m) rejected by cfo_repayment_history_check
    await assert.rejects(
      financialProfilingRepository.insertObligation({
        id: `cfo_bad_bnc_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        obligationCategory: 'unsecured_loan',
        obligationType: 'personal_loan',
        currency: 'INR',
        repaymentKnown: true,
        monthlyEmiMinor: 500_000,
        bounceCount3m: 4,
        bounceCount6m: 2,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cfo_repayment_history_check to reject bounce_count_3m > bounce_count_6m'
    );

    // 5. version < 1 rejected by cfo_version_check
    await assert.rejects(
      financialProfilingRepository.insertObligation({
        id: `cfo_bad_ver_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        obligationCategory: 'secured_loan',
        obligationType: 'car_loan',
        currency: 'INR',
        repaymentKnown: true,
        monthlyEmiMinor: 500_000,
        active: true,
        version: 0,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cfo_version_check to reject version < 1'
    );

    // 6. Transaction rollback leaves obligations and profile monthlyExistingObligationsMinor unchanged
    const beforeObls = await financialProfilingRepository.listObligationsByProfileId(
      'tenant-apex',
      profileId,
      { activeOnly: false }
    );
    const beforeTotal = (await financialProfilingRepository.findProfileById('tenant-apex', profileId))!
      .monthlyExistingObligationsMinor;
    const rolledBackId = `cfo_rb_${randomUUID().slice(0, 8)}`;

    await assert.rejects(
      withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
        await financialProfilingRepository.insertObligation(
          {
            id: rolledBackId,
            tenantId: 'tenant-apex',
            financialProfileId: profileId,
            obligationCategory: 'unsecured_loan',
            obligationType: 'personal_loan',
            lenderName: 'Rollback Synthetic Bank',
            currency: 'INR',
            repaymentKnown: true,
            monthlyEmiMinor: 999_900,
            active: true,
            version: 1,
            createdBy: apexOwner.id,
            updatedBy: apexOwner.id,
            createdAt: now,
            updatedAt: now,
          },
          tx
        );
        await financialProfilingRepository.recomputeAndPersistProfileTotals(
          'tenant-apex',
          profileId,
          apexOwner.id,
          tx,
          { invalidateVerification: true, bumpVersion: true }
        );
        throw new Error('Simulated mid-transaction obligation failure');
      }),
      /Simulated mid-transaction obligation failure/
    );

    const afterObls = await financialProfilingRepository.listObligationsByProfileId(
      'tenant-apex',
      profileId,
      { activeOnly: false }
    );
    const afterProfile = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(afterObls.length, beforeObls.length);
    assert.equal(
      afterObls.some((r) => r.id === rolledBackId),
      false
    );
    assert.equal(afterProfile?.monthlyExistingObligationsMinor, beforeTotal);
  });
});

describe('DP-CRM-002-B04-H01: Category Consistency Constraint, Idempotent Reconciliation, Revision Immutability & Cross-Tenant Isolation', () => {
  test('enforces cfo_category_type_consistency_check, reconciles understated working profiles idempotently without altering immutable revisions, and enforces tenant isolation', async () => {
    const now = new Date().toISOString();
    const leadId = `lead_h01_${randomUUID().slice(0, 8)}`;
    const profileId = `cfp_h01_${randomUUID().slice(0, 8)}`;

    await db.insert(schema.leads).values({
      id: leadId,
      tenantId: 'tenant-apex',
      name: 'Synthetic H01 Reconciliation Lead',
      phone: '+919820011223',
      source: 'Inbound',
      stage: 'New',
      assignedRepId: apexOwner.id,
      createdDate: now,
    });

    await financialProfilingRepository.insertProfile({
      id: profileId,
      tenantId: 'tenant-apex',
      leadId,
      customerCategory: 'salaried',
      residenceType: 'owned_family',
      creditScoreBand: '750_plus',
      informationSource: 'customer_reported',
      verificationStatus: 'customer_confirmed',
      currency: 'INR',
      monthlyNetIncomeMinor: 15_000_000,
      // Simulate a pre-H01 persisted understatement where active toBeForeclosed loan (1_200_000) was omitted
      monthlyExistingObligationsMinor: 2_500_000,
      profileStatus: 'draft',
      currentRevisionNumber: 1,
      version: 3,
      createdAt: now,
      updatedAt: now,
      createdBy: apexOwner.id,
      updatedBy: apexOwner.id,
    });

    // 1. DB CHECK constraint rejects category/type mismatch and secured_loan with isSecured=false
    await assert.rejects(
      db.insert(schema.customerFinancialObligations).values({
        id: `cfo_bad_cat_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        obligationCategory: 'other_declared',
        obligationType: 'home_loan',
        currency: 'INR',
        repaymentKnown: true,
        monthlyEmiMinor: 2_500_000,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cfo_category_type_consistency_check to reject other_declared on home_loan'
    );

    await assert.rejects(
      db.insert(schema.customerFinancialObligations).values({
        id: `cfo_bad_sec_${randomUUID().slice(0, 8)}`,
        tenantId: 'tenant-apex',
        financialProfileId: profileId,
        obligationCategory: 'secured_loan',
        obligationType: 'car_loan',
        isSecured: false,
        currency: 'INR',
        repaymentKnown: true,
        monthlyEmiMinor: 1_000_000,
        active: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      'Expected cfo_category_type_consistency_check to reject is_secured=false on secured_loan'
    );

    // 2. Insert active home loan + active planned-foreclosure auto loan (omitting category verifies safe deterministic default)
    const homeLoan = await financialProfilingRepository.insertObligation({
      id: `cfo_h01_home_${randomUUID().slice(0, 8)}`,
      tenantId: 'tenant-apex',
      financialProfileId: profileId,
      obligationType: 'home_loan',
      lenderName: 'Synthetic Home Lender',
      currency: 'INR',
      repaymentKnown: true,
      monthlyEmiMinor: 2_500_000,
      toBeForeclosed: false,
      active: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    assert.equal(homeLoan.obligationCategory, 'secured_loan');
    assert.equal(homeLoan.isSecured, true);

    const plannedAuto = await financialProfilingRepository.insertObligation({
      id: `cfo_h01_auto_${randomUUID().slice(0, 8)}`,
      tenantId: 'tenant-apex',
      financialProfileId: profileId,
      obligationType: 'auto_loan',
      lenderName: 'Synthetic Auto Lender',
      currency: 'INR',
      repaymentKnown: true,
      monthlyEmiMinor: 1_200_000,
      toBeForeclosed: true,
      active: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    assert.equal(plannedAuto.obligationCategory, 'secured_loan');
    assert.equal(plannedAuto.isSecured, true);

    // Capture an immutable historical revision BEFORE reconciliation (records historical 2_500_000)
    const revBefore = await financialProfilingRepository.captureImmutableRevision(
      'tenant-apex',
      profileId,
      'Pre-reconciliation historical snapshot',
      apexOwner.id
    );
    assert.equal(revBefore.monthlyExistingObligationsMinor, 2_500_000);

    // Resolve verified DB-backed owner authorities for tenant-apex and tenant-zenith
    const apexAuthority = await verifyReconciliationAuthority('tenant-apex', apexOwner.id);
    const zenithAuthority = await verifyReconciliationAuthority('tenant-zenith', zenithOwner.id);

    // 3. Dry-run detects understatement and verification invalidation without mutating DB
    const dryRunRes = await withTenantTransaction('tenant-apex', apexOwner.id, (tx) =>
      financialProfilingRepository.reconcileProfileObligationAggregate(
        'tenant-apex',
        profileId,
        apexAuthority,
        tx,
        { dryRun: true }
      )
    );
    assert.ok(dryRunRes);
    assert.equal(dryRunRes.changed, true);
    assert.equal(dryRunRes.dryRun, true);
    assert.equal(dryRunRes.previousMonthlyExistingObligationsMinor, 2_500_000);
    assert.equal(dryRunRes.nextMonthlyExistingObligationsMinor, 3_700_000);
    assert.equal(dryRunRes.verificationInvalidated, true);

    const afterDryRun = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(afterDryRun?.monthlyExistingObligationsMinor, 2_500_000);
    assert.equal(afterDryRun?.verificationStatus, 'customer_confirmed');
    assert.equal(afterDryRun?.version, 3);

    // 4. Cross-tenant reconciliation attempt (tenant-zenith targeting tenant-apex profile) MUST return null and mutate nothing
    const crossTenantAttempt = await withTenantTransaction('tenant-zenith', zenithOwner.id, (tx) =>
      financialProfilingRepository.reconcileProfileObligationAggregate(
        'tenant-zenith',
        profileId,
        zenithAuthority,
        tx,
        { dryRun: false }
      )
    );
    assert.equal(crossTenantAttempt, null);

    // 5. Apply reconciliation inside tenant-apex RLS transaction -> updates working profile, bumps version, invalidates confirmation
    const appliedRes = await withTenantTransaction('tenant-apex', apexOwner.id, (tx) =>
      financialProfilingRepository.reconcileProfileObligationAggregate(
        'tenant-apex',
        profileId,
        apexAuthority,
        tx,
        { dryRun: false }
      )
    );
    assert.ok(appliedRes);
    assert.equal(appliedRes.changed, true);
    assert.equal(appliedRes.previousMonthlyExistingObligationsMinor, 2_500_000);
    assert.equal(appliedRes.nextMonthlyExistingObligationsMinor, 3_700_000);
    assert.equal(appliedRes.previousProfileVersion, 3);
    assert.equal(appliedRes.nextProfileVersion, 4);
    assert.equal(appliedRes.verificationInvalidated, true);
    assert.equal(appliedRes.nextVerificationStatus, 'unverified');
    assert.equal(appliedRes.aggregate?.plannedForeclosureCount, 1);
    assert.equal(appliedRes.aggregate?.plannedForeclosureKnownMonthlyMinor, 1_200_000);

    const afterApply = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(afterApply?.monthlyExistingObligationsMinor, 3_700_000);
    assert.equal(afterApply?.verificationStatus, 'unverified');
    assert.equal(afterApply?.version, 4);

    // 6. Immutable revision captured prior to reconciliation MUST remain completely untouched
    const revAfter = await financialProfilingRepository.findRevisionByNumber(
      'tenant-apex',
      profileId,
      revBefore.revisionNumber
    );
    assert.ok(revAfter);
    assert.equal(revAfter.monthlyExistingObligationsMinor, 2_500_000);
    assert.equal(revAfter.snapshot.profile.monthlyExistingObligationsMinor, 2_500_000);

    // 7. Re-running reconciliation is 100% idempotent (no-op, zero version bump, zero confirmation invalidation)
    const repeatRes = await withTenantTransaction('tenant-apex', apexOwner.id, (tx) =>
      financialProfilingRepository.reconcileProfileObligationAggregate(
        'tenant-apex',
        profileId,
        apexAuthority,
        tx,
        { dryRun: false }
      )
    );
    assert.ok(repeatRes);
    assert.equal(repeatRes.changed, false);
    assert.equal(repeatRes.previousProfileVersion, 4);
    assert.equal(repeatRes.nextProfileVersion, 4);
    assert.equal(repeatRes.verificationInvalidated, false);

    // 8. Tenant-wide reconciliation helper scans safely inside RLS and reports unchanged on already-reconciled profiles
    const tenantSummary = await withTenantTransaction('tenant-apex', apexOwner.id, (tx) =>
      financialProfilingRepository.reconcileTenantObligationAggregates(
        'tenant-apex',
        apexAuthority,
        tx,
        { dryRun: false, encodeCursor: encodeReconciliationCursor }
      )
    );
    assert.equal(tenantSummary.tenantId, 'tenant-apex');
    assert.ok(tenantSummary.scannedCount >= 1);
    const matched = (tenantSummary.results ?? []).find((r) => r.financialProfileId === profileId);
    assert.ok(matched);
    assert.equal(matched.changed, false);
  });
});



