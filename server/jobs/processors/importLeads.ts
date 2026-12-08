import { Job, UnrecoverableError } from 'bullmq';
import { eq, and } from 'drizzle-orm';
import crypto from 'crypto';
import { ImportLeadsPayload } from '../types';
import { db } from '../../db/client';
import { leads, users, tenants } from '../../db/schema';
import { can } from '../../policy';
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

  if (!Array.isArray(rawLeads) || rawLeads.length === 0) {
    throw new UnrecoverableError('Import payload must include a non-empty leads array.');
  }

  // 1. Reload tenant status and actor user from DB at execution time (never trust stale queued permissions)
  const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenantRow || (tenantRow.status !== 'active' && tenantRow.status !== 'trial')) {
    throw new UnrecoverableError('Tenant organization is inactive or not found.');
  }

  const [actorUser] = await db.select().from(users).where(eq(users.id, securityContext.actorUserId)).limit(1);
  if (!actorUser) {
    throw new UnrecoverableError('Actor user no longer exists.');
  }

  const isPlatformStaff = Boolean(
    actorUser.isPlatformStaff ||
    ['platform_admin', 'platform_support', 'platform_security'].includes(actorUser.role)
  );
  if (!isPlatformStaff && actorUser.tenantId !== tenantId) {
    throw new UnrecoverableError('Actor user does not belong to target tenant.');
  }

  const freshContext: SecurityContext = {
    ...securityContext,
    actorUserId: actorUser.id,
    actorRole: actorUser.role,
    actorTenantId: actorUser.tenantId || undefined,
    actorTeamId: actorUser.teamId || undefined,
    actorManagesTeamIds: (actorUser.managesTeamIds as string[] | null) || undefined,
    isPlatformStaff,
    tenantId,
  };

  if (!(await can(freshContext, 'leads:create')) || !(await can(freshContext, 'leads:import'))) {
    throw new UnrecoverableError('Authorization denied at execution time for lead import.');
  }

  // 2. Load tenant-specific pipeline stages, custom fields, and existing phone index
  const [pipelineStages, customFieldDefs, existingTenantLeads] = await Promise.all([
    tenantConfigService.getPipelineStages(tenantId),
    tenantConfigService.getCustomFields(tenantId),
    db.select({ phone: leads.phone }).from(leads).where(eq(leads.tenantId, tenantId)),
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
      if (!item || typeof item !== 'object') {
        failedCount++;
        errors.push({ rowNumber, type: 'VALIDATION_ERROR', reason: 'Row is not a valid object.' });
        continue;
      }

      const rawName = typeof item.name === 'string' ? item.name.trim() : '';
      const rawPhone = item.phone !== undefined && item.phone !== null ? String(item.phone).trim() : '';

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

      let email: string | null = null;
      if (item.email !== undefined && item.email !== null && String(item.email).trim() !== '') {
        if (!isValidEmail(String(item.email))) {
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
          reason: `Stage "${requestedStage}" is not configured for this tenant.`
        });
        continue;
      }

      let value = 0;
      if (item.value !== undefined && item.value !== null && item.value !== '') {
        const parsedVal = Number(item.value);
        if (!Number.isFinite(parsedVal) || parsedVal < 0) {
          failedCount++;
          errors.push({ rowNumber, type: 'VALIDATION_ERROR', reason: 'Deal value must be a non-negative number.' });
          continue;
        }
        value = parsedVal;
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

      const importedOptOut = item.isOptedOut === true || item.optedOut === true;
      const importedPaused = item.isPaused30Days === true || item.paused === true;
      const importedBlocked = typeof item.blockedReason === 'string' && item.blockedReason.trim()
        ? item.blockedReason.trim().slice(0, 200)
        : null;

      const preferences: Record<string, any> = {};
      if (importedOptOut) preferences.optedOut = true;
      if (importedPaused) preferences.paused30Days = true;

      const nowIso = new Date().toISOString();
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
        blockedReason: importedBlocked,
        preferences: Object.keys(preferences).length > 0 ? preferences : null,
        customFields: validatedCustomFields,
      };

      const [inserted] = await db.insert(leads).values(newLead as any).returning({ id: leads.id });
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
        reason: err?.message || 'Row validation failed.'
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
    }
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
}
