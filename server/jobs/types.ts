import type { SecurityContext } from '../../src/types';

export type JobType = 'EXPORT_LEADS' | 'IMPORT_LEADS' | 'BULK_UPDATE_LEADS';

export interface BaseJobPayload {
  jobId: string; // Internal DB job ID
  tenantId: string;
  securityContext: SecurityContext;
}

export interface ExportLeadsPayload extends BaseJobPayload {
  format: 'json' | 'csv';
  // Include filters, search, etc in a real app
}

export interface ImportLeadsPayload extends BaseJobPayload {
  leads: any[]; // The parsed CSV objects
}

export interface BulkUpdateLeadsPayload extends BaseJobPayload {
  leadIds: string[];
  stage?: string;
  assignedRepId?: string;
}

export function bulkLeadUpdateError(input: { leadIds?: unknown; stage?: unknown; assignedRepId?: unknown }): string | undefined {
  const { leadIds, stage, assignedRepId } = input;
  const validId = (id: unknown) => typeof id === 'string' && id.length <= 200 && id.trim().length > 0 && !id.includes('\0');
  if (!Array.isArray(leadIds) || !leadIds.length || leadIds.length > 500 || !leadIds.every(validId)) {
    return 'Provide 1 to 500 valid lead IDs.';
  }
  if (stage !== undefined && (typeof stage !== 'string' || !stage.trim() || stage.trim().length > 60 || stage.includes('\0'))) {
    return 'Provide a valid pipeline stage.';
  }
  if (assignedRepId !== undefined && !validId(assignedRepId)) return 'Provide a valid representative ID.';
  if (stage === undefined && assignedRepId === undefined) return 'Provide a stage or representative ID.';
}

export type JobPayload =
  | ExportLeadsPayload
  | ImportLeadsPayload
  | BulkUpdateLeadsPayload;
