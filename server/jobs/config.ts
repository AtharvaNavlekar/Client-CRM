/**
 * Side-effect-free BullMQ queue configuration.
 * Safe to import from tests, workers, and services without initializing Redis clients.
 */
export const CRM_QUEUE_NAME = process.env.BULLMQ_QUEUE_NAME?.trim() || 'crm-jobs';
