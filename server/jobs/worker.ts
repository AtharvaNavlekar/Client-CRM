import { Worker, Job, UnrecoverableError } from 'bullmq';
import type { Redis } from 'ioredis';
import fs from 'fs';
import { sql } from 'drizzle-orm';
import * as dotenv from 'dotenv';
dotenv.config();

import { createBullMQWorkerConnection } from '../infrastructure/redis';
import { jobRepository } from '../repositories/jobRepository';
import { boundJob } from './authorization';
import { JobType, JobPayload } from './types';
import { CRM_QUEUE_NAME } from './queue';
import { processExportLeads } from './processors/exportLeads';
import { processImportLeads } from './processors/importLeads';
import { processBulkUpdate } from './processors/bulkUpdate';
import { logger } from '../infrastructure/logger';
import { jobProcessedCount, jobFailedCount, jobDuration } from '../infrastructure/metrics';
import { db, closeDatabaseConnections, verifyRuntimeDatabaseRoles } from '../db/client';

/**
 * Strips stack traces, file paths, connection URLs, tokens, and excessive detail
 * before persisting job error details to PostgreSQL.
 */
export function sanitizeJobErrorDetails(
  error: any,
  meta: { attemptsMade: number; maxAttempts: number; unrecoverable: boolean }
): { code: string; message: string; attemptsMade: number; maxAttempts: number } {
  const rawMessage = typeof error?.message === 'string' ? error.message : 'Background job failed.';
  const cleanMessage = rawMessage
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED_URL]')
    .replace(/rediss?:\/\/\S+/gi, '[REDACTED_URL]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:\+?\d[\d\s\-()]{7,}\d)\b/g, '[REDACTED_PHONE]')
    .replace(/\s+at\s+.*$/gs, '')
    .trim()
    .slice(0, 300);

  const code =
    typeof error?.code === 'string' && /^[A-Z0-9_]{2,64}$/.test(error.code)
      ? error.code
      : meta.unrecoverable
        ? 'JOB_REJECTED'
        : 'JOB_EXECUTION_FAILED';

  return {
    code,
    message: cleanMessage || 'Background job failed.',
    attemptsMade: meta.attemptsMade,
    maxAttempts: meta.maxAttempts
  };
}

/**
 * Pure helper computing next persisted status for a failed BullMQ attempt.
 * Inside a BullMQ processor catch block, `job.attemptsMade` reflects prior failed
 * attempts (0-indexed), so the just-failed attempt count is `attemptsMade + 1`.
 */
export function resolveFailedJobStatus(params: {
  attemptsMadeBeforeIncrement: number;
  maxAttempts: number;
  unrecoverable: boolean;
}): { status: 'RETRYING' | 'FAILED'; completedAttempts: number; isTerminal: boolean } {
  const maxAttempts = Math.max(1, params.maxAttempts || 1);
  const completedAttempts = Math.max(1, (params.attemptsMadeBeforeIncrement || 0) + 1);
  const isTerminal = params.unrecoverable || completedAttempts >= maxAttempts;
  return {
    status: isTerminal ? 'FAILED' : 'RETRYING',
    completedAttempts,
    isTerminal
  };
}

async function verifyDatabaseReady(timeoutMs = 10000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: any = null;
  while (Date.now() < deadline) {
    try {
      await db.execute(sql`SELECT 1 as connected`);
      return;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw new Error(
    `Worker failed to verify PostgreSQL connectivity within ${timeoutMs}ms: ${lastErr?.message || 'Database unreachable'}`
  );
}

async function startWorker(): Promise<void> {
  const connectTimeoutMs = parseInt(process.env.WORKER_REDIS_CONNECT_TIMEOUT_MS || '10000', 10) || 10000;
  const dbTimeoutMs = parseInt(process.env.WORKER_DB_CONNECT_TIMEOUT_MS || '10000', 10) || 10000;
  const concurrency = Math.max(1, parseInt(process.env.WORKER_CONCURRENCY || '5', 10) || 5);
  const readyFile = process.env.WORKER_READY_FILE?.trim();

  logger.info('Starting DialPulse CRM Background Worker...', {
    queueName: CRM_QUEUE_NAME,
    concurrency
  });

  // 1. Establish dedicated BullMQ worker Redis connection (maxRetriesPerRequest: null)
  let workerConnection: Redis;
  try {
    workerConnection = await createBullMQWorkerConnection(process.env.REDIS_URL, connectTimeoutMs);
    logger.info('[WORKER] Dedicated BullMQ Redis connection established and verified.');
  } catch (err: any) {
    logger.error('[WORKER] Redis is unavailable; refusing to start worker.', err);
    await closeDatabaseConnections().catch(() => {});
    process.exit(1);
    return;
  }

  // 2. Verify PostgreSQL connectivity
  try {
    await verifyDatabaseReady(dbTimeoutMs);
    await verifyRuntimeDatabaseRoles();
    logger.info('[WORKER] PostgreSQL connectivity verified.');
  } catch (err: any) {
    await workerConnection.quit().catch(() => {
      workerConnection.disconnect(false);
    });
    throw err;
  }

  const worker = new Worker<JobPayload>(
    CRM_QUEUE_NAME,
    async (job: Job<JobPayload>) => {
      logger.info(`Processing job ${job.id} of type ${job.name}`, { jobId: job.id, jobType: job.name });
      const jobId = job.data?.jobId;
      const bound = await boundJob(jobId, job.id, job.name, job.data?.tenantId, job.data?.securityContext?.actorUserId);
      if (!bound || !['QUEUED', 'RUNNING', 'RETRYING'].includes(bound.status)) throw new UnrecoverableError('Invalid durable job binding or terminal job state');
      const startTime = Date.now();

      try {
        await jobRepository.updateJob(jobId, {
          status: 'RUNNING',
          startedAt: new Date().toISOString(),
          failedAt: null
        });

        let result;
        switch (job.name as JobType) {
          case 'EXPORT_LEADS':
            result = await processExportLeads(job as any);
            break;
          case 'IMPORT_LEADS':
            result = await processImportLeads(job as any);
            break;
          case 'BULK_UPDATE_LEADS':
            result = await processBulkUpdate(job as any);
            break;
          default:
            throw new Error(`Unsupported job type: ${String(job.name)}`);
        }

        await jobRepository.updateJob(jobId, {
          status: 'COMPLETED',
          progress: 100,
          completedAt: new Date().toISOString(),
          resultMetadata: result,
          errorDetails: null
        });

        const duration = Date.now() - startTime;
        jobProcessedCount.inc({ jobType: job.name });
        jobDuration.observe({ jobType: job.name }, duration);

        logger.info(`Job ${job.id} completed successfully`, {
          jobId: job.id,
          jobType: job.name,
          durationMs: duration
        });
        return result;
      } catch (error: any) {
        jobFailedCount.inc({ jobType: job.name });

        const maxAttempts = job.opts.attempts || 1;
        const isUnrecoverable =
          error instanceof UnrecoverableError || error?.name === 'UnrecoverableError';

        const { status, completedAttempts, isTerminal } = resolveFailedJobStatus({
          attemptsMadeBeforeIncrement: job.attemptsMade || 0,
          maxAttempts,
          unrecoverable: isUnrecoverable
        });

        const sanitizedError = sanitizeJobErrorDetails(error, {
          attemptsMade: completedAttempts,
          maxAttempts,
          unrecoverable: isUnrecoverable
        });

        logger.error(`Job ${job.id} failed (attempt ${completedAttempts}/${maxAttempts}, status=${status})`, error, {
          jobId: job.id,
          jobType: job.name,
          jobStatus: status
        });

        await jobRepository.updateJob(jobId, {
          status,
          failedAt: isTerminal ? new Date().toISOString() : null,
          errorDetails: sanitizedError
        });

        throw error;
      }
    },
    {
      connection: workerConnection,
      concurrency
    }
  );

  // Belt-and-suspenders terminal state sync after BullMQ increments attemptsMade
  worker.on('failed', async (job, err) => {
    logger.warn(`BullMQ failed event for job ${job?.id}`, {
      jobId: job?.id,
      attemptsMade: job?.attemptsMade,
      maxAttempts: job?.opts?.attempts || 1,
      errorDetail: err?.message
    });

    if (!job?.data?.jobId) return;
    // Ignore unbound envelopes even in the terminal failure event handler.
    const bound = await boundJob(job.data.jobId, job.id, job.name, job.data.tenantId, job.data.securityContext?.actorUserId).catch(() => undefined);
    if (!bound || bound.status === 'COMPLETED' || bound.status === 'CANCELLED') return;
    const maxAttempts = job.opts?.attempts || 1;
    const isUnrecoverable =
      err instanceof UnrecoverableError || err?.name === 'UnrecoverableError';

    if (isUnrecoverable || (job.attemptsMade || 0) >= maxAttempts) {
      await jobRepository
        .updateJob(job.data.jobId, {
          status: 'FAILED',
          failedAt: new Date().toISOString(),
          errorDetails: sanitizeJobErrorDetails(err, {
            attemptsMade: job.attemptsMade || maxAttempts,
            maxAttempts,
            unrecoverable: isUnrecoverable
          })
        })
        .catch(() => {});
    }
  });

  worker.on('error', (err) => {
    logger.error('Unexpected worker error', err);
  });

  // Explicitly wait until BullMQ worker is initialized and listening on Redis
  await worker.waitUntilReady();

  if (readyFile) {
    fs.writeFileSync(
      readyFile,
      JSON.stringify({
        ready: true,
        pid: process.pid,
        queue: CRM_QUEUE_NAME,
        startedAt: new Date().toISOString()
      }),
      'utf8'
    );
  }

  console.log(`[WORKER_READY] DialPulse CRM Background Worker ready (queue=${CRM_QUEUE_NAME}, concurrency=${concurrency})`);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}; shutting down worker gracefully...`);
    try {
      if (readyFile && fs.existsSync(readyFile)) {
        fs.rmSync(readyFile, { force: true });
      }
      await worker.close();
      await workerConnection.quit().catch(() => {
        workerConnection.disconnect(false);
      });
      await closeDatabaseConnections();
    } catch (err) {
      logger.error('Error during worker graceful shutdown', err);
    }
    process.exit(0);
  };

  process.once('SIGINT', () => { void shutdown('SIGINT'); });
  process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
}

if (process.env.DIALPULSE_WORKER_NO_AUTOSTART !== 'true') {
  startWorker().catch(async (err) => {
    logger.error('[WORKER FATAL] Startup failed', err);
    await closeDatabaseConnections().catch(() => {});
    process.exit(1);
  });
}
