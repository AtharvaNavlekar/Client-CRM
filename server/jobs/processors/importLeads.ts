import { importContactRestrictions, importPauseEnd, normalizeImportedLead } from '../../../src/utils/leadImport';
import { isBoundedNumber, validateLeadComplianceFields, validateLeadOptionalFields } from '../../security/requestValidation';
import { reloadJobActor } from '../authorization';
import { Job, UnrecoverableError } from 'bullmq';
import { eq, and, inArray, sql } from 'drizzle-orm';
import crypto from 'crypto';
import { ImportLeadsPayload } from '../types';
import { db, withTenantTransaction } from '../../db/client';
import { leads, users, tenants } from '../../db/schema';
import { canImportLeads } from '../../policy';
import { auditService } from '../../services/auditService';
import { AuditEvents, AuditOutcomes } from '../../constants/auditEvents';
import {
  tenantConfigService,
  validateLeadCustomFieldValues,
} from '../../services/tenantConfigService';
import { SecurityContext } from '../../../src/types';

function normalizePhoneForComparison(phone: string): string {
  return phone.replace(/[^\d+]/g, '').trim();
}

function isValidPhone(phone: unknown): boolean {
  if (typeof phone !== 'string') return false;
  const trimmed = phone.trim();
  if (trimmed.length < 8 || trimmed.length > 25) return false;
  if (trimmed.includes('\0') || /<script/i.test(trimmed)) return false;
  return /^[\d\s+\-()]{8,25}$/.test(trimmed);
}

function isValidEmail(email: unknown): boolean {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length < 3 || trimmed.length > 100) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

function sanitizeFormula(val: string): string {
  const trimmed = val.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export async function processImportLeads(job: Job<ImportLeadsPayload>) {
  const { tenantId, securityContext, leads: rawLeads, jobId } = job.data;

  if (!tenantId) {
    throw new UnrecoverableError('Tenant context is required for lead import.');
  }

  if (!Array.isArray(rawLeads) || rawLeads.length === 0 || rawLeads.length > 500) {
    throw new UnrecoverableError('Import payload must include a non-empty leads array.');
  }

  return withTenantTransaction(tenantId, securityContext.actorUserId, async tx => {
  const { actor: actorUser, context: freshContext } = await reloadJobActor(tenantId, securityContext, tx);

  if (!(await canImportLeads(freshContext, tx))) {
    throw new UnrecoverableError('Authorization denied at execution time for lead import.');
  }

  // 2. Load tenant-specific pipeline stages, custom fields, and bounded existing phone index
  const candidatePhones = Array.from(
    new Set(
      rawLeads
        .map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return '';
          const rawPhone =
            typeof (item as any).phone === 'string' || Number.isSafeInteger((item as any).phone)
              ? String((item as any).phone).trim()
              : '';
          if (!isValidPhone(rawPhone)) return '';
          return normalizePhoneForComparison(rawPhone);
        })
        .filter((phone) => phone.length > 0)
    )
  );
  // Matches normalizePhoneForComparison (keep only ASCII digits and '+')
  const normalizedPhoneExpr = sql`regexp_replace(${leads.phone}, '[^0-9+]', '', 'g')`;

  const [pipelineStages, customFieldDefs, existingTenantLeads] = await Promise.all([
    tenantConfigService.getPipelineStages(tenantId, tx),
    tenantConfigService.getCustomFields(tenantId, tx),
    candidatePhones.length > 0
      ? tx
          .select({ phone: leads.phone })
          .from(leads)
          .where(and(eq(leads.tenantId, tenantId), inArray(normalizedPhoneExpr, candidatePhones)))
      : Promise.resolve([]),
  ]);

  const validStageIds = new Set(pipelineStages.map((s) => s.id));
  const defaultStage = pipelineStages[0]?.id || 'New';

  const knownPhones = new Set<string>(
    existingTenantLeads.map((row) => normalizePhoneForComparison(String(row.phone || '')))
  );

  let importedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const importedIds: string[] = [];
  const errors: Array<{ rowNumber: number; type: 'DUPLICATE' | 'VALIDATION_ERROR'; reason: string }> = [];

  for (let i = 0; i < rawLeads.length; i++) {
    const rowNumber = i + 1;
    const item = rawLeads[i] as any;

    try {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        failedCount++;
        errors.push({ rowNumber, type: 'VALIDATION_ERROR', reason: 'Row is not a valid object.' });
        continue;
      }

      validateLeadOptionalFields(item);
      const restrictions = importContactRestrictions(item);
      const rawName = typeof item.name === 'string' ? item.name.trim() : '';
      const rawPhone = typeof item.phone === 'string' || Number.isSafeInteger(item.phone) ? String(item.phone).trim() : '';

      if (!rawName || rawName.length > 100 || rawName.includes('\0')) {
        failedCount++;
        errors.push({ rowNumber, type: 'VALIDATION_ERROR', reason: 'Name is required and must be 1-100 characters.' });
        continue;
      }

      if (!isValidPhone(rawPhone)) {
        failedCount++;
        errors.push({ rowNumber, type: 'VALIDATION_ERROR', reason: 'Phone number format is invalid.' });
        continue;
      }

      const normalizedPhone = normalizePhoneForComparison(rawPhone);
      if (knownPhones.has(normalizedPhone)) {
        skippedCount++;
        errors.push({ rowNumber, type: 'DUPLICATE', reason: 'Duplicate lead phone already exists in tenant.' });
        continue;
      }

      if (item.email != null && typeof item.email !== 'string') throw new Error('Invalid email type');
      let email: string | null = null;
      if (item.email !== undefined && item.email !== null && String(item.email).trim() !== '') {
        if (!isValidEmail(item.email)) {
          failedCount++;
          errors.push({ rowNumber, type: 'VALIDATION_ERROR', reason: 'Invalid email address format.' });
          continue;
        }
        email = String(item.email).trim().toLowerCase();
      }

      const requestedStage =
        item.stage !== undefined && item.stage !== null && String(item.stage).trim() !== ''
          ? String(item.stage).trim()
          : defaultStage;
      if (!validStageIds.has(requestedStage)) {
        failedCount++;
        errors.push({
          rowNumber,
          type: 'VALIDATION_ERROR',
          reason: 'Stage is not configured for this tenant.'
        });
        continue;
      }

      let value = 0;
      if (item.value !== undefined && item.value !== null && item.value !== '') {
        if (!isBoundedNumber(item.value, 1e12)) {
          failedCount++;
          errors.push({ rowNumber, type: 'VALIDATION_ERROR', reason: 'Deal value must be a non-negative number.' });
          continue;
        }
        value = Number(item.value);
      }

      let validatedCustomFields: Record<string, any> = {};
      if (customFieldDefs.length > 0 || item.customFields !== undefined) {
        validatedCustomFields = validateLeadCustomFieldValues(
          item.customFields || {},
          customFieldDefs,
          {},
          { requireAllRequired: true }
        );
      }

      const nowIso = new Date().toISOString();
      const { preferences: nested } = normalizeImportedLead({ preferences: item.preferences });
      const preferences: Record<string, unknown> = { ...nested };
      if (restrictions.isOptedOut) preferences.isOptedOut = true;
      if (restrictions.isPaused30Days) {
        preferences.isPaused30Days = true;
        preferences.pausedUntil ??= importPauseEnd(nowIso);
      }
      validateLeadComplianceFields({ preferences });
      const newLead = {
        id: `ld-${crypto.randomUUID()}`,
        tenantId,
        name: sanitizeFormula(rawName),
        phone: rawPhone,
        email,
        source: item.source ? sanitizeFormula(String(item.source)).slice(0, 100) : 'CSV Import',
        stage: requestedStage,
        assignedRepId: actorUser.id,
        assignedRepName: actorUser.name,
        teamId: actorUser.teamId || null,
        createdDate: nowIso,
        lastContactDate: nowIso,
        updatedAt: nowIso,
        version: 1,
        notes: item.notes ? sanitizeFormula(String(item.notes)).slice(0, 2000) : 'Imported via CSV batch upload.',
        industry: item.industry ? sanitizeFormula(String(item.industry)).slice(0, 100) : null,
        value,
        fatigueStatus: 'normal',
        contactAttempts7d: { calls: 0, whatsapp: 0, sms: 0 },
        blockedReason: restrictions.blockedReason,
        preferences: Object.keys(preferences).length > 0 ? preferences : null,
        customFields: validatedCustomFields,
      };

      const [inserted] = await tx.transaction(savepoint => savepoint.insert(leads).values(newLead as any).returning({ id: leads.id }));
      knownPhones.add(normalizedPhone);
      importedCount++;
      if (inserted?.id) {
        importedIds.push(inserted.id);
      }
    } catch (err: any) {
      failedCount++;
      errors.push({
        rowNumber,
        type: 'VALIDATION_ERROR',
        reason: 'Row validation or persistence failed.'
      });
    }

    if ((i + 1) % 10 === 0 && typeof job.updateProgress === 'function') {
      await job.updateProgress(Math.floor(((i + 1) / rawLeads.length) * 100));
    }
  }

  // 3. Log critical completion audit without leaking lead PII
  await auditService.logCritical({
    eventType: AuditEvents.CSV_BULK_IMPORT,
    outcome: AuditOutcomes.SUCCESS,
    reason: `Background job imported ${importedCount} leads (${skippedCount} duplicates skipped, ${failedCount} failed).`,
    securityContext: freshContext,
    resourceType: 'Job',
    resourceId: jobId,
    action: 'CSV_BULK_IMPORT',
    metadata: {
      jobId,
      totalRows: rawLeads.length,
      importedCount,
      skippedCount,
      failedCount,
    },
    tx
  });

  return {
    success: true,
    totalRows: rawLeads.length,
    importedCount,
    skippedCount,
    failedCount,
    errorCount: errors.length,
    importedIds,
    errors,
  };
  });
}
