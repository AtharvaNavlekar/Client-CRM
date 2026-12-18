import {
  Lead,
  Call,
  Message,
  Ticket,
  User,
  ReportStats,
  AuditLog,
  BackupRecord,
  CustomField,
  RolePermission,
  PipelineStageConfig,
  ContactFrequencyRules,
  Team,
  LeadActivityResponse,
  LoanProductDetail,
  LoanProductListResponse,
  LoanProductPolicyRevision
} from '../types';

import { sessionSnapshot, replaceBrowserSession, applyRefreshedSession, withSessionCookieLock } from './browserSession';
import type { DashboardPeriodId, DashboardSummaryResponse } from '../utils/dashboardMetrics';

export function getStoredToken(): string | null {
  return sessionSnapshot().token;
}

export function setStoredTokens(token: string | null, userId: string | null = null): void {
  replaceBrowserSession(token, userId);
}

export function setStoredToken(token: string | null): void {
  setStoredTokens(token);
}

// Only an invalidation signal is shared. Never send access or refresh tokens
// over BroadcastChannel or use storage events to distribute credentials.
const authChannel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('dialpulse-auth-state-v1') : null;
if (authChannel) {
  authChannel.onmessage = event => {
    if (event.data !== 'identity-changed') return;
    replaceBrowserSession(null);
    notifyUnauthorized();
  };
}
function notifyIdentityChange(): void {
  authChannel?.postMessage('identity-changed');
}
function notifyUnauthorized(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('dialpulse:unauthorized'));
}

export function extractErrorMessage(data: any, fallback: string = 'An error occurred'): string {
  if (!data) return fallback;
  if (typeof data === 'string') return data;
  if (typeof data.error === 'string') return data.error;
  if (data.error && typeof data.error.message === 'string') return data.error.message;
  if (typeof data.message === 'string') return data.message;
  if (Array.isArray(data.errors) && data.errors.length > 0) {
    const first = data.errors[0];
    if (typeof first === 'string') return first;
    if (first && typeof first.message === 'string') return first.message;
  }
  if (typeof data.reason === 'string') return data.reason;
  try {
    const str = JSON.stringify(data);
    return str !== '{}' ? str : fallback;
  } catch {
    return fallback;
  }
}

export class ApiError extends Error {
  status: number;
  data: any;
  code?: string;
  constructor(message: any, status: number, data?: any) {
    const cleanMessage = typeof message === 'string' ? message : extractErrorMessage(message || data, `Request failed with status ${status}`);
    super(cleanMessage);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.code = data?.code || (data?.error && typeof data.error === 'object' ? data.error.code : undefined);
  }
}

let refreshFlight: { generation: number; promise: Promise<string | null> } | null = null;
let appSecurityLocked = false;

const JWT_PROACTIVE_REFRESH_BUFFER_MS = 15_000;

function parseJwtExpiryMs(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(decoded);
    return typeof payload?.exp === 'number' && Number.isFinite(payload.exp)
      ? payload.exp * 1000
      : null;
  } catch {
    return null;
  }
}

export function setAppSecurityLocked(locked: boolean): void {
  appSecurityLocked = locked;
}

export function isAppSecurityLocked(): boolean {
  return appSecurityLocked;
}

async function requestRefresh(expectedSubject: string | null): Promise<{ token: string; userId: string } | null> {
  const res = await fetch('/api/auth/refresh', {
    method: 'POST', credentials: 'include', cache: 'no-store', redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(expectedSubject ? { expectedUserId: expectedSubject } : {}),
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (typeof data.token !== 'string' || !data.token || typeof data.userId !== 'string' || !data.userId) return null;
  return data;
}

function refreshSession(): Promise<string | null> {
  const before = sessionSnapshot();
  if (refreshFlight?.generation === before.generation) return refreshFlight.promise;
  const promise = withSessionCookieLock(async () => {
    if (sessionSnapshot().generation !== before.generation) return null;
    try {
      const data = await requestRefresh(before.subject);
      if (!data || !applyRefreshedSession(before.generation, data.token, data.userId)) {
        if (sessionSnapshot().generation === before.generation) replaceBrowserSession(null);
        return null;
      }
      return data.token;
    } catch {
      if (sessionSnapshot().generation === before.generation) replaceBrowserSession(null);
      return null;
    }
  });
  refreshFlight = { generation: before.generation, promise };
  void promise.then(
    () => { if (refreshFlight?.promise === promise) refreshFlight = null; },
    () => { if (refreshFlight?.promise === promise) refreshFlight = null; }
  );
  return promise;
}

export async function authFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const path = url.split('?')[0];
  // URL normalization must not escape the API prefix or change origin.
  if (!path.startsWith('/api/') || /[\\\x00-\x20#]/.test(path) || /%(?:2e|2f|5c|25|00)/i.test(path) || path.split('/').some(part => part === '.' || part === '..') || url.includes('#')) {
    throw new ApiError('Only same-origin API paths are permitted', 400);
  }
  // If application is in SECURITY_LOCKED state, block outgoing CRM API calls
  if (appSecurityLocked) {
    const isAllowed =
      url.includes('/api/auth/logout') ||
      url.includes('/api/health') ||
      url.includes('/api/security/events');
    if (!isAllowed) {
      throw new ApiError(
        'Request blocked: Application is in SECURITY_LOCKED state due to active developer tools.',
        423,
        { code: 'SECURITY_LOCKED' }
      );
    }
  }

  const before = sessionSnapshot();
  const headers = new Headers(options.headers || {});
  const hasExplicitAuth = headers.has('Authorization');

  const isPublicOrAuthPath =
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/refresh') ||
    path.startsWith('/api/auth/logout') ||
    path.startsWith('/api/health') ||
    path.startsWith('/api/security/events');

  const canAutoRefresh =
    !hasExplicitAuth &&
    !isPublicOrAuthPath &&
    !path.startsWith('/api/auth/switch-user') &&
    !path.startsWith('/api/auth/mfa/confirm');

  let token = before.token;

  if (!token && !hasExplicitAuth && !isPublicOrAuthPath) {
    throw new ApiError('Authentication required', 401, { code: 'AUTH_REQUIRED' });
  }

  // Proactively refresh expired/expiring JWTs or await an already in-flight refresh
  // so protected endpoints (e.g. /api/dashboard/summary) do not receive doomed 401 requests.
  if (token && canAutoRefresh) {
    const inFlightRefresh = refreshFlight?.generation === before.generation ? refreshFlight.promise : null;
    const expiryMs = parseJwtExpiryMs(token);
    const isExpiredOrExpiring = expiryMs !== null && expiryMs <= Date.now() + JWT_PROACTIVE_REFRESH_BUFFER_MS;
    if (inFlightRefresh || isExpiredOrExpiring) {
      const refreshed = inFlightRefresh ? await inFlightRefresh : await refreshSession();
      if (refreshed && sessionSnapshot().generation === before.generation) {
        token = refreshed;
      } else {
        if (!sessionSnapshot().token) notifyUnauthorized();
        throw new ApiError('Session expired or authentication context changed', 401);
      }
    }
  }

  if (token && !hasExplicitAuth) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response = await fetch(url, {
    ...options,
    credentials: 'include',
    redirect: 'error',
    headers
  });

  // Never retry a pending request under a different identity. All waiting
  // requests share one settled promise, including failure paths.
  if (sessionSnapshot().generation !== before.generation) {
    throw new ApiError('Authentication context changed', 401);
  }
  if (response.status === 401 && token && canAutoRefresh) {
    const latest = sessionSnapshot();
    const refreshed = latest.token && latest.token !== token ? latest.token : await refreshSession();
    if (refreshed && sessionSnapshot().generation === before.generation) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      response = await fetch(url, { ...options, credentials: 'include', redirect: 'error', headers });
    } else {
      if (!sessionSnapshot().token) notifyUnauthorized();
      throw new ApiError('Session expired or authentication context changed', 401);
    }
  }
  if (sessionSnapshot().generation !== before.generation) {
    throw new ApiError('Authentication context changed', 401);
  }

  if (!response.ok) {
    let errorData: any;
    try {
      errorData = await response.json();
    } catch {
      errorData = { error: response.statusText || `Request failed with status ${response.status}` };
    }
    const fallbackMsg = response.statusText || `Request failed with status ${response.status}`;
    const errorMessage = extractErrorMessage(errorData, fallbackMsg);
    throw new ApiError(errorMessage, response.status, errorData);
  }

  return response;
}

export interface PaginationMeta {
  total: number | null;
  limit: number | null;
  offset: number | null;
  hasMore: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

const parseHeaderInt = (raw: string | null): number | null => {
  if (raw === null || raw.trim() === '') return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export function parsePaginationHeaders(headers: Headers, itemCount = 0): PaginationMeta {
  const total = parseHeaderInt(headers.get('X-Total-Count'));
  const limit = parseHeaderInt(headers.get('X-Limit'));
  const offset = parseHeaderInt(headers.get('X-Offset'));
  const rawHasMore = headers.get('X-Has-More');
  let hasMore = false;
  if (rawHasMore !== null && rawHasMore.trim() !== '') {
    const normalized = rawHasMore.trim().toLowerCase();
    hasMore = normalized === 'true' || normalized === '1';
  } else if (total !== null && offset !== null) {
    hasMore = offset + itemCount < total;
  }
  return { total, limit, offset, hasMore };
}

export async function fetchAllPages<T>(
  fetchPage: (params: { limit: number; offset: number }) => Promise<PaginatedResponse<T>>,
  options?: { pageSize?: number; maxPages?: number }
): Promise<{ items: T[]; truncated: boolean; total: number | null }> {
  const pageSize = Math.max(1, Math.min(500, options?.pageSize ?? 500));
  const maxPages = Math.max(1, Math.min(100, options?.maxPages ?? 20));
  const items: T[] = [];
  let offset = 0;
  let total: number | null = null;
  let truncated = false;

  for (let page = 0; page < maxPages; page += 1) {
    const res = await fetchPage({ limit: pageSize, offset });
    const batch = Array.isArray(res.items) ? res.items : [];
    items.push(...batch);
    if (res.pagination.total !== null) {
      total = res.pagination.total;
    }

    if (batch.length === 0 || !res.pagination.hasMore) {
      return { items, truncated: false, total };
    }

    offset += batch.length;
    if (page === maxPages - 1) {
      truncated = true;
    }
  }

  return { items, truncated, total };
}

export async function pollJobUntilDone<
  T extends { status?: string; errorDetails?: { message?: string }; resultMetadata?: Record<string, any> } = any
>(
  fetchJob: (jobId: string) => Promise<T>,
  jobId: string,
  options?: { intervalMs?: number; maxAttempts?: number }
): Promise<T> {
  const intervalMs = Math.max(0, options?.intervalMs ?? 750);
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 30);

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const job = await fetchJob(jobId);
    const status = String(job?.status || '').toUpperCase();
    if (status === 'COMPLETED') {
      return job;
    }
    if (status === 'FAILED') {
      throw new Error(job?.errorDetails?.message || 'Background job failed on the server.');
    }
    if (attempt < maxAttempts - 1 && intervalMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  throw new Error('Background job is still processing. Please refresh shortly to check the latest status.');
}

export const api = {
  // Users & Auth
  async getUsersPage(params?: { limit?: number; offset?: number }): Promise<PaginatedResponse<User>> {
    const query = new URLSearchParams();
    if (typeof params?.limit === 'number') query.append('limit', String(params.limit));
    if (typeof params?.offset === 'number') query.append('offset', String(params.offset));
    const qs = query.toString();
    const res = await authFetch(qs ? `/api/users?${qs}` : '/api/users');
    const items = await res.json();
    return {
      items: Array.isArray(items) ? items : [],
      pagination: parsePaginationHeaders(res.headers, Array.isArray(items) ? items.length : 0),
    };
  },

  async getUsers(params?: { limit?: number; offset?: number }): Promise<User[]> {
    const page = await api.getUsersPage(params);
    return page.items;
  },

  async login(email: string, password: string, mfaCode?: string, rememberMe?: boolean): Promise<{ user: User; token: string; securityContext?: any; permissions?: any; effectiveAccess?: any }> {
    return withSessionCookieLock(async () => {
      const payload: Record<string, unknown> = { email, password };
      if (mfaCode !== undefined) payload.mfaCode = mfaCode;
      if (typeof rememberMe === 'boolean') payload.rememberMe = rememberMe;
      const res = await fetch('/api/auth/login', {
        method: 'POST', credentials: 'include', cache: 'no-store', redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Login failed' }));
        throw new ApiError(extractErrorMessage(err, 'Login failed'), res.status, err);
      }
      const data = await res.json();
      setStoredTokens(data.token, data.user.id);
      notifyIdentityChange();
      return data;
    });
  },

  async switchUser(userId: string): Promise<{ user: User; token: string }> {
    return withSessionCookieLock(async () => {
      const res = await authFetch('/api/auth/switch-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
        signal: AbortSignal.timeout(15000)
      });
      const data = await res.json();
      setStoredTokens(data.token, data.user.id);
      notifyIdentityChange();
      return data;
    });
  },

  async refreshToken(): Promise<string | null> {
    return refreshSession();
  },

  async mfaStatus(): Promise<{ enabled: boolean; available: boolean; setupOnly: boolean }> {
    return (await authFetch('/api/auth/mfa/status')).json();
  },
  async mfaAction(action: 'start' | 'confirm' | 'step-up' | 'recovery-codes', password: string, code?: string): Promise<{ secret?: string; success?: boolean; recoveryCodes?: string[] }> {
    const perform = async () => {
      // MFA start has a password-only request contract. The setup form holds an
      // empty code until the key is generated; never send that field to /start.
      const payload = action === 'start' ? { password } : { password, code };
      const res = await authFetch('/api/auth/mfa/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await res.json();
      if (action === 'confirm') { setStoredTokens(null); notifyIdentityChange(); }
      return data;
    };
    return action === 'confirm' ? withSessionCookieLock(perform) : perform();
  },

  finishMfaSetup(): void { notifyUnauthorized(); },

  async getCurrentUser(): Promise<{ user: User; securityContext?: any; permissions?: any; effectiveAccess?: any }> {
    const res = await authFetch('/api/auth/me');
    return res.json();
  },

  async logout(): Promise<void> {
    return withSessionCookieLock(async () => {
      const before = sessionSnapshot();
      try {
        let token = before.token;
        const sendLogout = (value: string) => fetch('/api/auth/logout', {
          method: 'POST', credentials: 'include', cache: 'no-store', redirect: 'error',
          headers: { Authorization: `Bearer ${value}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000)
        });
        if (token) {
          let response = await sendLogout(token);
          if (response.status === 401 && before.subject && sessionSnapshot().generation === before.generation) {
            const refreshed = await requestRefresh(before.subject);
            if (refreshed?.userId === before.subject && sessionSnapshot().generation === before.generation) {
              response = await sendLogout(refreshed.token);
            }
          }
          if (!response.ok) throw new ApiError('Server logout could not be confirmed', response.status);
        } else {
          // Do not rotate an unknown identity's shared cookie to manufacture a
          // logout. The caller must report that server revocation is unconfirmed.
          throw new ApiError('Server logout could not be confirmed', 401);
        }
      } finally {
        if (sessionSnapshot().generation === before.generation) {
          setStoredTokens(null);
          notifyIdentityChange();
        }
      }
    });
  },

  async createUser(userData: Partial<User> & { password?: string }): Promise<User> {
    const res = await authFetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userData)
    });
    return res.json();
  },

  async getTeams(): Promise<Team[]> {
    const res = await authFetch('/api/teams');
    return res.json();
  },

  // Leads
  async getLeadsPage(params?: { repId?: string; source?: string; stage?: string; search?: string; limit?: number; offset?: number }): Promise<PaginatedResponse<Lead>> {
    const query = new URLSearchParams();
    if (params?.repId) query.append('repId', params.repId);
    if (params?.source) query.append('source', params.source);
    if (params?.stage) query.append('stage', params.stage);
    if (params?.search) query.append('search', params.search);
    if (typeof params?.limit === 'number') query.append('limit', String(params.limit));
    if (typeof params?.offset === 'number') query.append('offset', String(params.offset));

    const qs = query.toString();
    const res = await authFetch(qs ? `/api/leads?${qs}` : '/api/leads');
    const items = await res.json();
    return {
      items: Array.isArray(items) ? items : [],
      pagination: parsePaginationHeaders(res.headers, Array.isArray(items) ? items.length : 0),
    };
  },

  async getLeads(params?: { repId?: string; source?: string; stage?: string; search?: string; limit?: number; offset?: number }): Promise<Lead[]> {
    const page = await api.getLeadsPage(params);
    return page.items;
  },

  async getLead(id: string): Promise<Lead> {
    const res = await authFetch(`/api/leads/${encodeURIComponent(id)}`);
    return res.json();
  },

  async getLeadActivity(id: string): Promise<LeadActivityResponse> {
    const res = await authFetch(`/api/leads/${encodeURIComponent(id)}/activity`);
    return res.json();
  },

  async createLead(lead: Partial<Lead>): Promise<Lead> {
    const res = await authFetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lead)
    });
    return res.json();
  },

  async updateLead(id: string, updates: Partial<Lead> & { userName?: string; userRole?: string; version?: number; updatedAt?: string; confirmed?: boolean }): Promise<Lead & { requiresApproval?: boolean; message?: string }> {
    const res = await authFetch(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    return res.json();
  },

  async deleteLead(id: string, confirmed?: boolean): Promise<{ success?: boolean; id?: string; requiresApproval?: boolean; message?: string }> {
    const res = await authFetch(`/api/leads/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed })
    });
    return res.json();
  },

  async importLeads(leads: Partial<Lead>[]): Promise<{ jobId: string }> {
    const res = await authFetch('/api/leads/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leads })
    });
    return res.json();
  },

  async getJob(jobId: string): Promise<any> {
    const res = await authFetch(`/api/jobs/${encodeURIComponent(jobId)}`);
    return res.json();
  },

  async bulkUpdateLeads(leadIds: string[], updates: { stage?: string; assignedRepId?: string }): Promise<{ success?: boolean; count?: number; jobId?: string; status?: string }> {
    const res = await authFetch('/api/leads/bulk-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadIds, ...updates })
    });
    return res.json();
  },

  async exportLeads(
    format: 'csv' | 'json' = 'csv',
    confirmed?: boolean
  ): Promise<Blob | Lead[] | { requiresApproval?: boolean; message: string; jobId?: string; status?: string }> {
    const res = await authFetch(`/api/leads/export?format=${format}${confirmed ? '&confirmed=true' : ''}`);
    if (res.status === 202) {
      return res.json();
    }
    if (format === 'json') {
      return res.json();
    }
    return res.blob();
  },

  // Calls
  async getCallsPage(params?: { leadId?: string; repId?: string; limit?: number; offset?: number }): Promise<PaginatedResponse<Call>> {
    const query = new URLSearchParams();
    if (params?.leadId) query.append('leadId', params.leadId);
    if (params?.repId) query.append('repId', params.repId);
    if (typeof params?.limit === 'number') query.append('limit', String(params.limit));
    if (typeof params?.offset === 'number') query.append('offset', String(params.offset));

    const qs = query.toString();
    const res = await authFetch(qs ? `/api/calls?${qs}` : '/api/calls');
    const items = await res.json();
    return {
      items: Array.isArray(items) ? items : [],
      pagination: parsePaginationHeaders(res.headers, Array.isArray(items) ? items.length : 0),
    };
  },

  async getCalls(params?: { leadId?: string; repId?: string; limit?: number; offset?: number }): Promise<Call[]> {
    const page = await api.getCallsPage(params);
    return page.items;
  },

  async logCall(callData: {
    leadId: string;
    duration: number;
    outcome: string;
    notes?: string;
    callbackReminder?: string | null;
  }): Promise<{ call: Call; lead: Lead }> {
    const res = await authFetch('/api/calls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(callData)
    });
    return res.json();
  },

  // Messages
  async getMessagesPage(params?: { leadId?: string; limit?: number; offset?: number }): Promise<PaginatedResponse<Message>> {
    const query = new URLSearchParams();
    if (params?.leadId) query.append('leadId', params.leadId);
    if (typeof params?.limit === 'number') query.append('limit', String(params.limit));
    if (typeof params?.offset === 'number') query.append('offset', String(params.offset));
    const qs = query.toString();
    const res = await authFetch(qs ? `/api/messages?${qs}` : '/api/messages');
    const items = await res.json();
    return {
      items: Array.isArray(items) ? items : [],
      pagination: parsePaginationHeaders(res.headers, Array.isArray(items) ? items.length : 0),
    };
  },

  async getMessages(leadId?: string, params?: { limit?: number; offset?: number }): Promise<Message[]> {
    const page = await api.getMessagesPage({ leadId, limit: params?.limit, offset: params?.offset });
    return page.items;
  },

  async sendMessage(leadId: string, text: string, direction: 'inbound' | 'outbound' = 'outbound', overrideCompliance?: boolean): Promise<Message> {
    const res = await authFetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadId, text, direction, overrideCompliance })
    });
    return res.json();
  },

  async simulateIncomingReply(leadId: string, customText?: string): Promise<Message> {
    const res = await authFetch('/api/messages/simulate-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leadId, customText })
    });
    return res.json();
  },

  async simulateLeadReply(leadId: string, customText?: string): Promise<Message> {
    return this.simulateIncomingReply(leadId, customText);
  },

  // Compliance
  async getComplianceRules(): Promise<ContactFrequencyRules> {
    const res = await authFetch('/api/compliance/rules');
    return res.json();
  },

  async updateComplianceRules(rules: Partial<ContactFrequencyRules>): Promise<{ success: boolean; rules: ContactFrequencyRules }> {
    const res = await authFetch('/api/compliance/rules', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rules)
    });
    return res.json();
  },

  async checkCompliance(leadId: string, channel: 'Call' | 'WhatsApp' | 'SMS' = 'Call'): Promise<{
    allowed: boolean;
    reason?: string;
    code?: string;
    details?: string;
    currentCount?: number;
    maxAllowed?: number;
  }> {
    const res = await authFetch(`/api/compliance/check?leadId=${encodeURIComponent(leadId)}&channel=${channel}`);
    return res.json();
  },

  // Tickets
  async getTicketsPage(params?: { limit?: number; offset?: number }): Promise<PaginatedResponse<Ticket>> {
    const query = new URLSearchParams();
    if (typeof params?.limit === 'number') query.append('limit', String(params.limit));
    if (typeof params?.offset === 'number') query.append('offset', String(params.offset));
    const qs = query.toString();
    const res = await authFetch(qs ? `/api/tickets?${qs}` : '/api/tickets');
    const items = await res.json();
    return {
      items: Array.isArray(items) ? items : [],
      pagination: parsePaginationHeaders(res.headers, Array.isArray(items) ? items.length : 0),
    };
  },

  async getTickets(params?: { limit?: number; offset?: number }): Promise<Ticket[]> {
    const page = await api.getTicketsPage(params);
    return page.items;
  },

  async createTicket(ticketData: {
    subject: string;
    priority: string;
    leadId?: string;
    initialMessage?: string;
    assignedRepId?: string;
  }): Promise<Ticket> {
    const res = await authFetch('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ticketData)
    });
    return res.json();
  },

  async replyTicket(
    ticketId: string,
    replyData: string | { text: string; updateStatus?: string },
    updateStatus?: string
  ): Promise<Ticket> {
    const text = typeof replyData === 'string' ? replyData : replyData.text;
    const status = typeof replyData === 'object' ? (replyData.updateStatus || updateStatus) : updateStatus;
    const payload = status !== undefined ? { text, updateStatus: status } : { text };
    const res = await authFetch(`/api/tickets/${ticketId}/replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.json();
  },

  async updateTicket(ticketId: string, updates: { status?: string; priority?: string; assignedRepId?: string }): Promise<Ticket> {
    const res = await authFetch(`/api/tickets/${ticketId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    });
    return res.json();
  },

  // Dashboard Summary (DP-UX-015: server-authorized, period-consistent)
  async getDashboardSummary(
    params?: {
      period?: DashboardPeriodId;
      startDate?: string;
      endDate?: string;
    },
    signal?: AbortSignal
  ): Promise<DashboardSummaryResponse> {
    const query = new URLSearchParams();
    if (params?.period) query.set('period', params.period);
    if (params?.period === 'custom' && params.startDate && params.endDate) {
      query.set('startDate', params.startDate);
      query.set('endDate', params.endDate);
    }
    const qs = query.toString();
    const res = await authFetch(`/api/dashboard/summary${qs ? `?${qs}` : ''}`, { signal });
    return res.json();
  },

  // Reports
  async getReports(): Promise<ReportStats> {
    const res = await authFetch('/api/reports');
    return res.json();
  },

  // Audit Logs
  async getAuditLogs(): Promise<AuditLog[]> {
    const res = await authFetch('/api/audit-logs');
    return res.json();
  },



  // Message Queue & Health
  async getMessageHealth(): Promise<{
    totalOutbound: number;
    delivered: number;
    queued: number;
    retrying: number;
    failed: number;
    deliveryRate: number;
  }> {
    const res = await authFetch('/api/messages/health');
    return res.json();
  },

  // Settings
  async getSettings(): Promise<{
    customFields: CustomField[];
    rolePermissions: RolePermission[];
    pipelineStages: PipelineStageConfig[];
    autoAssignmentEnabled: boolean;
    autoAssignmentSupported?: boolean;
    canManageSettings?: boolean;
  }> {
    const res = await authFetch('/api/settings');
    return res.json();
  },

  async updateCustomFields(customFields: CustomField[]): Promise<{ success: boolean; customFields: CustomField[] }> {
    const res = await authFetch('/api/settings/fields', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customFields })
    });
    return res.json();
  },

  async updateRolePermissions(rolePermissions: RolePermission[]): Promise<{ success: boolean; rolePermissions: RolePermission[] }> {
    const res = await authFetch('/api/settings/roles', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rolePermissions })
    });
    return res.json();
  },

  async updatePipelineStages(pipelineStages: PipelineStageConfig[]): Promise<{ success: boolean; pipelineStages: PipelineStageConfig[] }> {
    const res = await authFetch('/api/settings/pipeline', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pipelineStages })
    });
    return res.json();
  },

  async toggleAutoAssignment(enabled: boolean): Promise<{ success: boolean; autoAssignmentEnabled: boolean }> {
    const res = await authFetch('/api/settings/auto-assignment', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled })
    });
    return res.json();
  },

  async logSecurityEvent(payload: {
    eventType: string;
    detectionCategory?: string;
    metadata?: Record<string, any>;
  }): Promise<void> {
    try {
      await authFetch('/api/security/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {
      // Telemetry failures are non-fatal
    }
  },

  // Loan Product Management (DP-CRM-002-A)
  async getLoanProducts(filters?: {
    search?: string;
    category?: string;
    status?: string;
  }): Promise<LoanProductListResponse> {
    const params = new URLSearchParams();
    if (filters?.search?.trim()) params.set('search', filters.search.trim());
    if (filters?.category) params.set('category', filters.category);
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString();
    const res = await authFetch(`/api/loan-products${qs ? `?${qs}` : ''}`);
    return res.json();
  },

  async getLoanProduct(id: string): Promise<LoanProductDetail> {
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}`);
    return res.json();
  },

  async createLoanProduct(payload: Record<string, unknown>): Promise<LoanProductDetail> {
    const res = await authFetch('/api/loan-products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.json();
  },

  async updateLoanProduct(id: string, payload: Record<string, unknown>): Promise<LoanProductDetail> {
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.json();
  },

  async activateLoanProduct(id: string, version: number, reason?: string): Promise<LoanProductDetail> {
    const body: Record<string, unknown> = { version };
    if (reason && reason.trim()) body.reason = reason.trim();
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.json();
  },

  async deactivateLoanProduct(id: string, version: number, reason?: string): Promise<LoanProductDetail> {
    const body: Record<string, unknown> = { version };
    if (reason && reason.trim()) body.reason = reason.trim();
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}/deactivate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.json();
  },

  async getLoanProductRevisions(id: string): Promise<{ revisions: LoanProductPolicyRevision[] }> {
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}/revisions`);
    return res.json();
  },

  async createLoanProductRevision(id: string, payload: Record<string, unknown>): Promise<LoanProductDetail> {
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}/revisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.json();
  },

  async updateLoanProductEligibility(id: string, payload: Record<string, unknown>): Promise<LoanProductDetail> {
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}/eligibility`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.json();
  },

  async updateLoanProductDocuments(id: string, payload: Record<string, unknown>): Promise<LoanProductDetail> {
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}/documents`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.json();
  },

  async updateLoanProductWorkflow(id: string, payload: Record<string, unknown>): Promise<LoanProductDetail> {
    const res = await authFetch(`/api/loan-products/${encodeURIComponent(id)}/workflow`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.json();
  }
};
