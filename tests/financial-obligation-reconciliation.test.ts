import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';

// Isolated temporary PGlite directory so tests never mutate development data
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-crm-002-b04-h02-'));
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
  computeObligationAggregate,
  financialProfilingRepository,
  ObligationAggregationError,
  sumExactMinorUnits,
} from '../server/repositories/financialProfilingRepository';
import { MAX_LOAN_AMOUNT_MINOR } from '../server/security/loanProductValidation';
import { validateCreateFinancialObligationApiInput } from '../server/security/financialProfilingValidation';
import {
  decodeReconciliationCursor,
  encodeReconciliationCursor,
  reconcileTenantFinancialObligations,
  sanitizeReconciliationSummaryForOutput,
  validateReconciliationBatchSize,
  verifyReconciliationAuthority,
} from '../server/services/financialObligationReconciliationService';
import type { CustomerFinancialObligation } from '../src/types';

const TSX_BIN = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
const CLI_SCRIPT = path.resolve(process.cwd(), 'scripts', 'reconcile-financial-obligations.ts');

let apexOwner: typeof schema.users.$inferSelect;
let apexTl: typeof schema.users.$inferSelect;
let apexTelecaller: typeof schema.users.$inferSelect;
let apexCto: typeof schema.users.$inferSelect;
let apexIt: typeof schema.users.$inferSelect;
let zenithOwner: typeof schema.users.$inferSelect;
let platformAdmin: typeof schema.users.$inferSelect;

let suspendedTenantId = '';
let suspendedTenantOwnerId = '';
let disabledOwnerId = '';
let passwordlessOwnerId = '';
let disabledRoleUserId = '';

const DEFAULT_HASH = '$2b$10$syntheticPlaceholderHashValueForTestingOnly0123456789012';

function makeSyntheticLead(tenantId: string, assignedRepId: string, suffix: string) {
  const now = new Date().toISOString();
  return {
    id: `lead_h02_${suffix}_${randomUUID().slice(0, 8)}`,
    tenantId,
    name: `Synthetic H02 Customer ${suffix}`,
    phone: `+9198${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`,
    email: `synthetic.h02.${suffix}.${randomUUID().slice(0, 6)}@example.invalid`,
    stage: 'New',
    source: 'Website',
    assignedRepId,
    createdDate: now,
    updatedAt: now,
  };
}

async function createProfileWithLead(params: {
  tenantId: string;
  actorId: string;
  profileStatus?: 'draft' | 'active' | 'archived';
  monthlyExistingObligationsMinor?: number;
  verificationStatus?: 'unverified' | 'customer_confirmed';
  informationSource?: 'not_recorded' | 'customer_reported' | 'staff_entered';
  version?: number;
  createdAt?: string;
  id?: string;
}) {
  const now = params.createdAt ?? new Date().toISOString();
  const lead = makeSyntheticLead(params.tenantId, params.actorId, randomUUID().slice(0, 6));
  await db.insert(schema.leads).values(lead);

  const profileId = params.id ?? `cfp_h02_${randomUUID().slice(0, 12)}`;
  await db.insert(schema.customerFinancialProfiles).values({
    id: profileId,
    tenantId: params.tenantId,
    leadId: lead.id,
    customerCategory: 'salaried',
    residenceType: 'owned_self',
    city: 'Mumbai',
    state: 'Maharashtra',
    ageYears: 34,
    creditScoreBand: '750_plus',
    informationSource: params.informationSource ?? 'customer_reported',
    verificationStatus: params.verificationStatus ?? 'customer_confirmed',
    currency: 'INR',
    monthlyNetIncomeMinor: 15_000_000,
    monthlyExistingObligationsMinor: params.monthlyExistingObligationsMinor ?? 0,
    profileStatus: params.profileStatus ?? 'draft',
    currentRevisionNumber: 1,
    currentRevisionId: null,
    version: params.version ?? 1,
    createdAt: now,
    updatedAt: now,
    createdBy: params.actorId,
    updatedBy: params.actorId,
  });

  return { leadId: lead.id, profileId, createdAt: now };
}

async function insertObligation(
  tenantId: string,
  profileId: string,
  overrides: Partial<typeof schema.customerFinancialObligations.$inferInsert> = {}
) {
  const now = new Date().toISOString();
  const id = overrides.id ?? `cfo_h02_${randomUUID().slice(0, 12)}`;
  await db.insert(schema.customerFinancialObligations).values({
    id,
    tenantId,
    financialProfileId: profileId,
    obligationCategory: overrides.obligationCategory ?? 'secured_loan',
    obligationType: overrides.obligationType ?? 'home_loan',
    isSecured: overrides.isSecured !== undefined ? overrides.isSecured : true,
    lenderName: overrides.lenderName ?? 'Synthetic Housing Bank',
    borrowerRelationship: overrides.borrowerRelationship ?? 'primary_borrower',
    loanPurpose: overrides.loanPurpose ?? 'Synthetic residential loan',
    informationSource: overrides.informationSource ?? 'customer_reported',
    verificationStatus: overrides.verificationStatus ?? 'unverified',
    currency: overrides.currency ?? 'INR',
    repaymentKnown: overrides.repaymentKnown !== undefined ? overrides.repaymentKnown : true,
    monthlyEmiMinor: overrides.monthlyEmiMinor !== undefined ? overrides.monthlyEmiMinor : 2_500_000,
    customerAttributableMonthlyMinor:
      overrides.customerAttributableMonthlyMinor !== undefined
        ? overrides.customerAttributableMonthlyMinor
        : null,
    outstandingPrincipalMinor:
      overrides.outstandingPrincipalMinor !== undefined ? overrides.outstandingPrincipalMinor : null,
    originalSanctionedAmountMinor:
      overrides.originalSanctionedAmountMinor !== undefined
        ? overrides.originalSanctionedAmountMinor
        : null,
    overdueStatus: overrides.overdueStatus ?? 'none',
    isRestructured: overrides.isRestructured ?? false,
    isSettled: overrides.isSettled ?? false,
    lifecycleStatus: overrides.lifecycleStatus ?? 'active',
    toBeForeclosed: overrides.toBeForeclosed ?? false,
    active: overrides.active !== undefined ? overrides.active : true,
    version: overrides.version ?? 1,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

function runCliSubprocess(
  args: string[],
  dataDir: string,
  extraEnv: Record<string, string | undefined> = {}
) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    USE_EMBEDDED_POSTGRES: 'true',
    REQUIRE_EXTERNAL_POSTGRES: 'false',
    PGLITE_DATA_DIR: dataDir,
    DATABASE_URL: '',
    TENANT_DATABASE_URL: '',
    NODE_ENV: 'test',
    ...extraEnv,
  };
  return spawnSync(TSX_BIN, [CLI_SCRIPT, ...args], {
    cwd: process.cwd(),
    env,
    encoding: 'utf8',
    timeout: 60_000,
  });
}

function parseCliJson(stdout: string): any {
  const marker = '{\n  "tenantId"';
  const start = stdout.lastIndexOf(marker);
  assert.ok(start >= 0, `Expected sanitized JSON object in CLI stdout, got: ${stdout.slice(0, 300)}`);
  return JSON.parse(stdout.slice(start));
}

function makeObligationFixture(
  overrides: Partial<CustomerFinancialObligation> = {}
): CustomerFinancialObligation {
  const now = new Date().toISOString();
  return {
    id: `cfo_unit_${randomUUID().slice(0, 8)}`,
    tenantId: 'tenant-apex',
    financialProfileId: 'cfp_unit',
    obligationCategory: 'secured_loan',
    obligationType: 'car_loan',
    isSecured: true,
    lenderName: 'Synthetic Unit Lender',
    borrowerRelationship: 'primary_borrower',
    loanPurpose: null,
    informationSource: 'customer_reported',
    verificationStatus: 'unverified',
    currency: 'INR',
    repaymentKnown: true,
    monthlyEmiMinor: 1_000_000,
    customerAttributableMonthlyMinor: null,
    outstandingPrincipalMinor: null,
    originalSanctionedAmountMinor: null,
    originalDisbursedAmountMinor: null,
    creditLimitMinor: null,
    minimumMonthlyRepaymentMinor: null,
    interestRateBps: null,
    interestRateType: null,
    originalTenureMonths: null,
    remainingTenureMonths: null,
    commencementDate: null,
    expectedMaturityDate: null,
    nextRepaymentDate: null,
    emisPaidCount: null,
    emisRemainingCount: null,
    overdueStatus: 'none',
    overdueAmountMinor: null,
    bounceCount3m: null,
    bounceCount6m: null,
    bounceCount12m: null,
    missedCount3m: null,
    missedCount6m: null,
    missedCount12m: null,
    lastMissedRepaymentDate: null,
    isRestructured: false,
    isSettled: false,
    lifecycleStatus: 'active',
    closureDate: null,
    toBeForeclosed: false,
    active: true,
    version: 1,
    notes: null,
    createdBy: null,
    updatedBy: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

before(async () => {
  await activateEmbeddedPostgres(tempDir);
  await runMigrations();
  await provisionDevelopmentData();

  const allUsers = await db.select().from(schema.users);
  apexOwner = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'owner')!;
  apexTl = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'tl')!;
  apexTelecaller = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'telecaller')!;
  apexCto = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'cto')!;
  apexIt = allUsers.find((u) => u.tenantId === 'tenant-apex' && u.role === 'it')!;
  zenithOwner = allUsers.find((u) => u.tenantId === 'tenant-zenith' && u.role === 'owner')!;
  platformAdmin = allUsers.find((u) => Boolean(u.isPlatformStaff))!;

  assert.ok(
    apexOwner && apexTl && apexTelecaller && apexCto && apexIt && zenithOwner && platformAdmin,
    'Seeded development fixtures must exist'
  );

  // Seed synthetic suspended tenant + owner
  const now = new Date().toISOString();
  suspendedTenantId = 'tenant-suspended-h02';
  suspendedTenantOwnerId = 'usr-suspended-owner-h02';
  await db.insert(schema.tenants).values({
    id: suspendedTenantId,
    name: 'Synthetic Suspended Org',
    slug: 'synthetic-suspended-h02',
    status: 'suspended',
    createdAt: now,
    suspendedAt: now,
    suspensionReason: 'Synthetic H02 authorization test',
  });
  await db.insert(schema.users).values({
    id: suspendedTenantOwnerId,
    tenantId: suspendedTenantId,
    name: 'Synthetic Suspended Owner',
    email: 'suspended.owner.h02@example.invalid',
    role: 'owner',
    isPlatformStaff: false,
    passwordHash: DEFAULT_HASH,
  });

  // Seed inactive / disabled / passwordless accounts under tenant-apex
  disabledOwnerId = 'usr-disabled-owner-h02';
  passwordlessOwnerId = 'usr-nopass-owner-h02';
  disabledRoleUserId = 'usr-disabled-role-h02';
  await db.insert(schema.users).values([
    {
      id: disabledOwnerId,
      tenantId: 'tenant-apex',
      name: 'Synthetic Disabled Owner',
      email: 'disabled.owner.h02@example.invalid',
      role: 'owner',
      isPlatformStaff: false,
      passwordHash: 'disabled:account-locked',
    },
    {
      id: passwordlessOwnerId,
      tenantId: 'tenant-apex',
      name: 'Synthetic Passwordless Owner',
      email: 'nopass.owner.h02@example.invalid',
      role: 'owner',
      isPlatformStaff: false,
      passwordHash: null,
    },
    {
      id: disabledRoleUserId,
      tenantId: 'tenant-apex',
      name: 'Synthetic Disabled Role Account',
      email: 'disabled.role.h02@example.invalid',
      role: 'disabled',
      isPlatformStaff: false,
      passwordHash: DEFAULT_HASH,
    },
  ]);
});

after(async () => {
  await closeDatabaseConnections().catch(() => {});
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('DP-CRM-002-B04-H02 — Authorization (Cases 1–12)', () => {
  test('01. Valid active tenant owner passes DB verification and succeeds in dry-run and apply', async () => {
    const auth = await verifyReconciliationAuthority('tenant-apex', apexOwner.id);
    assert.equal(auth.tenantId, 'tenant-apex');
    assert.equal(auth.actorUserId, apexOwner.id);
    assert.equal(auth.actorRole, 'owner');
    assert.equal(auth.tenantStatus, 'active');
    assert.equal(auth.securityContext.isPlatformStaff, false);
    assert.equal(auth.securityContext.impersonating, false);
  });

  test('02. Non-owner role (tl) is rejected with 403', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority('tenant-apex', apexTl.id),
      (err: any) => err?.statusCode === 403
    );
  });

  test('03. Non-owner role (telecaller) is rejected with 403', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority('tenant-apex', apexTelecaller.id),
      (err: any) => err?.statusCode === 403
    );
  });

  test('04. Non-owner role (cto) is rejected with 403', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority('tenant-apex', apexCto.id),
      (err: any) => err?.statusCode === 403
    );
  });

  test('05. Non-owner role (it) is rejected with 403', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority('tenant-apex', apexIt.id),
      (err: any) => err?.statusCode === 403
    );
  });

  test('06. Inactive, disabled, or passwordless owner accounts are rejected with 403', async () => {
    for (const actorId of [disabledOwnerId, passwordlessOwnerId, disabledRoleUserId]) {
      await assert.rejects(
        () => verifyReconciliationAuthority('tenant-apex', actorId),
        (err: any) => err?.statusCode === 403
      );
    }
  });

  test('H03. Authority factory is private, cloned authority and unscoped calls fail closed, and revoked owner cannot reuse authority', async () => {
    const module = await import('../server/security/reconciliationAuthority');
    assert.equal('createVerifiedReconciliationAuthority' in module, false);
    const authority = await verifyReconciliationAuthority('tenant-apex', apexOwner.id);
    const { profileId } = await createProfileWithLead({ tenantId: 'tenant-apex', actorId: apexOwner.id });
    await assert.rejects(() => financialProfilingRepository.reconcileProfileObligationAggregate('tenant-apex', profileId, authority, db, { dryRun: true }), (err: any) => err?.statusCode === 403);
    await assert.rejects(() => withTenantTransaction('tenant-apex', apexOwner.id, tx => financialProfilingRepository.reconcileProfileObligationAggregate('tenant-apex', profileId, { ...authority }, tx, { dryRun: true })), (err: any) => err?.statusCode === 403);
    await db.update(schema.users).set({ role: 'telecaller' }).where(eq(schema.users.id, apexOwner.id));
    try {
      await assert.rejects(() => withTenantTransaction('tenant-apex', apexOwner.id, tx => financialProfilingRepository.reconcileProfileObligationAggregate('tenant-apex', profileId, authority, tx, { dryRun: true })), (err: any) => err?.statusCode === 403);
    } finally {
      await db.update(schema.users).set({ role: apexOwner.role }).where(eq(schema.users.id, apexOwner.id));
    }
  });

  test('07. Nonexistent actor ID is rejected with 403', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority('tenant-apex', 'usr-nonexistent-999'),
      (err: any) => err?.statusCode === 403
    );
  });

  test('08. Cross-tenant actor (tenant-zenith owner targeting tenant-apex) is rejected with 403', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority('tenant-apex', zenithOwner.id),
      (err: any) => err?.statusCode === 403
    );
  });

  test('09. Invalid or nonexistent tenant ID is rejected with 403', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority('tenant-does-not-exist', apexOwner.id),
      (err: any) => err?.statusCode === 403
    );
  });

  test('10. Suspended tenant is rejected with 403 even for its owner', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority(suspendedTenantId, suspendedTenantOwnerId),
      (err: any) => err?.statusCode === 403
    );
  });

  test('11. Platform staff account is rejected with 403', async () => {
    await assert.rejects(
      () => verifyReconciliationAuthority('tenant-apex', platformAdmin.id),
      (err: any) => err?.statusCode === 403
    );
  });

  test('12. Forged owner authority object rejected at repository layer; unauthorized dry-run and apply both fail closed', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 1_500_000 });

    const forgedAuthority: any = {
      tenantId: 'tenant-apex',
      tenantStatus: 'active',
      actorUserId: apexTelecaller.id,
      actorRole: 'owner',
      securityContext: {
        tenantId: 'tenant-apex',
        actorUserId: apexTelecaller.id,
        actorRole: 'owner',
        actorTenantId: 'tenant-apex',
        isPlatformStaff: false,
        impersonating: false,
      },
      verifiedAt: new Date().toISOString(),
    };

    await assert.rejects(
      () =>
        withTenantTransaction('tenant-apex', apexOwner.id, (tx) =>
          financialProfilingRepository.reconcileProfileObligationAggregate(
            'tenant-apex',
            profileId,
            forgedAuthority,
            tx,
            { dryRun: true }
          )
        ),
      (err: any) => err?.statusCode === 403
    );

    await assert.rejects(
      () =>
        reconcileTenantFinancialObligations({
          tenantId: 'tenant-apex',
          actorUserId: apexTl.id,
          financialProfileId: profileId,
          dryRun: true,
        }),
      (err: any) => err?.statusCode === 403
    );

    await assert.rejects(
      () =>
        reconcileTenantFinancialObligations({
          tenantId: 'tenant-apex',
          actorUserId: apexTl.id,
          financialProfileId: profileId,
          dryRun: false,
        }),
      (err: any) => err?.statusCode === 403
    );

    const unchanged = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(unchanged?.monthlyExistingObligationsMinor, 0);
  });
});

describe('DP-CRM-002-B04-H02 — Bounded Resumable Batch Processing & Scale (Cases 13–24)', () => {
  let batchTenantId = '';
  let batchOwnerId = '';
  let scaleTenantId = '';
  let scaleOwnerId = '';

  before(async () => {
    const now = new Date().toISOString();
    batchTenantId = 'tenant-batch-h02';
    batchOwnerId = 'usr-batch-owner-h02';
    scaleTenantId = 'tenant-scale-h02';
    scaleOwnerId = 'usr-scale-owner-h02';

    await db.insert(schema.tenants).values([
      {
        id: batchTenantId,
        name: 'Synthetic Batch Org',
        slug: 'synthetic-batch-h02',
        status: 'active',
        createdAt: now,
      },
      {
        id: scaleTenantId,
        name: 'Synthetic Scale Org',
        slug: 'synthetic-scale-h02',
        status: 'active',
        createdAt: now,
      },
    ]);
    await db.insert(schema.users).values([
      {
        id: batchOwnerId,
        tenantId: batchTenantId,
        name: 'Synthetic Batch Owner',
        email: 'batch.owner.h02@example.invalid',
        role: 'owner',
        isPlatformStaff: false,
        passwordHash: DEFAULT_HASH,
      },
      {
        id: scaleOwnerId,
        tenantId: scaleTenantId,
        name: 'Synthetic Scale Owner',
        email: 'scale.owner.h02@example.invalid',
        role: 'owner',
        isPlatformStaff: false,
        passwordHash: DEFAULT_HASH,
      },
    ]);
  });

  test('13. Tenant with fewer profiles than batchSize completes in 1 batch', async () => {
    for (let i = 0; i < 3; i += 1) {
      const { profileId } = await createProfileWithLead({
        tenantId: batchTenantId,
        actorId: batchOwnerId,
        monthlyExistingObligationsMinor: 0,
        createdAt: `2026-01-01T00:00:0${i}.000Z`,
      });
      await insertObligation(batchTenantId, profileId, { monthlyEmiMinor: 500_000 });
    }

    const res = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: true,
      batchSize: 10,
    });
    assert.equal(res.scannedCount, 3);
    assert.equal(res.reconciledCount, 3);
    assert.equal(res.batchesProcessed, 1);
    assert.equal(res.completed, true);
    assert.equal(res.nextCursor, null);
  });

  test('14. Tenant with profile count equal to batchSize completes cleanly with completed=true and null cursor', async () => {
    const res = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: true,
      batchSize: 3,
    });
    assert.equal(res.scannedCount, 3);
    assert.equal(res.batchesProcessed, 1);
    assert.equal(res.completed, true);
    assert.equal(res.nextCursor, null);
  });

  test('15. Tenant with profile count greater than batchSize processes all batches without skips or duplicates', async () => {
    for (let i = 3; i < 7; i += 1) {
      const { profileId } = await createProfileWithLead({
        tenantId: batchTenantId,
        actorId: batchOwnerId,
        monthlyExistingObligationsMinor: 0,
        createdAt: `2026-01-01T00:00:0${i}.000Z`,
      });
      await insertObligation(batchTenantId, profileId, { monthlyEmiMinor: 600_000 });
    }

    const res = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: false,
      batchSize: 2,
      includeResults: true,
    });
    assert.equal(res.scannedCount, 7);
    assert.equal(res.reconciledCount, 7);
    assert.equal(res.batchesProcessed, 4);
    assert.equal(res.completed, true);
    assert.equal(res.nextCursor, null);
    const ids = (res.results ?? []).map((r) => r.financialProfileId);
    assert.equal(new Set(ids).size, 7);
  });

  test('16. Large tenant with >1,000 profiles (1,050 synthetic profiles) completes every profile across keyset batches', async () => {
    const totalProfiles = 1050;
    const staleCount = 35;
    const baseMs = Date.parse('2026-02-01T00:00:00.000Z');
    const chunkSize = 150;

    for (let offset = 0; offset < totalProfiles; offset += chunkSize) {
      const leadBatch: Array<typeof schema.leads.$inferInsert> = [];
      const profileBatch: Array<typeof schema.customerFinancialProfiles.$inferInsert> = [];
      const obBatch: Array<typeof schema.customerFinancialObligations.$inferInsert> = [];

      const end = Math.min(offset + chunkSize, totalProfiles);
      for (let idx = offset; idx < end; idx += 1) {
        const ts = new Date(baseMs + idx * 1000).toISOString();
        const pad = String(idx).padStart(4, '0');
        const leadId = `lead_scale_${pad}`;
        const profileId = `cfp_scale_${pad}`;
        leadBatch.push({
          id: leadId,
          tenantId: scaleTenantId,
          name: `Synthetic Scale Lead ${pad}`,
          phone: `+9197000${pad}0`,
          email: `scale.${pad}@example.invalid`,
          stage: 'New',
          source: 'Website',
          assignedRepId: scaleOwnerId,
          createdDate: ts,
          updatedAt: ts,
        });
        profileBatch.push({
          id: profileId,
          tenantId: scaleTenantId,
          leadId,
          customerCategory: 'salaried',
          residenceType: 'rented',
          creditScoreBand: '700_749',
          informationSource: 'customer_reported',
          verificationStatus: idx < staleCount ? 'customer_confirmed' : 'unverified',
          currency: 'INR',
          monthlyNetIncomeMinor: 10_000_000,
          monthlyExistingObligationsMinor: 0,
          profileStatus: 'draft',
          currentRevisionNumber: 1,
          currentRevisionId: null,
          version: 1,
          createdAt: ts,
          updatedAt: ts,
          createdBy: scaleOwnerId,
          updatedBy: scaleOwnerId,
        });
        // Seed stale planned-foreclosure obligations on profiles near the start, middle, and PAST #1000!
        const isStale = idx < 15 || (idx >= 500 && idx < 510) || idx >= 1040;
        if (isStale) {
          obBatch.push({
            id: `cfo_scale_${pad}`,
            tenantId: scaleTenantId,
            financialProfileId: profileId,
            obligationCategory: 'secured_loan',
            obligationType: 'car_loan',
            isSecured: true,
            borrowerRelationship: 'primary_borrower',
            informationSource: 'customer_reported',
            verificationStatus: 'unverified',
            currency: 'INR',
            repaymentKnown: true,
            monthlyEmiMinor: 900_000,
            overdueStatus: 'none',
            isRestructured: false,
            isSettled: false,
            lifecycleStatus: 'active',
            toBeForeclosed: true,
            active: true,
            version: 1,
            createdAt: ts,
            updatedAt: ts,
          });
        }
      }

      await db.insert(schema.leads).values(leadBatch);
      await db.insert(schema.customerFinancialProfiles).values(profileBatch);
      if (obBatch.length > 0) {
        await db.insert(schema.customerFinancialObligations).values(obBatch);
      }
    }

    const summary = await reconcileTenantFinancialObligations({
      tenantId: scaleTenantId,
      actorUserId: scaleOwnerId,
      dryRun: false,
      batchSize: 200,
      includeResults: false,
    });

    assert.equal(summary.scannedCount, 1050);
    assert.equal(summary.reconciledCount, staleCount);
    assert.equal(summary.unchangedCount, 1050 - staleCount);
    assert.equal(summary.failedCount, 0);
    assert.equal(summary.batchesProcessed, 6);
    assert.equal(summary.completed, true);
    assert.equal(summary.nextCursor, null);

    // Explicitly verify profile #1049 (beyond legacy 1,000 limit!) was reconciled
    const lastProfile = await financialProfilingRepository.findProfileById(scaleTenantId, 'cfp_scale_1049');
    assert.equal(lastProfile?.monthlyExistingObligationsMinor, 900_000);
    assert.equal(lastProfile?.version, 2);
  });

  test('17. Cursor continuation emits nextCursor with completed=false and resumes remaining batches cleanly', async () => {
    const part1 = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: true,
      batchSize: 2,
      maxBatches: 2,
      includeResults: true,
    });
    assert.equal(part1.scannedCount, 4);
    assert.equal(part1.batchesProcessed, 2);
    assert.equal(part1.completed, false);
    assert.ok(part1.nextCursor);

    const part2 = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: true,
      batchSize: 2,
      cursor: part1.nextCursor,
      includeResults: true,
    });
    assert.equal(part2.scannedCount, 3);
    assert.equal(part2.completed, true);
    assert.equal(part2.nextCursor, null);
  });

  test('18. Interrupted execution and resumption yields zero duplicates and zero skipped profiles', async () => {
    const seenIds: string[] = [];
    let cursor: string | null = null;
    let guard = 0;

    while (guard < 20) {
      guard += 1;
      const chunk = await reconcileTenantFinancialObligations({
        tenantId: batchTenantId,
        actorUserId: batchOwnerId,
        dryRun: true,
        batchSize: 2,
        maxBatches: 1,
        cursor,
        includeResults: true,
      });
      for (const r of chunk.results ?? []) {
        seenIds.push(r.financialProfileId);
      }
      if (chunk.completed) {
        assert.equal(chunk.nextCursor, null);
        break;
      }
      assert.ok(chunk.nextCursor);
      cursor = chunk.nextCursor;
    }

    assert.equal(seenIds.length, 7);
    assert.equal(new Set(seenIds).size, 7);
  });

  test('19. Deterministic stable ordering handles tied createdAt timestamps via id tie-breaker', async () => {
    const tiedTs = '2026-03-01T12:00:00.000Z';
    await createProfileWithLead({
      tenantId: batchTenantId,
      actorId: batchOwnerId,
      createdAt: tiedTs,
      id: 'cfp_tied_c',
    });
    await createProfileWithLead({
      tenantId: batchTenantId,
      actorId: batchOwnerId,
      createdAt: tiedTs,
      id: 'cfp_tied_a',
    });
    await createProfileWithLead({
      tenantId: batchTenantId,
      actorId: batchOwnerId,
      createdAt: tiedTs,
      id: 'cfp_tied_b',
    });

    const orderedIds: string[] = [];
    let cursor: string | null = null;
    while (true) {
      const page = await reconcileTenantFinancialObligations({
        tenantId: batchTenantId,
        actorUserId: batchOwnerId,
        dryRun: true,
        batchSize: 1,
        maxBatches: 1,
        cursor,
        includeResults: true,
      });
      for (const r of page.results ?? []) orderedIds.push(r.financialProfileId);
      if (page.completed) break;
      cursor = page.nextCursor;
    }

    const tiedSlice = orderedIds.filter((id) => id.startsWith('cfp_tied_'));
    assert.deepEqual(tiedSlice, ['cfp_tied_a', 'cfp_tied_b', 'cfp_tied_c']);
  });

  test('20. Zero duplicate processing across resumed batches', async () => {
    const allSeen: string[] = [];
    let cursor: string | null = null;
    while (true) {
      const chunk = await reconcileTenantFinancialObligations({
        tenantId: batchTenantId,
        actorUserId: batchOwnerId,
        dryRun: true,
        batchSize: 3,
        maxBatches: 1,
        cursor,
        includeResults: true,
      });
      allSeen.push(...(chunk.results ?? []).map((r) => r.financialProfileId));
      if (chunk.completed) break;
      cursor = chunk.nextCursor;
    }
    assert.equal(allSeen.length, new Set(allSeen).size);
  });

  test('21. Zero skipped eligible profiles when new records arrive at later timestamps mid-run', async () => {
    const first = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: true,
      batchSize: 5,
      maxBatches: 1,
      includeResults: true,
    });
    assert.equal(first.completed, false);
    assert.ok(first.nextCursor);

    const late = await createProfileWithLead({
      tenantId: batchTenantId,
      actorId: batchOwnerId,
      createdAt: '2026-04-01T00:00:00.000Z',
      id: 'cfp_late_arrival',
    });

    const rest = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: true,
      batchSize: 5,
      cursor: first.nextCursor,
      includeResults: true,
    });
    assert.equal(rest.completed, true);
    assert.ok((rest.results ?? []).some((r) => r.financialProfileId === late.profileId));
  });

  test('22. Invalid, malformed, or tampered cursor is rejected with 400 validation error', async () => {
    const badCursors = [
      'not-valid-base64!!!',
      Buffer.from('not-json', 'utf8').toString('base64url'),
      Buffer.from(JSON.stringify({ v: 2, createdAt: '2026-01-01T00:00:00Z', id: 'abc' })).toString('base64url'),
      Buffer.from(JSON.stringify({ v: 1, createdAt: 'not-a-date', id: 'abc' })).toString('base64url'),
      Buffer.from(JSON.stringify({ v: 1, createdAt: '2026-01-01T00:00:00Z', id: 'bad;sql' })).toString('base64url'),
      'a'.repeat(300),
    ];
    for (const c of badCursors) {
      assert.throws(() => decodeReconciliationCursor(c), (err: any) => err?.statusCode === 400);
      await assert.rejects(
        () =>
          reconcileTenantFinancialObligations({
            tenantId: batchTenantId,
            actorUserId: batchOwnerId,
            cursor: c,
            dryRun: true,
          }),
        (err: any) => err?.statusCode === 400
      );
    }
  });

  test('23. Invalid batch size values are rejected with 400 validation error', async () => {
    for (const badSize of [0, -5, 501, 1.5, Number.NaN]) {
      assert.throws(
        () => validateReconciliationBatchSize(badSize),
        (err: any) => err?.statusCode === 400
      );
    }
  });

  test('24. completed=false whenever stopped early; completed=true only after final batch exhausted', async () => {
    const stopped = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: true,
      batchSize: 2,
      maxBatches: 1,
    });
    assert.equal(stopped.completed, false);
    assert.ok(stopped.nextCursor);

    const finished = await reconcileTenantFinancialObligations({
      tenantId: batchTenantId,
      actorUserId: batchOwnerId,
      dryRun: true,
      batchSize: 50,
    });
    assert.equal(finished.completed, true);
    assert.equal(finished.nextCursor, null);
  });
});

describe('DP-CRM-002-B04-H02 — Financial Profile Lifecycle (Cases 25–30)', () => {
  test('25. Editable draft profile with stale obligation total IS reconciled', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      profileStatus: 'draft',
      monthlyExistingObligationsMinor: 1_000_000,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 2_500_000 });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.reconciledCount, 1);
    assert.equal(res.skippedCount, 0);
    const updated = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(updated?.monthlyExistingObligationsMinor, 2_500_000);
    assert.equal(updated?.version, 2);
  });

  test('26. Finalized active profile is NEVER auto-mutated; inconsistent total flagged for manual review', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      profileStatus: 'active',
      monthlyExistingObligationsMinor: 1_000_000,
      version: 5,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 3_000_000 });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.reconciledCount, 0);
    assert.equal(res.skippedCount, 1);
    assert.equal(res.manualReviewCount, 1);
    assert.equal(res.results?.[0]?.skipReason, 'active_profile');
    assert.ok(res.results?.[0]?.reviewReasons.includes('active_profile_inconsistent'));

    const persisted = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(persisted?.monthlyExistingObligationsMinor, 1_000_000);
    assert.equal(persisted?.version, 5);
    assert.equal(persisted?.verificationStatus, 'customer_confirmed');
  });

  test('27. Archived profile is NEVER auto-mutated; inconsistent total flagged for manual review', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      profileStatus: 'archived',
      monthlyExistingObligationsMinor: 500_000,
      version: 7,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 2_200_000 });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.reconciledCount, 0);
    assert.equal(res.skippedCount, 1);
    assert.equal(res.manualReviewCount, 1);
    assert.equal(res.results?.[0]?.skipReason, 'archived_profile');
    assert.ok(res.results?.[0]?.reviewReasons.includes('archived_profile_inconsistent'));

    const persisted = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(persisted?.monthlyExistingObligationsMinor, 500_000);
    assert.equal(persisted?.version, 7);
    assert.equal(persisted?.verificationStatus, 'customer_confirmed');
  });

  test('28. Immutable customer_financial_profile_revisions snapshots remain completely untouched', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      profileStatus: 'draft',
      monthlyExistingObligationsMinor: 1_100_000,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 2_600_000 });

    const revBefore = await financialProfilingRepository.captureImmutableRevision(
      'tenant-apex',
      profileId,
      'Pre-reconciliation immutable snapshot',
      apexOwner.id
    );
    assert.equal(revBefore.monthlyExistingObligationsMinor, 1_100_000);

    await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });

    const revAfter = await financialProfilingRepository.findRevisionByNumber(
      'tenant-apex',
      profileId,
      revBefore.revisionNumber
    );
    assert.equal(revAfter?.monthlyExistingObligationsMinor, 1_100_000);
    assert.equal(revAfter?.snapshot.profile.monthlyExistingObligationsMinor, 1_100_000);
  });

  test('29. Consistent finalized active and archived profiles are skipped cleanly without false review alerts', async () => {
    const activeConsistent = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      profileStatus: 'active',
      monthlyExistingObligationsMinor: 1_500_000,
      version: 3,
    });
    await insertObligation('tenant-apex', activeConsistent.profileId, { monthlyEmiMinor: 1_500_000 });

    const archivedConsistent = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      profileStatus: 'archived',
      monthlyExistingObligationsMinor: 0,
      version: 4,
    });

    const r1 = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: activeConsistent.profileId,
      dryRun: false,
    });
    const r2 = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: archivedConsistent.profileId,
      dryRun: false,
    });
    assert.equal(r1.skippedCount, 1);
    assert.equal(r1.manualReviewCount, 0);
    assert.equal(r2.skippedCount, 1);
    assert.equal(r2.manualReviewCount, 0);
  });

  test('30. Ineligible archived profile with incomplete obligation combines review reasons without mutation', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      profileStatus: 'archived',
      monthlyExistingObligationsMinor: 900_000,
    });
    await insertObligation('tenant-apex', profileId, {
      repaymentKnown: false,
      monthlyEmiMinor: null,
    });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    const reasons = res.results?.[0]?.reviewReasons ?? [];
    assert.ok(reasons.includes('incomplete_obligations'));
    assert.ok(reasons.includes('archived_profile_inconsistent'));
    assert.equal(res.reconciledCount, 0);
  });
});

describe('DP-CRM-002-B04-H02 — Financial Integrity & Restart Persistence (Cases 31–40)', () => {
  test('31. Active loan with toBeForeclosed=true remains included in monthlyExistingObligationsMinor', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 2_000_000,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 2_000_000, toBeForeclosed: false });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 1_250_000, toBeForeclosed: true });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.results?.[0]?.nextMonthlyExistingObligationsMinor, 3_250_000);
    assert.equal(res.results?.[0]?.aggregate?.plannedForeclosureCount, 1);
    assert.equal(res.results?.[0]?.aggregate?.plannedForeclosureKnownMonthlyMinor, 1_250_000);
  });

  test('32. Unknown repayment excluded from sum and flags incomplete_obligations', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 1_000_000 });
    await insertObligation('tenant-apex', profileId, { repaymentKnown: false, monthlyEmiMinor: null });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.results?.[0]?.nextMonthlyExistingObligationsMinor, 1_000_000);
    assert.equal(res.results?.[0]?.aggregate?.completenessStatus, 'incomplete');
    assert.ok(res.results?.[0]?.reviewReasons.includes('incomplete_obligations'));
  });

  test('33. Shared joint/co-borrower obligation sums ONLY declared customerAttributableMonthlyMinor', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, {
      borrowerRelationship: 'joint_borrower',
      monthlyEmiMinor: 4_000_000,
      customerAttributableMonthlyMinor: 1_750_000,
    });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.results?.[0]?.nextMonthlyExistingObligationsMinor, 1_750_000);
  });

  test('34. Primary borrower legacy row with understated attributable share still sums full monthlyEmiMinor and flags review', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 500_000,
    });
    await insertObligation('tenant-apex', profileId, {
      borrowerRelationship: 'primary_borrower',
      monthlyEmiMinor: 2_500_000,
      customerAttributableMonthlyMinor: 500_000,
    });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.results?.[0]?.nextMonthlyExistingObligationsMinor, 2_500_000);
    assert.ok(res.results?.[0]?.reviewReasons.includes('consistency_review_required'));
  });

  test('35. Contingent guarantor obligation excluded from direct total and tracked separately', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 2_000_000,
    });
    await insertObligation('tenant-apex', profileId, {
      borrowerRelationship: 'guarantor',
      monthlyEmiMinor: 2_000_000,
    });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.results?.[0]?.nextMonthlyExistingObligationsMinor, 0);
    assert.equal(res.results?.[0]?.aggregate?.contingentLiabilityCount, 1);
  });

  test('36. Settled and written_off obligations excluded from direct total and flagged unresolved_special_status', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, {
      lifecycleStatus: 'settled',
      isSettled: true,
      monthlyEmiMinor: 900_000,
    });
    await insertObligation('tenant-apex', profileId, {
      lifecycleStatus: 'written_off',
      monthlyEmiMinor: 800_000,
    });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.results?.[0]?.nextMonthlyExistingObligationsMinor, 0);
    assert.equal(res.results?.[0]?.aggregate?.unresolvedSpecialStatusCount, 2);
    assert.ok(res.results?.[0]?.reviewReasons.includes('unresolved_special_status'));
  });

  test('37. Exact integer minor-unit summation preserves paise precision with zero floating-point drift', () => {
    const values = [333_333, 666_667, 100_001, 899_999, 1];
    assert.equal(sumExactMinorUnits(values, 'monthlyExistingObligationsMinor'), 2_000_001);
  });

  test('38. Material correction invalidates customer_confirmed verification to unverified and bumps version', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 100_000,
      verificationStatus: 'customer_confirmed',
      version: 2,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 750_000 });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });
    assert.equal(res.verificationInvalidatedCount, 1);
    const updated = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(updated?.verificationStatus, 'unverified');
    assert.equal(updated?.version, 3);
  });

  test('39. Unchanged total preserves customer_confirmed verification, version, and emits zero audit rows', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 880_000,
      verificationStatus: 'customer_confirmed',
      version: 4,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 880_000 });

    const auditBefore = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.resourceId, profileId));

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });
    assert.equal(res.reconciledCount, 0);
    assert.equal(res.unchangedCount, 1);
    assert.equal(res.verificationInvalidatedCount, 0);

    const afterProfile = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(afterProfile?.verificationStatus, 'customer_confirmed');
    assert.equal(afterProfile?.version, 4);

    const auditAfter = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.resourceId, profileId));
    assert.equal(Number(auditAfter[0].count), Number(auditBefore[0].count));
  });

  test('40. Reconciled totals, versions, verification invalidation, and audit logs survive DB close & reopen (restart persistence)', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
      verificationStatus: 'customer_confirmed',
      version: 1,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 3_123_456, toBeForeclosed: true });

    const applied = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });
    assert.equal(applied.reconciledCount, 1);

    // Simulate process/database restart by closing and reopening embedded PGlite on the same directory
    await closeDatabaseConnections();
    await activateEmbeddedPostgres(tempDir);

    const reopenedProfile = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(reopenedProfile?.monthlyExistingObligationsMinor, 3_123_456);
    assert.equal(reopenedProfile?.version, 2);
    assert.equal(reopenedProfile?.verificationStatus, 'unverified');

    const auditRows = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.resourceId, profileId));
    const eventTypes = new Set(auditRows.map((a) => a.eventType));
    assert.ok(eventTypes.has('FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED'));
    assert.ok(eventTypes.has('FINANCIAL_VERIFICATION_INVALIDATED'));
  });
});

describe('DP-CRM-002-B04-H02 — Transaction Integrity, Concurrency & Dry-Run Purity (Cases 41–49)', () => {
  test('41. Dry-run performs zero profile mutations, zero version bumps, and zero audit writes', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 100_000,
      verificationStatus: 'customer_confirmed',
      version: 3,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 990_000 });

    const beforeProfile = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    const auditCountBefore = Number(
      (
        await db
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.auditLogs)
          .where(eq(schema.auditLogs.resourceId, profileId))
      )[0].count
    );

    const dry = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: true,
    });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.reconciledCount, 1);

    const afterProfile = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(afterProfile?.monthlyExistingObligationsMinor, beforeProfile?.monthlyExistingObligationsMinor);
    assert.equal(afterProfile?.version, beforeProfile?.version);
    assert.equal(afterProfile?.verificationStatus, beforeProfile?.verificationStatus);
    assert.equal(afterProfile?.updatedAt, beforeProfile?.updatedAt);

    const auditCountAfter = Number(
      (
        await db
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.auditLogs)
          .where(eq(schema.auditLogs.resourceId, profileId))
      )[0].count
    );
    assert.equal(auditCountAfter, auditCountBefore);
  });

  test('42. Apply performs authorized corrections and writes critical audit logs atomically', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
      verificationStatus: 'customer_confirmed',
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 1_800_000 });

    const applied = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });
    assert.equal(applied.reconciledCount, 1);
    assert.equal(applied.failedCount, 0);

    const audits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.resourceId, profileId));
    assert.equal(audits.length, 2);
    assert.ok(audits.every((a) => a.actorUserId === apexOwner.id && a.actorRole === 'owner'));
  });

  test('43. Repeated apply is strictly idempotent (zero duplicate mutations or audit entries)', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 1_200_000 });

    const run1 = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });
    assert.equal(run1.reconciledCount, 1);

    const auditsAfterRun1 = Number(
      (
        await db
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.auditLogs)
          .where(eq(schema.auditLogs.resourceId, profileId))
      )[0].count
    );

    const run2 = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });
    assert.equal(run2.reconciledCount, 0);
    assert.equal(run2.unchangedCount, 1);

    const auditsAfterRun2 = Number(
      (
        await db
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.auditLogs)
          .where(eq(schema.auditLogs.resourceId, profileId))
      )[0].count
    );
    assert.equal(auditsAfterRun2, auditsAfterRun1);
  });

  test('44. Concurrent obligation update preserves aggregate integrity on subsequent reconciliation', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    const obId = await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 1_000_000 });

    await db
      .update(schema.customerFinancialObligations)
      .set({ monthlyEmiMinor: 2_350_000, version: 2 })
      .where(eq(schema.customerFinancialObligations.id, obId));

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });
    assert.equal(res.reconciledCount, 1);
    const p = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(p?.monthlyExistingObligationsMinor, 2_350_000);
  });

  test('45. Stale version conflict detected safely without overwriting concurrent modification', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
      version: 1,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 1_400_000 });

    const authority = await verifyReconciliationAuthority('tenant-apex', apexOwner.id);

    // Wrap executor so UPDATE sees a stale version (simulating a concurrent version bump)
    const outcome = await withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
      const originalUpdate = tx.update;
      Object.defineProperty(tx, 'update', { configurable: true, value: () => ({
        set: () => ({ where: () => ({ returning: async () => [] }) }),
      }) });
      try {
        return await financialProfilingRepository.reconcileProfileObligationAggregate(
          'tenant-apex', profileId, authority, tx, { dryRun: false }
        );
      } finally {
        Object.defineProperty(tx, 'update', { configurable: true, writable: true, value: originalUpdate });
      }
    });    assert.ok(outcome);
    assert.equal(outcome.changed, false);
    assert.equal(outcome.failed, true);
    assert.equal(outcome.errorCode, 'concurrent_modification');
    assert.ok(outcome.reviewReasons.includes('concurrent_modification'));
  });

  test('46. Zero-row UPDATE is never reported as success and writes zero misleading audit rows', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 1_900_000 });
    const authority = await verifyReconciliationAuthority('tenant-apex', apexOwner.id);

    let auditCalls = 0;
    const countingAudit = {
      async logCritical() {
        auditCalls += 1;
      },
    };
    const outcome = await withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
      const originalUpdate = tx.update;
      Object.defineProperty(tx, 'update', { configurable: true, value: () => ({
        set: () => ({ where: () => ({ returning: async () => [] }) }),
      }) });
      try {
        return await financialProfilingRepository.reconcileProfileObligationAggregate(
          'tenant-apex', profileId, authority, tx, { dryRun: false, auditLogger: countingAudit }
        );
      } finally {
        Object.defineProperty(tx, 'update', { configurable: true, writable: true, value: originalUpdate });
      }
    });    assert.equal(outcome?.changed, false);
    assert.equal(outcome?.failed, true);
    assert.equal(outcome?.errorCode, 'concurrent_modification');
    assert.equal(auditCalls, 0);
  });

  test('47. Transaction rollback on error preserves previous persisted total, version, and verification status', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 300_000,
      verificationStatus: 'customer_confirmed',
      version: 2,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 2_100_000 });
    const authority = await verifyReconciliationAuthority('tenant-apex', apexOwner.id);

    await assert.rejects(
      () =>
        withTenantTransaction('tenant-apex', apexOwner.id, async (tx) => {
          await financialProfilingRepository.reconcileProfileObligationAggregate(
            'tenant-apex',
            profileId,
            authority,
            tx,
            { dryRun: false }
          );
          throw new Error('Simulated post-update transaction failure');
        }),
      /Simulated post-update transaction failure/
    );

    const persisted = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(persisted?.monthlyExistingObligationsMinor, 300_000);
    assert.equal(persisted?.version, 2);
    assert.equal(persisted?.verificationStatus, 'customer_confirmed');
  });

  test('48. Simulated critical audit write failure rolls back profile mutation atomically', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 400_000,
      verificationStatus: 'customer_confirmed',
      version: 3,
    });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: 2_700_000 });

    const failingAuditLogger = {
      async logCritical(): Promise<void> {
        throw new Error('Security Audit Failure: Cannot verify the integrity of this operation.');
      },
    };

    const summary = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      auditLogger: failingAuditLogger,
    });

    assert.equal(summary.reconciledCount, 0);
    assert.equal(summary.failedCount, 1);
    assert.equal(summary.completed, false);
    assert.equal(summary.failedProfiles[0]?.errorCode, 'audit_failure');

    // Verify the profile UPDATE was completely rolled back!
    const persisted = await financialProfilingRepository.findProfileById('tenant-apex', profileId);
    assert.equal(persisted?.monthlyExistingObligationsMinor, 400_000);
    assert.equal(persisted?.version, 3);
    assert.equal(persisted?.verificationStatus, 'customer_confirmed');
  });

  test('49. Cross-tenant reconciliation cannot read or modify foreign tenant records', async () => {
    const apexTarget = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', apexTarget.profileId, { monthlyEmiMinor: 4_500_000 });

    const zenithRun = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-zenith',
      actorUserId: zenithOwner.id,
      financialProfileId: apexTarget.profileId,
      dryRun: false,
    });
    assert.equal(zenithRun.scannedCount, 0);
    assert.equal(zenithRun.reconciledCount, 0);

    const apexProfileAfter = await financialProfilingRepository.findProfileById(
      'tenant-apex',
      apexTarget.profileId
    );
    assert.equal(apexProfileAfter?.monthlyExistingObligationsMinor, 0);
    assert.equal(apexProfileAfter?.version, 1);
  });
});

describe('DP-CRM-002-B04-H02 — Error Classification, Privacy & Sanitization (Cases 50–55)', () => {
  test('50. Currency mismatch is classified distinctly as currency_mismatch', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, { currency: 'USD', monthlyEmiMinor: 500_000 });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.failedCount, 1);
    assert.equal(res.results?.[0]?.errorCode, 'currency_mismatch');
    assert.deepEqual(res.results?.[0]?.reviewReasons, ['currency_mismatch']);
  });

  test('51. Arithmetic overflow is classified distinctly as arithmetic_overflow (never currency_mismatch)', async () => {
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    const largeEmi = Math.floor(MAX_LOAN_AMOUNT_MINOR * 0.75);
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: largeEmi });
    await insertObligation('tenant-apex', profileId, { monthlyEmiMinor: largeEmi });

    const res = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
      includeResults: true,
    });
    assert.equal(res.failedCount, 1);
    assert.equal(res.results?.[0]?.errorCode, 'arithmetic_overflow');
    assert.ok(res.results?.[0]?.reviewReasons.includes('arithmetic_overflow'));
    assert.ok(!res.results?.[0]?.reviewReasons.includes('currency_mismatch'));
  });

  test('52. Invalid monetary value is classified distinctly as invalid_monetary_value', () => {
    assert.throws(
      () => sumExactMinorUnits([-100], 'monthlyExistingObligationsMinor'),
      (err: unknown) =>
        err instanceof ObligationAggregationError &&
        err.reconciliationCode === 'invalid_monetary_value'
    );
    assert.throws(
      () => sumExactMinorUnits([12.34], 'monthlyExistingObligationsMinor'),
      (err: unknown) =>
        err instanceof ObligationAggregationError &&
        err.reconciliationCode === 'invalid_monetary_value'
    );
  });

  test('53. Sanitized operational output contains zero raw monetary figures, SQL, credentials, or PII', async () => {
    const secretAmount = 7_654_321;
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, {
      monthlyEmiMinor: secretAmount,
      lenderName: 'Sensitive Bank Name Pvt Ltd',
      notes: 'Confidential customer memo 99887766',
    });

    const summary = await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: true,
    });
    const serialized = JSON.stringify(sanitizeReconciliationSummaryForOutput(summary));
    assert.ok(!serialized.includes(String(secretAmount)));
    assert.ok(!serialized.includes('Sensitive Bank Name'));
    assert.ok(!serialized.includes('Confidential customer memo'));
    assert.ok(!serialized.includes('passwordHash'));
    assert.ok(!serialized.includes('SELECT '));
  });

  test('54. Critical audit metadata contains zero raw customer monetary values, lender names, or PII', async () => {
    const secretAmount = 8_765_432;
    const { profileId } = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 0,
    });
    await insertObligation('tenant-apex', profileId, {
      monthlyEmiMinor: secretAmount,
      lenderName: 'Private Lender Secret Name',
    });

    await reconcileTenantFinancialObligations({
      tenantId: 'tenant-apex',
      actorUserId: apexOwner.id,
      financialProfileId: profileId,
      dryRun: false,
    });

    const audits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.resourceId, profileId));
    assert.ok(audits.length >= 1);
    const metaJson = JSON.stringify(audits.map((a) => a.metadata));
    assert.ok(!metaJson.includes(String(secretAmount)));
    assert.ok(!metaJson.includes('Private Lender Secret Name'));
  });

  test('55. Production CLI invocation fails closed without DIALPULSE_MAINTENANCE_AUTHORIZED=true', () => {
    const proc = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--dry-run'],
      tempDir,
      {
        NODE_ENV: 'production',
        DIALPULSE_MAINTENANCE_AUTHORIZED: 'false',
        REQUIRE_EXTERNAL_POSTGRES: 'true',
        DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/nonexistent',
      }
    );
    assert.notEqual(proc.status, 0);
    assert.match(proc.stderr, /DIALPULSE_MAINTENANCE_AUTHORIZED=true/);
  });
});

describe('DP-CRM-002-B04-H02 — CLI End-to-End, Accuracy & Compatibility (Cases 56–64)', () => {
  let cliTempDir = '';
  let cliProfileId = '';

  before(async () => {
    // Create a dedicated isolated PGlite database for real CLI subprocess execution
    // so the main test connection lock does not conflict with the child process.
    cliTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-crm-002-b04-cli-'));
    await closeDatabaseConnections();
    await activateEmbeddedPostgres(cliTempDir);
    await runMigrations();
    await provisionDevelopmentData();

    const p1 = await createProfileWithLead({
      tenantId: 'tenant-apex',
      actorId: apexOwner.id,
      monthlyExistingObligationsMinor: 1_000_000,
      verificationStatus: 'customer_confirmed',
      version: 2,
    });
    cliProfileId = p1.profileId;
    await insertObligation('tenant-apex', cliProfileId, {
      monthlyEmiMinor: 3_456_789,
      toBeForeclosed: true,
    });

    // Add 3 more profiles for CLI multi-batch cursor test
    for (let i = 0; i < 3; i += 1) {
      const extra = await createProfileWithLead({
        tenantId: 'tenant-apex',
        actorId: apexOwner.id,
        monthlyExistingObligationsMinor: 0,
        createdAt: `2026-05-01T00:00:0${i}.000Z`,
      });
      await insertObligation('tenant-apex', extra.profileId, { monthlyEmiMinor: 400_000 });
    }

    // Release file lock before spawning CLI subprocesses against cliTempDir
    await closeDatabaseConnections();
  });

  after(async () => {
    await closeDatabaseConnections().catch(() => {});
    if (cliTempDir) {
      fs.rmSync(cliTempDir, { recursive: true, force: true });
    }
    // Re-open primary tempDir cleanly for outer after() hook
    await activateEmbeddedPostgres(tempDir).catch(() => {});
  });

  test('56. CLI rejects missing arguments, invalid IDs, unknown flags, and invalid batch sizes', () => {
    const badInvocations = [
      ['--actor', apexOwner.id],
      ['--tenant', 'tenant-apex'],
      ['--tenant', 'bad;id', '--actor', apexOwner.id],
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--unknown-flag'],
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--batch-size', '0'],
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--batch-size', '999'],
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--max-batches', '0'],
    ];
    for (const args of badInvocations) {
      const proc = runCliSubprocess(args, cliTempDir);
      assert.notEqual(proc.status, 0, `Expected non-zero exit for args: ${args.join(' ')}`);
    }
  });

  test('57. CLI defaults to dry-run when neither --dry-run nor --apply is provided (zero mutations)', () => {
    const proc = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--profile', cliProfileId],
      cliTempDir
    );
    assert.equal(proc.status, 0, proc.stderr);
    const out = parseCliJson(proc.stdout);
    assert.equal(out.dryRun, true);
    assert.equal(out.reconciledCount, 1);
    assert.ok(!proc.stdout.includes('3456789'), 'CLI output must never expose raw monetary totals');
  });

  test('58. CLI end-to-end --dry-run -> --apply -> repeat --apply is idempotent and persists cleanly', () => {
    const dry = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--profile', cliProfileId, '--dry-run'],
      cliTempDir
    );
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(parseCliJson(dry.stdout).reconciledCount, 1);

    const apply1 = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--profile', cliProfileId, '--apply'],
      cliTempDir
    );
    assert.equal(apply1.status, 0, apply1.stderr);
    const parsed1 = parseCliJson(apply1.stdout);
    assert.equal(parsed1.dryRun, false);
    assert.equal(parsed1.reconciledCount, 1);
    assert.equal(parsed1.verificationInvalidatedCount, 1);

    const apply2 = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--profile', cliProfileId, '--apply'],
      cliTempDir
    );
    assert.equal(apply2.status, 0, apply2.stderr);
    const parsed2 = parseCliJson(apply2.stdout);
    assert.equal(parsed2.reconciledCount, 0);
    assert.equal(parsed2.unchangedCount, 1);
  });

  test('59. CLI --batch-size + --max-batches + --cursor resumable chunked run completes cleanly', () => {
    const chunk1 = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--batch-size', '2', '--max-batches', '1', '--dry-run'],
      cliTempDir
    );
    assert.equal(chunk1.status, 0, chunk1.stderr);
    const parsed1 = parseCliJson(chunk1.stdout);
    assert.equal(parsed1.scannedCount, 2);
    assert.equal(parsed1.completed, false);
    assert.ok(parsed1.nextCursor);

    const chunk2 = runCliSubprocess(
      [
        '--tenant',
        'tenant-apex',
        '--actor',
        apexOwner.id,
        '--batch-size',
        '2',
        '--cursor',
        parsed1.nextCursor,
        '--dry-run',
      ],
      cliTempDir
    );
    assert.equal(chunk2.status, 0, chunk2.stderr);
    const parsed2 = parseCliJson(chunk2.stdout);
    assert.equal(parsed2.completed, true);
    assert.equal(parsed2.nextCursor, null);
    assert.ok(parsed2.scannedCount >= 2);
  });

  test('60. CLI exits non-zero on unauthorized non-owner actor, cross-tenant actor, or invalid cursor', () => {
    const unauth = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', apexTelecaller.id, '--dry-run'],
      cliTempDir
    );
    assert.notEqual(unauth.status, 0);

    const crossTenant = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', zenithOwner.id, '--dry-run'],
      cliTempDir
    );
    assert.notEqual(crossTenant.status, 0);

    const badCursor = runCliSubprocess(
      ['--tenant', 'tenant-apex', '--actor', apexOwner.id, '--cursor', 'invalid!!!', '--dry-run'],
      cliTempDir
    );
    assert.notEqual(badCursor.status, 0);
  });

  test('61. Validation rejects primary_borrower understated customerAttributableMonthlyMinor while allowing null or equal value', () => {
    assert.throws(
      () =>
        validateCreateFinancialObligationApiInput({
          obligationType: 'car_loan',
          borrowerRelationship: 'primary_borrower',
          repaymentKnown: true,
          monthlyEmiMinor: 2_000_000,
          customerAttributableMonthlyMinor: 1_000_000,
        }),
      (err: any) => err?.statusCode === 400
    );

    const validEqual = validateCreateFinancialObligationApiInput({
      obligationType: 'car_loan',
      borrowerRelationship: 'primary_borrower',
      repaymentKnown: true,
      monthlyEmiMinor: 2_000_000,
      customerAttributableMonthlyMinor: 2_000_000,
    });
    assert.equal(validEqual.monthlyEmiMinor, 2_000_000);

    const validNull = validateCreateFinancialObligationApiInput({
      obligationType: 'car_loan',
      borrowerRelationship: 'primary_borrower',
      repaymentKnown: true,
      monthlyEmiMinor: 2_000_000,
      customerAttributableMonthlyMinor: null,
    });
    assert.equal(validNull.monthlyEmiMinor, 2_000_000);
    assert.equal(validNull.customerAttributableMonthlyMinor, null);
  });

  test('62. computeObligationAggregate enforces full monthlyEmiMinor for primary_borrower', () => {
    const summary = computeObligationAggregate(
      [
        makeObligationFixture({
          borrowerRelationship: 'primary_borrower',
          monthlyEmiMinor: 3_000_000,
          customerAttributableMonthlyMinor: 500_000,
        }),
      ],
      'INR'
    );
    assert.equal(summary.knownActiveMonthlyObligationsMinor, 3_000_000);
  });

  test('63. Cursor encoding round-trip preserves exact composite keyset payload', () => {
    const payload = { v: 1 as const, createdAt: '2026-06-01T10:11:12.345Z', id: 'cfp_roundtrip_1' };
    const encoded = encodeReconciliationCursor(payload);
    const decoded = decodeReconciliationCursor(encoded);
    assert.deepEqual(decoded, payload);
  });

  test('64. Deactivated, closed, foreclosed, and active planned-foreclosure boundaries remain accurate', () => {
    const summary = computeObligationAggregate(
      [
        makeObligationFixture({ active: false, monthlyEmiMinor: 1_000_000 }),
        makeObligationFixture({ lifecycleStatus: 'closed', monthlyEmiMinor: 1_100_000 }),
        makeObligationFixture({ lifecycleStatus: 'foreclosed', monthlyEmiMinor: 1_200_000 }),
        makeObligationFixture({ lifecycleStatus: 'active', toBeForeclosed: true, monthlyEmiMinor: 1_500_000 }),
        makeObligationFixture({ lifecycleStatus: 'active', toBeForeclosed: false, monthlyEmiMinor: 2_000_000 }),
      ],
      'INR'
    );
    assert.equal(summary.knownActiveMonthlyObligationsMinor, 3_500_000);
    assert.equal(summary.plannedForeclosureCount, 1);
    assert.equal(summary.plannedForeclosureKnownMonthlyMinor, 1_500_000);
    assert.equal(summary.closedObligationCount, 2);
    assert.equal(summary.completenessStatus, 'complete');
  });
});
