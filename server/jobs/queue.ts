import { Queue, JobsOptions } from 'bullmq';
import { redisService } from '../infrastructure/redis';
import { jobRepository } from '../repositories/jobRepository';
import { JobType, JobPayload } from './types';
import { SecurityContext } from '../../src/types';
import { AppError } from '../middleware/errorHandler';

let cachedQueue: Queue | null = null;

function getQueue(): Queue | null {
  if (!redisService.isAvailable()) {
    return null;
  }
  if (!cachedQueue) {
    const connection = redisService.getClient();
    if (!connection) {
      return null;
    }
    cachedQueue = new Queue('crm-jobs', {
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

// Export getter-backed reference for worker compatibility
export const crmQueue = getQueue();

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

  if (!tenantId) {
    throw new AppError('NO_TENANT_SCOPE', 403, 'Cannot enqueue job without a valid tenant context.');
  }

  const queue = getQueue();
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
    // 2. Add to Redis via BullMQ
    const bullJob = await queue.add(type, fullPayload, options);

    // 3. Update PostgreSQL record with the BullMQ generated job ID
    await jobRepository.updateJob(dbJob.id, {
      queueJobId: bullJob.id
    });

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
