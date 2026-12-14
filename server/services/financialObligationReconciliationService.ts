import { withTenantTransaction } from '../db/client';
import { AppError } from '../middleware/errorHandler';
import { financialProfilingRepository } from '../repositories/financialProfilingRepository';
import {
  verifyReconciliationAuthority,
  SAFE_RECONCILIATION_ID_RE,
} from '../security/reconciliationAuthority';
import { auditService } from './auditService';
import type {
  ObligationReconciliationChangedProfileMeta,
  ObligationReconciliationCursorPayload,
  ObligationReconciliationErrorCode,
  ObligationReconciliationFailedProfileMeta,
  ObligationReconciliationManualReviewMeta,
  ObligationReconciliationProfileResult,
  ObligationReconciliationSummary,
} from '../../src/types';

export { verifyReconciliationAuthority } from '../security/reconciliationAuthority';

export const DEFAULT_RECONCILIATION_BATCH_SIZE = 100;
export const MAX_RECONCILIATION_BATCH_SIZE = 500;
const MAX_CURSOR_LENGTH = 256;
const MAX_SUMMARY_DETAIL_ITEMS = 500;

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
  if (err instanceof AppError && err.category === 'AUTHORIZATION_ERROR') return 'authorization_failure';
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
              auditLogger: params.auditLogger,
            }
          )
      );
      if (outcome) {
        recordOutcome(outcome);
      }
    } catch (err) {
      const errorCode = classifyUnexpectedError(err);
      if (errorCode === 'authorization_failure') throw err;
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
      async (tx) => {
        await verifyReconciliationAuthority(authority.tenantId, authority.actorUserId, { requestId: authority.securityContext.requestId });
        return financialProfilingRepository.listProfileKeysForReconciliationBatch(
          authority.tenantId,
          { batchSize, cursor: currentCursor },
          tx
        );
      }
    );

    if (batch.items.length === 0) {
      nextCursor = null;
      completed = failedCount === 0;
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
      completed = failedCount === 0;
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
