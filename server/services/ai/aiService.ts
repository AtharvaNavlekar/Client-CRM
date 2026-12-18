import { db } from '../../db/client';
import { aiUsage } from '../../db/schema';
import { auditService } from '../auditService';
import { GeminiProvider, AIProvider } from './aiProvider';
import { aiConfig } from './aiConfig';
import { SecurityContext } from '../../../src/types';
import { can } from '../../policy';
import { randomUUID } from 'crypto';
import { sql } from 'drizzle-orm';
import { logger } from '../../infrastructure/logger';
import { validateAudioPayload } from '../../security/requestValidation';
import { isAiStudioPreview, isStrictProductionRuntime } from '../../security/runtimeEnvironment';
import { aiRequestCount, aiErrorCount, aiLatency } from '../../infrastructure/metrics';

export interface TranscriptionPreflightResult {
  authorized: boolean;
}

export interface TranscriptionExecutionResult {
  text: string;
  tokens: number;
  cost: number;
}

/**
 * H02 — Treat all AI model outputs as untrusted plain text.
 * Strips control characters (preserving tabs/newlines) and enforces a strict size cap.
 */
export function sanitizeUntrustedAiText(raw: unknown, maxLength = 32000): string {
  if (typeof raw !== 'string') {
    throw new Error('Invalid transcription result');
  }
  if (raw.length > maxLength) {
    throw new Error('Invalid transcription result');
  }
  return raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
}

export class AIService {
  private provider: AIProvider;
  private isSimulated: boolean;

  constructor(providerOverride?: AIProvider, forceNonSimulated = false) {
    const apiKey = process.env.GEMINI_API_KEY;
    this.isSimulated = forceNonSimulated ? false : !apiKey;
    this.provider = providerOverride || new GeminiProvider(apiKey);
  }

  /**
   * Phase 1 (DB-scoped): Validates caller identity, preview/production gating,
   * audio payload, RBAC capability (`ai:use`), and tenant monthly quota.
   */
  async prepareTranscription(
    context: SecurityContext,
    audioBase64: string,
    mimeType: string
  ): Promise<TranscriptionPreflightResult> {
    if (context.isPlatformStaff || context.impersonating || context.mfaSetupOnly || !context.tenantId) {
      throw new Error('Unauthorized to use AI services');
    }
    // A managed preview can have an injected provider key even when startup
    // configuration disables external AI. Never send preview audio.
    if (isAiStudioPreview()) {
      throw new Error('AI service unavailable in preview');
    }
    validateAudioPayload(audioBase64, mimeType);
    // 1. Authorization (strictly enforced outside the AI model)
    if (!(await can(context, 'ai:use'))) {
      await auditService.logNormal({
        eventType: 'AI_DENIED' as any,
        outcome: 'DENIED',
        securityContext: context,
        reason: 'Missing ai:use capability',
        metadata: { action: 'transcribe' }
      });
      return { authorized: false };
    }

    if (!context.tenantId) {
      throw new Error('Tenant context is required for AI usage');
    }

    // Production is opt-in after data-processing review and provider budget setup.
    if ((isStrictProductionRuntime() || process.env.NODE_ENV === 'production') && (this.isSimulated || process.env.ENABLE_EXTERNAL_AI !== 'true')) {
      throw new Error('AI service unavailable');
    }

    // 2. Quota Check
    await this.checkQuota(context.tenantId);

    return { authorized: true };
  }

  /**
   * Phase 2 (No DB transaction or lock held): Executes external Gemini I/O or
   * simulated development transcription and sanitizes untrusted model text.
   */
  async executeTranscriptionProvider(
    audioBase64: string,
    mimeType: string
  ): Promise<TranscriptionExecutionResult> {
    if (this.isSimulated) {
      // Fallback for development without API key
      await new Promise(resolve => setTimeout(resolve, 1500));
      return {
        text: 'This is a simulated transcription because no GEMINI_API_KEY is configured.',
        tokens: 15,
        cost: 0
      };
    }

    const startTime = Date.now();
    const result = await this.provider.transcribeAudio(audioBase64, mimeType, {
      model: aiConfig.models.transcription,
      timeoutMs: aiConfig.limits.timeoutMs,
      maxTokens: aiConfig.limits.maxOutputTokens
    });
    const duration = Date.now() - startTime;
    aiRequestCount.inc({ model: aiConfig.models.transcription, operation: 'transcribe' });
    aiLatency.observe({ model: aiConfig.models.transcription, operation: 'transcribe' }, duration);

    if (
      typeof result.text !== 'string' ||
      result.text.length > 32000 ||
      !Number.isSafeInteger(result.estimatedTokens) ||
      result.estimatedTokens < 0 ||
      result.estimatedTokens > 1000000 ||
      !Number.isFinite(result.estimatedCost) ||
      result.estimatedCost < 0
    ) {
      throw new Error('Invalid transcription result');
    }

    return {
      text: sanitizeUntrustedAiText(result.text, 32000),
      tokens: result.estimatedTokens,
      cost: result.estimatedCost
    };
  }

  /**
   * Phase 3a (DB-scoped): Records usage ledger row and success audit entry.
   */
  async recordTranscriptionSuccess(
    context: SecurityContext,
    result: TranscriptionExecutionResult
  ): Promise<void> {
    if (!context.tenantId) {
      throw new Error('Tenant context is required for AI usage');
    }
    await db.insert(aiUsage).values({
      id: randomUUID(),
      tenantId: context.tenantId,
      userId: context.actorUserId,
      model: aiConfig.models.transcription,
      action: 'transcribe',
      tokens: result.tokens,
      cost: result.cost,
      occurredAt: new Date().toISOString()
    });

    // Audit Success (do not log PII or raw audio)
    await auditService.logNormal({
      eventType: 'AI_COMPLETED' as any,
      outcome: 'SUCCESS',
      securityContext: context,
      metadata: { action: 'transcribe', tokens: result.tokens, cost: result.cost }
    });
  }

  /**
   * Phase 3b (DB-scoped): Increments error metric and writes failure audit entry.
   */
  async recordTranscriptionFailure(
    context: SecurityContext,
    _err?: unknown
  ): Promise<void> {
    aiErrorCount.inc({ model: aiConfig.models.transcription, operation: 'transcribe' });
    logger.error('AI transcription failed', undefined, { tenantId: context.tenantId }, context);

    await auditService.logNormal({
      eventType: 'AI_FAILED' as any,
      outcome: 'FAILURE',
      securityContext: context,
      reason: 'Provider execution failed',
      metadata: { action: 'transcribe' }
    });
  }

  /**
   * Transcribe audio with full security and quota checks.
   * Callers inside HTTP routes should run `prepareTranscription`,
   * `executeTranscriptionProvider`, and `recordTranscriptionSuccess/Failure`
   * in separate short transactions so no DB lock is held during provider I/O.
   */
  async transcribeAudio(
    context: SecurityContext,
    audioBase64: string,
    mimeType: string
  ): Promise<string> {
    const preflight = await this.prepareTranscription(context, audioBase64, mimeType);
    if (!preflight.authorized) {
      throw new Error('Unauthorized to use AI services');
    }

    try {
      const result = await this.executeTranscriptionProvider(audioBase64, mimeType);
      await this.recordTranscriptionSuccess(context, result);
      return result.text;
    } catch (err: any) {
      await this.recordTranscriptionFailure(context, err);
      throw new Error('AI transcription failed');
    }
  }

  /**
   * Ensures the tenant has not exceeded their monthly cost limits (UTC month boundary).
   */
  private async checkQuota(tenantId: string) {
    const currentMonthStart = new Date();
    currentMonthStart.setUTCDate(1);
    currentMonthStart.setUTCHours(0, 0, 0, 0);

    const res = await db
      .select({ totalCost: sql<number>`COALESCE(SUM(${aiUsage.cost}), 0)` })
      .from(aiUsage)
      .where(sql`${aiUsage.tenantId} = ${tenantId} AND ${aiUsage.occurredAt} >= ${currentMonthStart.toISOString()}`);

    const totalCost = Number(res[0]?.totalCost || 0);
    // Estimate only; provider-enforced budgets are also required before external AI is enabled.
    if (!Number.isFinite(totalCost) || totalCost < 0 || totalCost >= aiConfig.limits.maxCostPerTenantPerMonth) {
      throw new Error('Tenant AI quota exceeded for the month.');
    }
  }
}

export const aiService = new AIService();
