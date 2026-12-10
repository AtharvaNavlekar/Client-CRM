export function importPauseEnd(createdDate: string): string | undefined {
  const start = Date.parse(createdDate);
  if (Number.isFinite(start)) return new Date(start + 30 * 24 * 60 * 60 * 1000).toISOString();
}

// Old import jobs stored two different preference names. Translate on read so
// stored leads remain protected until an authorized preference edit replaces them.
export function normalizeImportedLead<T extends { preferences?: unknown; createdDate?: string }>(lead: T): T {
  const prefs = lead.preferences;
  if (!prefs || typeof prefs !== 'object' || !('optedOut' in prefs || 'paused30Days' in prefs)) return lead;
  const { optedOut, paused30Days, ...rest } = prefs as Record<string, unknown>;
  const end = paused30Days === true && !rest.pausedUntil && lead.createdDate ? importPauseEnd(lead.createdDate) : undefined;
  return { ...lead, preferences: {
    ...rest,
    ...(optedOut === true ? { isOptedOut: true } : {}),
    ...(paused30Days === true ? { isPaused30Days: true } : {}),
    ...(end ? { pausedUntil: end } : {})
  } };
}

const optOutKeys = ['isOptedOut', 'optedOut'] as const;
const pauseKeys = ['isPaused30Days', 'paused30Days', 'paused'] as const;
const contactColumns = [...optOutKeys, ...pauseKeys, 'blockedReason'] as const;

function importFlag(value: unknown): boolean {
  if (value == null || value === '') return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const flag = value.trim().toLowerCase();
    if (['true', 'yes', '1'].includes(flag)) return true;
    if (['false', 'no', '0', ''].includes(flag)) return false;
  }
  throw new Error('Contact restriction must be true or false.');
}

export function importContactRestrictions(row: Record<string, unknown>) {
  const nested = row.preferences;
  if (nested != null && (typeof nested !== 'object' || Array.isArray(nested))) throw new Error('Invalid contact preferences.');
  const sources = [row, (nested ?? {}) as Record<string, unknown>];
  function enabled(keys: readonly string[]) {
    return sources.flatMap(source => keys.map(key => importFlag(source[key]))).includes(true);
  }
  const reasons = sources.map(source => source.blockedReason).filter(reason => reason != null && reason !== '');
  for (const reason of reasons) {
    if (typeof reason !== 'string' || reason.length > 2000) throw new Error('Invalid contact block reason.');
  }
  return {
    isOptedOut: enabled(optOutKeys),
    isPaused30Days: enabled(pauseKeys),
    blockedReason: reasons.map(reason => (reason as string).trim()).find(Boolean) || null
  };
}

export function csvContactRestrictions(headers: string[], values: string[]) {
  const entries = new Map<string, string>();
  for (const [index, header] of headers.entries()) {
    const name = header.toLowerCase().replace(/[ _-]/g, '');
    const key = contactColumns.find(column => column.toLowerCase() === name);
    if (key) {
      if (entries.has(key)) throw new Error('Duplicate contact restriction column: ' + header);
      entries.set(key, values[index]);
    }
  }
  return importContactRestrictions(Object.fromEntries(entries));
}

// Preserve CSV column positions even when a quoted name or note contains commas or line breaks.
export function parseLeadCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, closed = false;
  const finishField = () => { row.push(field.trim()); field = ''; closed = false; };
  const finishRow = () => {
    finishField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (source[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === ',') finishField();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      finishRow();
    } else if (ch === '"' && !closed && !field.trim()) {
      field = '';
      quoted = true;
    } else if ((closed && ch.trim()) || ch === '"') throw new Error('Invalid CSV quoting.');
    else field += ch;
  }
  if (quoted) throw new Error('Unclosed quote in CSV.');
  finishRow();
  const headers = rows[0] || [];
  if (rows.length < 2) throw new Error('CSV requires a header and at least one lead.');
  if (headers.some(header => !header) || new Set(headers).size !== headers.length) throw new Error('CSV column names must be present and unique.');
  if (rows.some(cells => cells.length !== headers.length)) throw new Error('Each CSV row must have the same number of columns as the header.');
  return rows;
}
