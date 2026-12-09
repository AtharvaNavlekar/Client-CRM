import { Queue, JobsOptions } from 'bullmq';
import type { Redis } from 'ioredis';
import { redisService } from '../infrastructure/redis';
import { jobRepository } from '../repositories/jobRepository';
import { JobType, JobPayload } from './types';
import { SecurityContext } from '../../src/types';
import { AppError } from '../middleware/errorHandler';
import { deferTenantCommit } from '../db/client';
import { CRM_QUEUE_NAME } from './config';

export { CRM_QUEUE_NAME };

let cachedQueue: Queue | null = null;
let cachedClient: Redis | null = null;

export function getCrmQueue(): Queue | null {
  if (!redisService.isAvailable()) {
    return null;
  }
  const connection = redisService.getClient();
  if (!connection) {
    return null;
  }
  if (cachedQueue && cachedClient !== connection) {
    cachedQueue.close().catch(() => {});
    cachedQueue = null;
    cachedClient = null;
  }
  if (!cachedQueue) {
    cachedClient = connection;
    cachedQueue = new Queue(CRM_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000
        },
        removeOnComplete: {
          age: 3600 * 24,
          count: 1000
        },
        removeOnFail: {
          age: 3600 * 24 * 7
        }
      }
    });
  }
  return cachedQueue;
}

// Export getter-backed reference for backwards compatibility
export const crmQueue = getCrmQueue();

/**
 * Enqueue a job into BullMQ and create a durable tracking record in PostgreSQL.
 * Fails loudly with HTTP 503 when Redis / BullMQ is unavailable instead of
 * creating stuck QUEUED records or faking background execution.
 */
export async function enqueueJob<T extends JobPayload>(
  type: JobType,
  securityContext: SecurityContext,
  payloadData: Omit<T, 'jobId' | 'tenantId' | 'securityContext'>,
  options?: JobsOptions
) {
  const tenantId = securityContext.tenantId;
  const createdBy = securityContext.actorUserId;
  const actingAsUserId = securityContext.actingAsUserId;

  if (!tenantId || !createdBy || securityContext.isPlatformStaff || securityContext.impersonating || securityContext.mfaSetupOnly) {
    throw new AppError('NO_TENANT_SCOPE', 403, 'Cannot enqueue job without a valid tenant context.');
  }

  const queue = getCrmQueue();
  if (!queue || !redisService.isAvailable()) {
    throw new AppError(
      'JOB_QUEUE_UNAVAILABLE',
      503,
      'Background job processing requires Redis and BullMQ, which are currently unavailable.'
    );
  }

  // 1. Create durable record in PostgreSQL only after confirming queue availability
  const dbJob = await jobRepository.createJob({
    type,
    tenantId,
    createdBy,
    actingAsUserId
  });

  const fullPayload: T = {
    ...payloadData,
    jobId: dbJob.id,
    tenantId,
    securityContext
  } as unknown as T;

  try {
    // Persist the queue binding before the worker can receive the envelope.
    await jobRepository.updateJob(dbJob.id, { queueJobId: dbJob.id });
    const publish = async () => {
      try { await queue.add(type, fullPayload, { ...options, jobId: dbJob.id }); }
      catch {
        await jobRepository.updateJob(dbJob.id, { status: 'FAILED', failedAt: new Date().toISOString(), errorDetails: { code: 'JOB_QUEUE_UNAVAILABLE', message: 'Failed to enqueue job into Redis queue.' } }).catch(() => {});
        throw new AppError('JOB_QUEUE_UNAVAILABLE', 503, 'Background job queue failed to accept the job.');
      }
    };
    if (!deferTenantCommit(publish)) await publish();

    return dbJob;
  } catch (err: any) {
    await jobRepository.updateJob(dbJob.id, {
      status: 'FAILED',
      failedAt: new Date().toISOString(),
      errorDetails: { code: 'JOB_QUEUE_UNAVAILABLE', message: 'Failed to enqueue job into Redis queue.' }
    }).catch(() => {});

    throw new AppError(
      'JOB_QUEUE_UNAVAILABLE',
      503,
      'Background job queue failed to accept the job. Please try again when Redis is available.'
    );
  }
}
