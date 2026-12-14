import crypto from 'crypto';
import { and, eq } from 'drizzle-orm';
import { withTenantTransaction } from '../db/client';
import * as schema from '../db/schema';
import { AppError } from '../middleware/errorHandler';
import { financialProfilingRepository } from '../repositories/financialProfilingRepository';
import { classifyIdentity } from '../security/identity';
import {
  createVerifiedReconciliationAuthority,
  SAFE_RECONCILIATION_ID_RE,
  type VerifiedReconciliationAuthority,
} from '../security/reconciliationAuthority';
import { auditService } from './auditService';
import { normalizeRoleName, tenantConfigService } from './tenantConfigService';
import type {
  ObligationReconciliationChangedProfileMeta,
  ObligationReconciliationCursorPayload,
  ObligationReconciliationErrorCode,
  ObligationReconciliationFailedProfileMeta,
  ObligationReconciliationManualReviewMeta,
  ObligationReconciliationProfileResult,
  ObligationReconciliationSummary,
  SecurityContext,
} from '../../src/types';

export const DEFAULT_RECONCILIATION_BATCH_SIZE = 100;
export const MAX_RECONCILIATION_BATCH_SIZE = 500;
const MAX_CURSOR_LENGTH = 256;
const MAX_SUMMARY_DETAIL_ITEMS = 500;
const DISABLED_ROLE_NAMES = new Set(['disabled', 'inactive', 'suspended', 'revoked', 'deleted']);

export function validateReconciliationBatchSize(value: unknown): number {
  if (value === undefined || value === null) {
    return DEFAULT_RECONCILIATION_BATCH_SIZE;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_RECONCILIATION_BATCH_SIZE) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `Reconciliation batchSize must be an integer between 1 and ${MAX_RECONCILIATION_BATCH_SIZE}`
    );
  }
  return value;
}

export function validateReconciliationMaxBatches(value: unknown): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100000) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'Reconciliation maxBatches must be a positive integer'
    );
  }
  return value;
}

export function encodeReconciliationCursor(payload: ObligationReconciliationCursorPayload): string {
  const json = JSON.stringify({
    v: 1,
    createdAt: payload.createdAt,
    id: payload.id,
  });
  return Buffer.from(json, 'utf8').toString('base64url');
}

export function decodeReconciliationCursor(cursor: string): ObligationReconciliationCursorPayload {
  if (typeof cursor !== 'string' || cursor.length === 0 || cursor.length > MAX_CURSOR_LENGTH) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reconciliation cursor');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reconciliation cursor');
  }

  let parsed: unknown;
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    parsed = JSON.parse(raw);
  } catch {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reconciliation cursor');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reconciliation cursor');
  }

  const record = parsed as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 3 || !keys.every((k) => k === 'v' || k === 'createdAt' || k === 'id')) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reconciliation cursor');
  }

  const { v, createdAt, id } = record;
  if (v !== 1 || typeof createdAt !== 'string' || typeof id !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reconciliation cursor');
  }
  if (!SAFE_RECONCILIATION_ID_RE.test(id)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reconciliation cursor');
  }
  if (createdAt.length < 10 || createdAt.length > 64 || Number.isNaN(Date.parse(createdAt))) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reconciliation cursor');
  }

  return { v: 1, createdAt, id };
}

function authDenied(): never {
  throw new AppError('AUTHORIZATION_ERROR', 403, 'Reconciliation authorization failed');
}

function isActorAccountDisabled(user: typeof schema.users.$inferSelect): boolean {
  const rawRole = String(user.role || '').trim().toLowerCase();
  if (!rawRole || DISABLED_ROLE_NAMES.has(rawRole)) {
    return true;
  }
  const passwordHash = typeof user.passwordHash === 'string' ? user.passwordHash.trim() : '';
  if (!passwordHash || passwordHash.toLowerCase().startsWith('disabled:')) {
    return true;
  }
  return false;
}

/**
 * Resolves and verifies tenant and actor authority strictly from authoritative PostgreSQL
 * records (`tenants`, `users`, and effective tenant RBAC permissions) inside a tenant-scoped
 * RLS transaction. Never trusts caller-supplied roles or hardcoded ownership assertions.
 */
export async function verifyReconciliationAuthority(
  tenantId: string,
  actorUserId: string,
  options: {
    executor?: any;
    requestId?: string;
  } = {}
): Promise<VerifiedReconciliationAuthority> {
  if (!SAFE_RECONCILIATION_ID_RE.test(tenantId) || !SAFE_RECONCILIATION_ID_RE.test(actorUserId)) {
    authDenied();
  }

  const runVerification = async (tx: any): Promise<VerifiedReconciliationAuthority> => {
    const tenantRows = await tx
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, tenantId))
      .limit(1);

    const tenant = tenantRows[0];
    if (!tenant || tenant.status !== 'active') {
      authDenied();
    }

    const userRows = await tx
      .select()
      .from(schema.users)
      .where(and(eq(schema.users.tenantId, tenantId), eq(schema.users.id, actorUserId)))
      .limit(1);

    const user = userRows[0];
    if (!user) {
      authDenied();
    }

    // Reject cross-tenant, platform staff, disabled/passwordless, and non-owner accounts
    if (user.tenantId !== tenantId) {
      authDenied();
    }
    if (Boolean(user.isPlatformStaff) || classifyIdentity(user) !== 'tenant') {
      authDenied();
    }
    if (isActorAccountDisabled(user)) {
      authDenied();
    }

    const canonicalRole = normalizeRoleName(user.role);
    if (canonicalRole !== 'owner') {
      authDenied();
    }

    const effectivePerm = await tenantConfigService.getEffectiveRolePermission(
      canonicalRole,
      tenantId,
      tx
    );
    const effectiveActions: string[] = Array.isArray(effectivePerm?.actions)
      ? (effectivePerm.actions as string[])
      : [];
    if (
      !effectivePerm ||
      effectivePerm.scope !== 'COMPANY' ||
      !effectiveActions.includes('EDIT') ||
      !effectiveActions.includes('MANAGE_USERS') ||
      !effectiveActions.includes('MANAGE_POLICY')
    ) {
      authDenied();
    }

    const securityContext: SecurityContext = {
      tenantId: tenant.id,
      actorUserId: user.id,
      actorRole: 'owner',
      actorTenantId: tenant.id,
      actorTeamId: user.teamId ?? undefined,
      isPlatformStaff: false,
      impersonating: false,
      mfaSetupOnly: false,
      ipAddress: '127.0.0.1',
      userAgent: 'dialpulse-obligation-reconciliation',
      requestId: options.requestId || `reconcile_cfo_${crypto.randomUUID().slice(0, 12)}`,
    };

    return createVerifiedReconciliationAuthority({
      tenantId: tenant.id,
      actorUserId: user.id,
      securityContext,
    });
  };

  if (options.executor) {
    return runVerification(options.executor);
  }
  return withTenantTransaction(tenantId, actorUserId, runVerification);
}

export interface ReconcileTenantObligationsParams {
  tenantId: string;
  actorUserId: string;
  financialProfileId?: string | null;
  dryRun?: boolean;
  batchSize?: number;
  cursor?: string | null;
  maxBatches?: number | null;
  includeResults?: boolean;
  requestId?: string;
  auditLogger?: Pick<typeof auditService, 'logCritical'>;
}

function classifyUnexpectedError(err: unknown): ObligationReconciliationErrorCode {
  if (err instanceof Error && err.message.includes('Security Audit Failure')) {
    return 'audit_failure';
  }
  return 'database_failure';
}

/**
 * Executes authorized, tenant-scoped, bounded, resumable keyset-paginated obligation
 * aggregate reconciliation.
 *
 * - Verifies tenant and owner actor directly against PostgreSQL BEFORE reading or mutating
 *   any financial profile (for both `--dry-run` and `--apply`).
 * - Processes profiles across all batches (no silent 1,000-profile cutoff) using deterministic
 *   `(created_at ASC, id ASC)` keyset pagination.
 * - Executes each profile inside its own bounded tenant RLS transaction so optimistic version
 *   updates and critical audit writes commit or roll back atomically without long lock holds.
 * - Streams counts with bounded summary metadata so large tenants do not exhaust memory.
 */
export async function reconcileTenantFinancialObligations(
  params: ReconcileTenantObligationsParams
): Promise<ObligationReconciliationSummary> {
  const dryRun = params.dryRun !== false;
  const batchSize = validateReconciliationBatchSize(params.batchSize);
  const maxBatches = validateReconciliationMaxBatches(params.maxBatches);
  const initialCursor = params.cursor ? decodeReconciliationCursor(params.cursor) : null;
  const financialProfileId = params.financialProfileId ?? null;

  if (financialProfileId !== null && !SAFE_RECONCILIATION_ID_RE.test(financialProfileId)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid financialProfileId identifier');
  }

  // Mandatory authoritative DB authorization gate BEFORE reading or modifying any financial data
  const authority = await verifyReconciliationAuthority(params.tenantId, params.actorUserId, {
    requestId: params.requestId,
  });

  const changedProfiles: ObligationReconciliationChangedProfileMeta[] = [];
  const manualReviewProfiles: ObligationReconciliationManualReviewMeta[] = [];
  const failedProfiles: ObligationReconciliationFailedProfileMeta[] = [];
  const results: ObligationReconciliationProfileResult[] = [];
  let summaryTruncated = false;

  let scannedCount = 0;
  let reconciledCount = 0;
  let unchangedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let verificationInvalidatedCount = 0;
  let manualReviewCount = 0;
  let batchesProcessed = 0;

  const recordOutcome = (result: ObligationReconciliationProfileResult) => {
    scannedCount += 1;
    if (params.includeResults) {
      results.push(result);
    }

    if (result.failed) {
      failedCount += 1;
      if (failedProfiles.length < MAX_SUMMARY_DETAIL_ITEMS) {
        failedProfiles.push({
          financialProfileId: result.financialProfileId,
          errorCode: result.errorCode ?? 'database_failure',
        });
      } else {
        summaryTruncated = true;
      }
    } else if (result.skipped) {
      skippedCount += 1;
    } else if (result.changed) {
      reconciledCount += 1;
      if (changedProfiles.length < MAX_SUMMARY_DETAIL_ITEMS) {
        changedProfiles.push({
          financialProfileId: result.financialProfileId,
          previousProfileVersion: result.previousProfileVersion,
          nextProfileVersion: result.nextProfileVersion,
          verificationInvalidated: result.verificationInvalidated,
        });
      } else {
        summaryTruncated = true;
      }
    } else {
      unchangedCount += 1;
    }

    if (result.verificationInvalidated) {
      verificationInvalidatedCount += 1;
    }

    if (result.manualReviewRequired) {
      manualReviewCount += 1;
      if (manualReviewProfiles.length < MAX_SUMMARY_DETAIL_ITEMS) {
        manualReviewProfiles.push({
          financialProfileId: result.financialProfileId,
          profileStatus: result.profileStatus,
          reviewReasons: result.reviewReasons,
        });
      } else {
        summaryTruncated = true;
      }
    }
  };

  const runProfileInAtomicTransaction = async (profileId: string): Promise<void> => {
    try {
      const outcome = await withTenantTransaction(
        authority.tenantId,
        authority.actorUserId,
        async (tx) =>
          financialProfilingRepository.reconcileProfileObligationAggregate(
            authority.tenantId,
            profileId,
            authority,
            tx,
            {
              dryRun,
              writeAudit: !dryRun,
              auditLogger: params.auditLogger,
            }
          )
      );
      if (outcome) {
        recordOutcome(outcome);
      }
    } catch (err) {
      const errorCode = classifyUnexpectedError(err);
      scannedCount += 1;
      failedCount += 1;
      if (failedProfiles.length < MAX_SUMMARY_DETAIL_ITEMS) {
        failedProfiles.push({
          financialProfileId: profileId,
          errorCode,
        });
      } else {
        summaryTruncated = true;
      }
    }
  };

  // Single-profile reconciliation path
  if (financialProfileId) {
    batchesProcessed = 1;
    await runProfileInAtomicTransaction(financialProfileId);
    return {
      tenantId: authority.tenantId,
      dryRun,
      scannedCount,
      reconciledCount,
      unchangedCount,
      skippedCount,
      failedCount,
      verificationInvalidatedCount,
      manualReviewCount,
      batchesProcessed,
      batchSize: 1,
      nextCursor: null,
      completed: failedCount === 0,
      changedProfiles,
      manualReviewProfiles,
      failedProfiles,
      summaryTruncated,
      ...(params.includeResults ? { results } : {}),
    };
  }

  // Tenant-wide bounded, resumable keyset-paginated batch processing
  let currentCursor: ObligationReconciliationCursorPayload | null = initialCursor;
  let nextCursor: string | null = null;
  let completed = false;

  while (true) {
    if (maxBatches !== null && batchesProcessed >= maxBatches) {
      completed = false;
      break;
    }

    const batch = await withTenantTransaction(
      authority.tenantId,
      authority.actorUserId,
      async (tx) =>
        financialProfilingRepository.listProfileKeysForReconciliationBatch(
          authority.tenantId,
          { batchSize, cursor: currentCursor },
          tx
        )
    );

    if (batch.items.length === 0) {
      nextCursor = null;
      completed = true;
      break;
    }

    batchesProcessed += 1;
    let lastItem: { id: string; createdAt: string } | null = null;
    for (const item of batch.items) {
      lastItem = item;
      await runProfileInAtomicTransaction(item.id);
    }

    if (!batch.hasMore) {
      nextCursor = null;
      completed = true;
      break;
    }

    currentCursor = {
      v: 1,
      createdAt: lastItem!.createdAt,
      id: lastItem!.id,
    };
    nextCursor = encodeReconciliationCursor(currentCursor);
  }

  return {
    tenantId: authority.tenantId,
    dryRun,
    scannedCount,
    reconciledCount,
    unchangedCount,
    skippedCount,
    failedCount,
    verificationInvalidatedCount,
    manualReviewCount,
    batchesProcessed,
    batchSize,
    nextCursor,
    completed,
    changedProfiles,
    manualReviewProfiles,
    failedProfiles,
    summaryTruncated,
    ...(params.includeResults ? { results } : {}),
  };
}

/**
 * Strips any raw customer financial figures, SQL details, or PII from operational output.
 */
export function sanitizeReconciliationSummaryForOutput(summary: ObligationReconciliationSummary) {
  return {
    tenantId: summary.tenantId,
    dryRun: summary.dryRun,
    scannedCount: summary.scannedCount,
    reconciledCount: summary.reconciledCount,
    unchangedCount: summary.unchangedCount,
    skippedCount: summary.skippedCount,
    failedCount: summary.failedCount,
    verificationInvalidatedCount: summary.verificationInvalidatedCount,
    manualReviewCount: summary.manualReviewCount,
    batchesProcessed: summary.batchesProcessed,
    batchSize: summary.batchSize,
    nextCursor: summary.nextCursor,
    completed: summary.completed,
    summaryTruncated: summary.summaryTruncated,
    changedProfiles: summary.changedProfiles,
    manualReviewProfiles: summary.manualReviewProfiles,
    failedProfiles: summary.failedProfiles,
  };
}
