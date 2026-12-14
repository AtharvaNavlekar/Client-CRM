import { createHash } from 'node:crypto';
import { and, eq, lte } from 'drizzle-orm';
import { db } from '../db/client';
import { requestReceipts } from '../db/schema';
import type { Request } from 'express';
import { AppError } from '../middleware/errorHandler';

const supported = new Set(['/api/leads','/api/calls','/api/messages','/api/tickets','/api/leads/import','/api/leads/bulk-update']);
const supportedPatterns: readonly RegExp[] = [
  /^\/api\/leads\/[A-Za-z0-9_-]{1,100}\/financial-profile\/incomes$/,
  /^\/api\/leads\/[A-Za-z0-9_-]{1,100}\/financial-profile\/obligations$/,
];
function isSupportedPath(path: string): boolean {
  return supported.has(path) || supportedPatterns.some((pattern) => pattern.test(path));
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical((value as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export async function prepareReceipt(req: Request) {
  const raw = req.get('Idempotency-Key'), legacy = req.get('X-Idempotency-Key');
  if (raw === undefined && legacy === undefined) return null;
  if (req.method !== 'POST' || !isSupportedPath(req.path)) return null;
  if ((raw && legacy && raw !== legacy) || !/^[A-Za-z0-9_-]{16,128}$/.test(raw ?? legacy ?? '')) throw new AppError('VALIDATION_ERROR', 400, 'Invalid idempotency key');
  const ctx = req.securityContext!;
  const id = digest(JSON.stringify([ctx.tenantId, ctx.actorUserId, req.method, req.path, raw ?? legacy]));
  const requestHash = digest(canonical(req.body));
  const now = new Date().toISOString();
  // Bounded retention, scoped by RLS and existing tenant transaction lock.
  await db.delete(requestReceipts).where(and(eq(requestReceipts.tenantId, ctx.tenantId!), eq(requestReceipts.actorId, ctx.actorUserId), lte(requestReceipts.expiresAt, now)));
  const [existing] = await db.select().from(requestReceipts).where(eq(requestReceipts.id, id));
  if (existing && existing.requestHash !== requestHash) throw new AppError('CONFLICT', 409, 'Idempotency key reused with a different payload');
  return { id, tenantId: ctx.tenantId!, actorId: ctx.actorUserId, requestHash, existing };
}
export async function saveReceipt(receipt: NonNullable<Awaited<ReturnType<typeof prepareReceipt>>>, statusCode: number, response: unknown) {
  if (statusCode < 200 || statusCode >= 300 || statusCode === 202 && !(response as any)?.jobId) return;
  // Store only the resource/job identifier, not customer contents. Replays return
  // a receipt instead of bypassing changed object-level permission checks.
  const result = response as Record<string, unknown> | null;
  const nestedData = result?.data && typeof result.data === 'object' ? (result.data as Record<string, unknown>) : null;
  const identifier = result?.jobId ?? result?.id ?? nestedData?.id;
  if (typeof identifier !== 'string') return;
  const savedId = typeof result?.id === 'string' ? result.id : (typeof nestedData?.id === 'string' ? nestedData.id : undefined);
  await db.insert(requestReceipts).values({ id: receipt.id, tenantId: receipt.tenantId, actorId: receipt.actorId, requestHash: receipt.requestHash, statusCode, response: { id: savedId, jobId: result?.jobId, replayed: true }, expiresAt: new Date(Date.now() + 86400000).toISOString() });
}
