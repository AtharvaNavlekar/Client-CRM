import type { RequestHandler } from 'express';
import { AppError } from '../middleware/errorHandler';

const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
export function validateJsonEnvelope(value: unknown): void {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError('VALIDATION_ERROR', 400, 'JSON body must be an object');
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  let nodes = 0;
  while (stack.length) {
    const item = stack.pop()!;
    if (++nodes > 50000 || item.depth > 24) throw new AppError('VALIDATION_ERROR', 400, 'Request structure exceeds limits');
    if (typeof item.value === 'string' && item.value.includes('\0')) throw new AppError('VALIDATION_ERROR', 400, 'Invalid text');
    if (!item.value || typeof item.value !== 'object') continue;
    for (const key of Object.keys(item.value)) {
      if (forbidden.has(key) || key.length > 200 || key.includes('\0')) throw new AppError('VALIDATION_ERROR', 400, 'Invalid request field');
      stack.push({ value: (item.value as Record<string, unknown>)[key], depth: item.depth + 1 });
      if (stack.length > 50000) throw new AppError('VALIDATION_ERROR', 400, 'Request structure exceeds limits');
    }
  }
}

export const validateApiEnvelope: RequestHandler = (req, _res, next) => {
  if (req.originalUrl.length > 8192) return next(new AppError('VALIDATION_ERROR', 414, 'Request URL exceeds limits'));
  // Query filters in this API are scalar strings; reject repeated/structured keys.
  for (const [key, value] of Object.entries(req.query)) {
    if (forbidden.has(key) || !/^[A-Za-z0-9_-]{1,100}$/.test(key) || typeof value !== 'string' || value.length > 2000 || value.includes('\0')) return next(new AppError('VALIDATION_ERROR', 400, 'Invalid query parameter'));
  }
  const media = req.get('content-type');
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && (Number(req.get('content-length') || 0) > 0 || req.get('transfer-encoding')) && !req.is('application/json')) {
    return next(new AppError('VALIDATION_ERROR', 415, 'JSON content type required'));
  }
  try { validateJsonEnvelope(req.body); } catch (error) { return next(error); }
  return next();
};

export function isBoundedNumber(value: unknown, max: number, integer = false): boolean {
  // Retain numeric form strings but never coerce booleans, arrays or objects.
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value) || value.length > 32)) return false;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= max && (!integer || Number.isSafeInteger(number));
}

const boolFields = new Set(['quietHoursEnabled','dncEnforcement','optOutEnforcement','pauseEnforcement','preferredChannelEnforcement']);
const capFields = new Set(['callCapMaxAttempts','whatsAppCapMaxAttempts','smsCapMaxAttempts']);
const dayFields = new Set(['callCapDays','whatsAppCapDays','smsCapDays']);
export function validateCompliancePatch(value: Record<string, unknown>): void {
  for (const [key, item] of Object.entries(value)) {
    let valid = false;
    if (boolFields.has(key)) valid = typeof item === 'boolean';
    else if (capFields.has(key)) valid = typeof item === 'number' && isBoundedNumber(item, 1000, true);
    else if (dayFields.has(key)) valid = typeof item === 'number' && item >= 1 && isBoundedNumber(item, 365, true);
    else if (key === 'quietHoursStart' || key === 'quietHoursEnd') valid = typeof item === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item);
    else if (key === 'timezone') {
      if (typeof item === 'string' && item.length <= 100) { try { new Intl.DateTimeFormat('en-US', { timeZone: item }); valid = true; } catch {} }
    } else if (key === 'enforceTimezone') valid = typeof item === 'string' && item.length > 0 && item.length <= 100;
    // Existing settings UI sends server-owned display fields. Ignore these only;
    // the repository always sets tenant, timestamps and editor from server state.
    else if (['tenantId','updatedAt','updatedBy','id'].includes(key)) valid = true;
    if (!valid) throw new AppError('VALIDATION_ERROR', 400, 'Invalid compliance policy field');
  }
}

export function validateLeadComplianceFields(body: Record<string, unknown>): void {
  const { preferences, fatigueStatus, contactAttempts7d, blockedReason } = body;
  const boundedText = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
  if (fatigueStatus != null && !['normal','near_cap','capped'].includes(fatigueStatus as string)) throw new AppError('VALIDATION_ERROR', 400, 'Invalid fatigue state');
  if (blockedReason != null && !boundedText(blockedReason, 2000)) throw new AppError('VALIDATION_ERROR', 400, 'Invalid suppression reason');
  if (contactAttempts7d != null) {
    if (typeof contactAttempts7d !== 'object' || Array.isArray(contactAttempts7d) || Object.keys(contactAttempts7d).some(k => !['calls','whatsapp','sms'].includes(k)) || Object.values(contactAttempts7d).some(v => typeof v !== 'number' || !isBoundedNumber(v, 1000000, true))) throw new AppError('VALIDATION_ERROR', 400, 'Invalid contact counts');
  }
  if (preferences != null) {
    if (typeof preferences !== 'object' || Array.isArray(preferences)) throw new AppError('VALIDATION_ERROR', 400, 'Invalid preferences');
    for (const [key, item] of Object.entries(preferences)) {
      let valid = false;
      if (['isOptedOut','isPaused30Days'].includes(key)) valid = typeof item === 'boolean';
      else if (key === 'preferredChannel') valid = ['Any','Call','WhatsApp','SMS'].includes(item);
      else if (key === 'preferredTimeWindow') valid = boundedText(item, 100);
      else if (key === 'allowedTopics') valid = Array.isArray(item) && item.length <= 50 && item.every(v => boundedText(v, 100));
      else if (['optOutReason','blockedReason'].includes(key)) valid = item == null || boundedText(item, 2000);
      else if (['pausedUntil','updatedAt'].includes(key)) valid = item == null || (typeof item === 'string' && item.length <= 40 && Number.isFinite(Date.parse(item)));
      if (!valid) throw new AppError('VALIDATION_ERROR', 400, 'Invalid preference field');
    }
  }
}

// Bounded inline audio only: supported browser media formats, strict base64 and
// matching container signature. No URL fetching or file execution.
export function validateAudioPayload(audio: unknown, mime: unknown): { base64: string; mime: string } {
  const reject = () => { throw new AppError('VALIDATION_ERROR', 400, 'Invalid or unsupported audio payload'); };
  if (typeof audio !== 'string' || audio.length > 4 * 1024 * 1024 || typeof mime !== 'string') return reject() as never;
  const type = mime.split(';')[0].trim().toLowerCase();
  const match = audio.match(/^data:([^;,]+);base64,/);
  if (match && match[1].toLowerCase() !== type) return reject() as never;
  const base64 = match ? audio.slice(match[0].length) : audio;
  if (!base64.length || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return reject() as never;
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64 || bytes.length > 3 * 1024 * 1024) return reject() as never;
  const prefix = (hex: string) => bytes.subarray(0, hex.length / 2).toString('hex') === hex;
  const valid = type === 'audio/webm' ? prefix('1a45dfa3') : type === 'audio/ogg' ? prefix('4f676753') : type === 'audio/wav' ? prefix('52494646') && bytes.subarray(8,12).toString() === 'WAVE' : type === 'audio/mpeg' ? prefix('494433') || (bytes.length >= 2 && bytes[0] === 255 && (bytes[1] & 224) === 224) : type === 'audio/mp4' ? bytes.subarray(4,8).toString() === 'ftyp' : false;
  if (!valid) return reject() as never;
  return { base64, mime: type };
}

export function isLeadRevisionTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 40) return false;
  const match = /^(\d{4}-\d{2}-\d{2})[T ](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)?$/.exec(value);
  if (!match || match[1].startsWith('0000')) return false;
  const date = new Date(match[1] + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === match[1];
}

export function validateLeadOptionalFields(body: Record<string, unknown>): void {
  const limits: Record<string, number> = { source:100, stage:60, industry:100, assignedRepId:200, declaredCallReason:200, assignedCampaign:100, callbackReminder:40, lastContactDate:40, updatedAt:40 };
  for (const [key, max] of Object.entries(limits)) {
    const value = body[key];
    if (value != null && (typeof value !== 'string' || value.length > max)) throw new AppError('VALIDATION_ERROR', 400, 'Invalid lead field: ' + key);
  }
  for (const field of ['confirmed','overrideCompliance']) if (body[field] !== undefined && typeof body[field] !== 'boolean') throw new AppError('VALIDATION_ERROR',400,'Invalid confirmation field');
}
