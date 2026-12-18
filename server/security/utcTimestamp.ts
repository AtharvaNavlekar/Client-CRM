/**
 * Parses database/API timestamps deterministically as UTC.
 * PostgreSQL `timestamp without time zone` strings and offset-less ISO timestamps
 * (e.g. "2026-12-17 10:00:00.123456" or "2026-12-17T10:00:00") would otherwise be
 * interpreted in the Node process local timezone (`TZ`), causing expiration drift
 * when `TZ` is non-UTC (such as `Asia/Kolkata`).
 */
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

export function normalizeUtcTimestampString(value: string): string {
  const trimmed = value.trim();
  if (DATE_ONLY_RE.test(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }
  const match = DATETIME_RE.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  const [, datePart, timePart, rawOffset] = match;
  let offset = 'Z';
  if (rawOffset) {
    if (rawOffset === 'z' || rawOffset === 'Z') {
      offset = 'Z';
    } else if (/^[+-]\d{2}$/.test(rawOffset)) {
      offset = `${rawOffset}:00`;
    } else if (/^[+-]\d{4}$/.test(rawOffset)) {
      offset = `${rawOffset.slice(0, 3)}:${rawOffset.slice(3)}`;
    } else {
      offset = rawOffset;
    }
  }
  return `${datePart}T${timePart}${offset}`;
}

export function parseUtcTimestampMs(value: string | Date | null | undefined): number {
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value !== 'string') {
    return NaN;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return NaN;
  }
  return Date.parse(normalizeUtcTimestampString(trimmed));
}

export function parseUtcDate(value: string | Date | null | undefined): Date | null {
  const ms = parseUtcTimestampMs(value);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

const UTC_STRING_RE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(?:Z|\+00(?::00)?)?$/i;

export function formatUtcIsoString(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const utcMatch = UTC_STRING_RE.exec(trimmed);
  if (utcMatch) {
    return `${utcMatch[1]}T${utcMatch[2]}Z`;
  }
  const parsed = parseUtcDate(trimmed);
  return parsed ? parsed.toISOString() : trimmed;
}

