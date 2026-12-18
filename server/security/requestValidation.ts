import type { RequestHandler } from 'express';
import { AppError } from '../middleware/errorHandler';
import { parseUtcDate, parseUtcTimestampMs } from './utcTimestamp';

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
      else if (['pausedUntil','updatedAt'].includes(key)) valid = item == null || (typeof item === 'string' && item.length <= 40 && Number.isFinite(parseUtcTimestampMs(item)));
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
  const match = /^(\d{4}-\d{2}-\d{2})[T ](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4])(?::[0-5]\d)?)?$/.exec(value);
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

const EMPTY_KEYS: ReadonlySet<string> = new Set();

export function validateBoundedText(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && !value.includes('\0') && value.trim().length >= min && value.length <= max;
}

export function assertAllowedKeys(
  value: unknown,
  allowed: ReadonlySet<string>,
  label: string
): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 400, `Invalid ${label}`);
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(record)) {
    if (forbidden.has(key) || !allowed.has(key)) {
      throw new AppError('VALIDATION_ERROR', 400, `Unexpected ${label} field`);
    }
  }
  return record;
}

export function assertNoQueryParams(query: Record<string, unknown>): void {
  assertAllowedKeys(query, EMPTY_KEYS, 'query parameter');
}

export interface PaginationParams {
  limit: number;
  offset: number;
}

const DEFAULT_MAX_OFFSET = 100_000;

export function parsePaginationParams(
  query: Record<string, unknown>,
  options: { defaultLimit: number; maxLimit?: number; maxOffset?: number }
): PaginationParams {
  const maxLimit = options.maxLimit ?? 500;
  const maxOffset = options.maxOffset ?? DEFAULT_MAX_OFFSET;

  let limit = options.defaultLimit;
  if (query.limit !== undefined) {
    if (typeof query.limit !== 'string' || !/^\d+$/.test(query.limit)) {
      throw new AppError('VALIDATION_ERROR', 400, `Invalid limit parameter; must be an integer between 1 and ${maxLimit}`);
    }
    const parsed = Number(query.limit);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maxLimit) {
      throw new AppError('VALIDATION_ERROR', 400, `Invalid limit parameter; must be an integer between 1 and ${maxLimit}`);
    }
    limit = parsed;
  }

  let offset = 0;
  if (query.offset !== undefined) {
    if (typeof query.offset !== 'string' || !/^\d+$/.test(query.offset)) {
      throw new AppError('VALIDATION_ERROR', 400, `Invalid offset parameter; must be an integer between 0 and ${maxOffset}`);
    }
    const parsed = Number(query.offset);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maxOffset) {
      throw new AppError('VALIDATION_ERROR', 400, `Invalid offset parameter; must be an integer between 0 and ${maxOffset}`);
    }
    offset = parsed;
  }

  return { limit, offset };
}

export const ALLOWED_CALL_OUTCOMES: ReadonlySet<string> = new Set([
  'Interested',
  'Follow-up',
  'Not interested',
  'Converted',
  'Connected',
  'No Answer',
  'Busy',
  'Callback Requested',
  'Callback Scheduled',
  'Call Back Later',
  'Wrong Number',
  'Voicemail'
]);

const CALL_CREATE_KEYS: ReadonlySet<string> = new Set([
  'leadId',
  'outcome',
  'disposition',
  'duration',
  'notes',
  'timestamp',
  'callbackReminder'
]);

export interface ValidatedCallCreatePayload {
  leadId: string;
  outcome: string;
  duration: number;
  notes: string;
  callTimestamp: string;
  complianceTimestamp: Date;
  callbackReminder: string | null | undefined;
}

export function validateCallCreatePayload(
  body: unknown,
  options: { isProduction: boolean }
): ValidatedCallCreatePayload {
  const record = assertAllowedKeys(body, CALL_CREATE_KEYS, 'call request');
  const { leadId, outcome, disposition, duration, notes, timestamp, callbackReminder } = record;

  if (!validateBoundedText(leadId, 1, 200)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Lead ID required');
  }

  if (outcome !== undefined && outcome !== null && typeof outcome !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid call outcome');
  }
  if (disposition !== undefined && disposition !== null && typeof disposition !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid call disposition');
  }
  const rawOutcome = (typeof outcome === 'string' && outcome.trim())
    ? outcome
    : (typeof disposition === 'string' && disposition.trim())
      ? disposition
      : 'Connected';
  const resolvedOutcome = rawOutcome.trim();
  if (!ALLOWED_CALL_OUTCOMES.has(resolvedOutcome)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid call disposition/outcome');
  }

  if (duration !== undefined && duration !== null && !isBoundedNumber(duration, 86400)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Call duration must be between 0 and 86400 seconds.');
  }
  const parsedDuration = duration === undefined || duration === null ? 0 : Math.floor(Number(duration));

  let cleanNotes = '';
  if (notes !== undefined && notes !== null) {
    if (typeof notes !== 'string' || notes.includes('\0') || notes.length > 2000) {
      throw new AppError('VALIDATION_ERROR', 400, 'Call notes must be a string up to 2000 characters.');
    }
    cleanNotes = notes.trim();
  }

  const now = new Date();
  let callTimestamp = now.toISOString();
  let complianceTimestamp = now;
  if (timestamp !== undefined && timestamp !== null && timestamp !== '') {
    // Never allow client-supplied timestamps to bypass quiet-hours or rolling-window compliance in production.
    if (options.isProduction) {
      throw new AppError('VALIDATION_ERROR', 400, 'Client-supplied call timestamp is not permitted in production.');
    }
    if (!isLeadRevisionTimestamp(timestamp)) {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid call timestamp.');
    }
    const parsedTs = parseUtcDate(timestamp);
    if (!parsedTs) {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid call timestamp.');
    }
    callTimestamp = parsedTs.toISOString();
    complianceTimestamp = parsedTs;
  }

  let nextCallbackReminder: string | null | undefined = undefined;
  if (callbackReminder !== undefined) {
    if (callbackReminder === null || callbackReminder === '') {
      nextCallbackReminder = null;
    } else {
      if (!isLeadRevisionTimestamp(callbackReminder)) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid callbackReminder timestamp.');
      }
      const parsedCb = parseUtcDate(callbackReminder);
      if (!parsedCb) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid callbackReminder timestamp.');
      }
      nextCallbackReminder = parsedCb.toISOString();
    }
  }

  return {
    leadId: leadId.trim(),
    outcome: resolvedOutcome,
    duration: parsedDuration,
    notes: cleanNotes,
    callTimestamp,
    complianceTimestamp,
    callbackReminder: nextCallbackReminder
  };
}

const MESSAGE_CREATE_KEYS: ReadonlySet<string> = new Set([
  'leadId',
  'text',
  'channel',
  'direction',
  'overrideCompliance'
]);

export interface ValidatedMessageCreatePayload {
  leadId: string;
  text: string;
  channel: 'whatsapp' | 'sms';
  direction: 'outbound';
  overrideCompliance: boolean;
}

export function validateMessageCreatePayload(body: unknown): ValidatedMessageCreatePayload {
  const record = assertAllowedKeys(body, MESSAGE_CREATE_KEYS, 'message request');
  const { leadId, text, channel, direction = 'outbound', overrideCompliance = false } = record;
  if (
    !validateBoundedText(leadId, 1, 200) ||
    !validateBoundedText(text, 1, 2000) ||
    (channel !== undefined && channel !== 'whatsapp' && channel !== 'sms') ||
    direction !== 'outbound' ||
    typeof overrideCompliance !== 'boolean'
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'Invalid message input; inbound replies require a verified ingestion path'
    );
  }
  return {
    leadId: leadId.trim(),
    text: text.trim(),
    channel: (channel ?? 'whatsapp') as 'whatsapp' | 'sms',
    direction: 'outbound',
    overrideCompliance
  };
}

const SIMULATE_REPLY_KEYS: ReadonlySet<string> = new Set(['leadId', 'text', 'customText']);

export function validateSimulateReplyPayload(body: unknown): { leadId: string; replyText: string } {
  const record = assertAllowedKeys(body, SIMULATE_REPLY_KEYS, 'reply simulation request');
  const { leadId, text, customText } = record;
  if (!validateBoundedText(leadId, 1, 200)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid lead ID');
  }
  if (text !== undefined && typeof text !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reply text');
  }
  if (customText !== undefined && typeof customText !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reply text');
  }
  const replyText = text ?? customText ?? 'Synthetic reply for development testing.';
  if (!validateBoundedText(replyText, 1, 2000)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reply text');
  }
  return { leadId: leadId.trim(), replyText: replyText.trim() };
}

const TRANSCRIBE_KEYS: ReadonlySet<string> = new Set(['audioBase64', 'mimeType']);

export function validateTranscribePayload(body: unknown): { base64: string; mime: string } {
  const record = assertAllowedKeys(body, TRANSCRIBE_KEYS, 'transcription request');
  const { audioBase64, mimeType } = record;
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'audioBase64 string is required.');
  }
  if (mimeType !== undefined && !validateBoundedText(mimeType, 1, 100)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid or unsupported audio payload');
  }
  return validateAudioPayload(audioBase64, mimeType ?? 'audio/webm');
}

const TICKET_CREATE_KEYS: ReadonlySet<string> = new Set([
  'subject',
  'priority',
  'leadId',
  'initialMessage',
  'assignedRepId'
]);

export interface ValidatedTicketCreatePayload {
  subject: string;
  priority: 'Low' | 'Medium' | 'High';
  leadId: string | null;
  initialMessage: string | null;
  assignedRepId: string | undefined;
}

export function validateTicketCreatePayload(body: unknown): ValidatedTicketCreatePayload {
  const record = assertAllowedKeys(body, TICKET_CREATE_KEYS, 'ticket request');
  const { subject, priority = 'Medium', leadId, initialMessage, assignedRepId } = record;
  if (
    !validateBoundedText(subject, 1, 200) ||
    !['Low', 'Medium', 'High'].includes(priority as string) ||
    (leadId !== undefined && leadId !== null && !validateBoundedText(leadId, 1, 200)) ||
    (initialMessage !== undefined && initialMessage !== null && initialMessage !== '' && !validateBoundedText(initialMessage, 1, 2000)) ||
    (assignedRepId !== undefined && !validateBoundedText(assignedRepId, 1, 200))
  ) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid ticket input');
  }
  return {
    subject: subject.trim(),
    priority: priority as 'Low' | 'Medium' | 'High',
    leadId: typeof leadId === 'string' ? leadId.trim() : null,
    initialMessage: typeof initialMessage === 'string' && initialMessage.trim() ? initialMessage.trim() : null,
    assignedRepId: typeof assignedRepId === 'string' ? assignedRepId.trim() : undefined
  };
}

const TICKET_REPLY_KEYS: ReadonlySet<string> = new Set(['text', 'updateStatus']);

export function validateTicketReplyPayload(body: unknown): {
  text: string;
  updateStatus: 'Open' | 'In Progress' | 'Resolved' | undefined;
} {
  const record = assertAllowedKeys(body, TICKET_REPLY_KEYS, 'ticket reply request');
  const { text, updateStatus } = record;
  if (
    !validateBoundedText(text, 1, 2000) ||
    (updateStatus !== undefined && !['Open', 'In Progress', 'Resolved'].includes(updateStatus as string))
  ) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid reply input');
  }
  return {
    text: text.trim(),
    updateStatus: updateStatus as 'Open' | 'In Progress' | 'Resolved' | undefined
  };
}

const TICKET_UPDATE_KEYS: ReadonlySet<string> = new Set(['status', 'priority', 'assignedRepId']);

export function validateTicketUpdatePayload(body: unknown): {
  status: 'Open' | 'In Progress' | 'Resolved' | undefined;
  priority: 'Low' | 'Medium' | 'High' | undefined;
  assignedRepId: string | undefined;
} {
  const record = assertAllowedKeys(body, TICKET_UPDATE_KEYS, 'ticket update request');
  const { status, priority, assignedRepId } = record;
  if (
    (status !== undefined && !['Open', 'In Progress', 'Resolved'].includes(status as string)) ||
    (priority !== undefined && !['Low', 'Medium', 'High'].includes(priority as string)) ||
    (assignedRepId !== undefined && !validateBoundedText(assignedRepId, 1, 200))
  ) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid ticket input');
  }
  return {
    status: status as 'Open' | 'In Progress' | 'Resolved' | undefined,
    priority: priority as 'Low' | 'Medium' | 'High' | undefined,
    assignedRepId: typeof assignedRepId === 'string' ? assignedRepId.trim() : undefined
  };
}

// --- DP-SEC-001-C: Auth, Sessions & MFA ---
const LOGIN_KEYS: ReadonlySet<string> = new Set(['email', 'password', 'mfaCode', 'rememberMe']);
export function validateLoginPayload(body: unknown): {
  email: unknown;
  password: unknown;
  mfaCode: string | undefined;
  rememberMe: boolean | undefined;
} {
  const record = assertAllowedKeys(body, LOGIN_KEYS, 'login request');
  const { email, password, mfaCode, rememberMe } = record;
  if (mfaCode !== undefined && mfaCode !== null && mfaCode !== '') {
    if (typeof mfaCode !== 'string' || mfaCode.length > 100 || mfaCode.includes('\0')) {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid authenticator code format');
    }
  }
  if (rememberMe !== undefined && typeof rememberMe !== 'boolean') {
    throw new AppError('VALIDATION_ERROR', 400, 'rememberMe must be a boolean');
  }
  return {
    email,
    password,
    mfaCode: typeof mfaCode === 'string' && mfaCode.trim() ? mfaCode.trim() : undefined,
    rememberMe: typeof rememberMe === 'boolean' ? rememberMe : undefined
  };
}

const REFRESH_KEYS: ReadonlySet<string> = new Set(['expectedUserId']);
export function validateRefreshPayload(body: unknown): { expectedUserId: string | undefined } {
  const record = assertAllowedKeys(body, REFRESH_KEYS, 'refresh request');
  const { expectedUserId } = record;
  if (expectedUserId !== undefined && !validateBoundedText(expectedUserId, 1, 200)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid refresh request');
  }
  return { expectedUserId: expectedUserId as string | undefined };
}

const MFA_START_KEYS: ReadonlySet<string> = new Set(['password']);
export function validateMfaStartPayload(body: unknown): { password: unknown } {
  const record = assertAllowedKeys(body, MFA_START_KEYS, 'MFA start request');
  return { password: record.password };
}

const MFA_VERIFY_KEYS: ReadonlySet<string> = new Set(['password', 'code']);
export function validateMfaVerifyPayload(body: unknown): { password: unknown; code: unknown } {
  const record = assertAllowedKeys(body, MFA_VERIFY_KEYS, 'MFA verification request');
  return { password: record.password, code: record.code };
}

const SWITCH_USER_KEYS: ReadonlySet<string> = new Set(['userId']);
export function validateSwitchUserPayload(body: unknown): { userId: string } {
  const record = assertAllowedKeys(body, SWITCH_USER_KEYS, 'switch-user request');
  if (!validateBoundedText(record.userId, 1, 200)) {
    throw new AppError('VALIDATION_ERROR', 400, 'User ID is required');
  }
  return { userId: record.userId.trim() };
}

// --- DP-SEC-001-D: Compliance ---
const COMPLIANCE_CHECK_QUERY_KEYS: ReadonlySet<string> = new Set([
  'entityType',
  'entityId',
  'leadId',
  'channel'
]);
export function validateComplianceCheckQuery(query: Record<string, unknown>): void {
  assertAllowedKeys(query, COMPLIANCE_CHECK_QUERY_KEYS, 'query parameter');
}

// --- DP-SEC-001-E: Users, Settings & Feature Checks ---
const USER_CREATE_KEYS: ReadonlySet<string> = new Set([
  'name',
  'email',
  'role',
  'title',
  'phone',
  'password',
  'teamId',
  'managesTeamIds'
]);
export function validateUserCreatePayload(body: unknown): Record<string, unknown> {
  const record = assertAllowedKeys(body, USER_CREATE_KEYS, 'user creation request');
  if (record.title !== undefined && record.title !== null && !validateBoundedText(record.title, 0, 100)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid user title');
  }
  if (record.phone !== undefined && record.phone !== null && !validateBoundedText(record.phone, 0, 40)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid user phone');
  }
  return record;
}

const SETTINGS_FIELDS_KEYS: ReadonlySet<string> = new Set(['customFields']);
export function validateSettingsFieldsPayload(body: unknown): unknown[] {
  const record = assertAllowedKeys(body, SETTINGS_FIELDS_KEYS, 'custom fields request');
  if (!Array.isArray(record.customFields) || record.customFields.length > 100) {
    throw new AppError('VALIDATION_ERROR', 400, 'customFields must be an array of at most 100 items');
  }
  return record.customFields;
}

const SETTINGS_ROLES_KEYS: ReadonlySet<string> = new Set(['rolePermissions']);
export function validateSettingsRolesPayload(body: unknown): unknown[] {
  const record = assertAllowedKeys(body, SETTINGS_ROLES_KEYS, 'role permissions request');
  if (!Array.isArray(record.rolePermissions) || record.rolePermissions.length > 50) {
    throw new AppError('VALIDATION_ERROR', 400, 'rolePermissions must be an array of at most 50 items');
  }
  return record.rolePermissions;
}

const SETTINGS_PIPELINE_KEYS: ReadonlySet<string> = new Set(['pipelineStages', 'stages']);
export function validateSettingsPipelinePayload(body: unknown): unknown[] {
  const record = assertAllowedKeys(body, SETTINGS_PIPELINE_KEYS, 'pipeline stages request');
  const stages = record.pipelineStages ?? record.stages;
  if (!Array.isArray(stages) || stages.length > 50) {
    throw new AppError('VALIDATION_ERROR', 400, 'pipelineStages must be an array of at most 50 items');
  }
  return stages;
}

const FEATURE_CHECK_QUERY_KEYS: ReadonlySet<string> = new Set(['feature']);
export function validateFeatureCheckQuery(query: Record<string, unknown>): void {
  assertAllowedKeys(query, FEATURE_CHECK_QUERY_KEYS, 'query parameter');
  if (query.feature !== undefined && !validateBoundedText(query.feature, 1, 100)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid feature flag name');
  }
}

// --- DP-SEC-001-G & H01: Platform Operations ---
const TENANT_SUSPEND_KEYS: ReadonlySet<string> = new Set(['reason', 'suspensionReason']);
export function validateTenantSuspendPayload(body: unknown): { reason: string | null } {
  const record = assertAllowedKeys(body, TENANT_SUSPEND_KEYS, 'tenant suspension request');
  const raw = record.reason ?? record.suspensionReason;
  if (raw === undefined || raw === null || raw === '') return { reason: null };
  if (!validateBoundedText(raw, 1, 500)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Suspension reason must be 1 to 500 characters');
  }
  return { reason: raw.trim() };
}

export function assertEmptyBody(body: unknown, label: string): void {
  assertAllowedKeys(body, EMPTY_KEYS, label);
}

const CLIENT_SECURITY_EVENT_KEYS: ReadonlySet<string> = new Set([
  'eventType',
  'detectionCategory',
  'metadata'
]);
const ALLOWED_CLIENT_SECURITY_EVENTS: ReadonlySet<string> = new Set([
  'CLIENT_DEVTOOLS_RESTRICTION_TRIGGERED',
  'CLIENT_DEVTOOLS_SHORTCUT_BLOCKED',
  'CLIENT_AUTOMATION_DETECTED'
]);
const ALLOWED_CLIENT_DETECTION_CATEGORIES: ReadonlySet<string> = new Set([
  'devtools_restriction',
  'devtools_shortcut',
  'automation_detection',
  'client_deterrence'
]);

export function validateClientSecurityEventPayload(body: unknown): {
  eventType: string;
  detectionCategory: string | null;
  metadata: Record<string, string | number | boolean> | null;
} {
  const record = assertAllowedKeys(body, CLIENT_SECURITY_EVENT_KEYS, 'security event request');
  if (typeof record.eventType !== 'string' || !ALLOWED_CLIENT_SECURITY_EVENTS.has(record.eventType)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Unsupported client security eventType');
  }
  let detectionCategory: string | null = null;
  if (record.detectionCategory !== undefined && record.detectionCategory !== null) {
    if (
      typeof record.detectionCategory !== 'string' ||
      !ALLOWED_CLIENT_DETECTION_CATEGORIES.has(record.detectionCategory)
    ) {
      throw new AppError('VALIDATION_ERROR', 400, 'Unsupported client security detectionCategory');
    }
    detectionCategory = record.detectionCategory;
  }
  let metadata: Record<string, string | number | boolean> | null = null;
  if (record.metadata !== undefined && record.metadata !== null) {
    if (typeof record.metadata !== 'object' || Array.isArray(record.metadata)) {
      throw new AppError('VALIDATION_ERROR', 400, 'Security event metadata must be a plain object');
    }
    const entries = Object.entries(record.metadata as Record<string, unknown>);
    if (entries.length > 10) {
      throw new AppError('VALIDATION_ERROR', 400, 'Security event metadata exceeds maximum field count');
    }
    const clean = new Map<string, string | number | boolean>();
    for (const [k, v] of entries) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (!/^[a-zA-Z0-9_.-]{1,40}$/.test(k)) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid security event metadata key');
      }
      if (typeof v === 'string') {
        clean.set(k, v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200));
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        clean.set(k, v);
      } else if (typeof v === 'boolean') {
        clean.set(k, v);
      } else if (v !== null && v !== undefined) {
        throw new AppError('VALIDATION_ERROR', 400, 'Security event metadata values must be primitives');
      }
    }
    metadata = Object.fromEntries(clean);
  }
  return { eventType: record.eventType, detectionCategory, metadata };
}
