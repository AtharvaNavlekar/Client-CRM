import type { SecurityContext, UserRole } from '../types';

export type AppViewId =
  | 'home'
  | 'leads'
  | 'dashboard'
  | 'pipeline'
  | 'calls'
  | 'whatsapp'
  | 'loan-products'
  | 'reports'
  | 'leaderboard'
  | 'support'
  | 'compliance'
  | 'activity'
  | 'settings'
  | 'platform';

export interface RouteMeta {
  view: AppViewId;
  path: string;
  title: string;
  section: 'Workspace' | 'Capture' | 'Communicate' | 'Operate' | 'Protect' | 'Administration' | 'Platform';
  requiresPlatformStaff?: boolean;
  requiresAction?: string;
  allowedRoles?: UserRole[];
}

export const APP_ROUTES: readonly RouteMeta[] = [
  { view: 'leads', path: '/leads', title: 'Leads', section: 'Capture' },
  { view: 'dashboard', path: '/dashboard', title: 'Dashboard', section: 'Workspace' },
  { view: 'home', path: '/getting-started', title: 'Getting Started', section: 'Workspace' },
  { view: 'pipeline', path: '/pipeline', title: 'Pipeline', section: 'Capture' },
  { view: 'calls', path: '/calls', title: 'Calls', section: 'Communicate' },
  { view: 'whatsapp', path: '/messages', title: 'Messages', section: 'Communicate' },
  { view: 'loan-products', path: '/loan-products', title: 'Loan Products', section: 'Operate' },
  { view: 'reports', path: '/reports', title: 'Reports', section: 'Operate' },
  { view: 'leaderboard', path: '/leaderboard', title: 'Leaderboard', section: 'Operate' },
  { view: 'support', path: '/support', title: 'Support', section: 'Operate' },
  { view: 'compliance', path: '/compliance', title: 'Compliance', section: 'Protect' },
  { view: 'activity', path: '/activity', title: 'Activity & Audit', section: 'Protect' },
  { view: 'settings', path: '/settings', title: 'Settings', section: 'Administration' },
  { view: 'platform', path: '/platform', title: 'Platform Operations', section: 'Platform', requiresPlatformStaff: true },
] as const;

const PATH_TO_VIEW = new Map<string, AppViewId>(
  APP_ROUTES.map((route) => [route.path, route.view])
);

const VIEW_TO_META = new Map<AppViewId, RouteMeta>(
  APP_ROUTES.map((route) => [route.view, route])
);

/**
 * Normalize a pathname by stripping query parameters, hashes, and trailing slashes.
 * Sensitive values (PII, tokens, phone numbers, financial values) must NEVER be encoded in routes.
 */
export function normalizeRoutePath(rawPath: string): string {
  const withoutHash = (rawPath || '/').split('#')[0] || '/';
  const withoutQuery = withoutHash.split('?')[0] || '/';
  const trimmed = withoutQuery.trim();
  if (!trimmed || trimmed === '/') return '/';
  const stripped = trimmed.replace(/\/+$/, '');
  return stripped.startsWith('/') ? stripped.toLowerCase() : `/${stripped.toLowerCase()}`;
}

export interface ResolvedRoute {
  view: AppViewId | null;
  path: string;
  isRoot: boolean;
  isNotFound: boolean;
}

/**
 * Resolve a browser pathname into a known CRM view or Not Found state.
 */
export function resolveRouteFromPath(
  pathname: string,
  defaultView: AppViewId = 'leads'
): ResolvedRoute {
  const normalized = normalizeRoutePath(pathname);
  if (normalized === '/') {
    return {
      view: defaultView,
      path: getPathForView(defaultView),
      isRoot: true,
      isNotFound: false,
    };
  }

  // Legacy alias support for /whatsapp -> /messages
  if (normalized === '/whatsapp') {
    return {
      view: 'whatsapp',
      path: '/messages',
      isRoot: false,
      isNotFound: false,
    };
  }

  const matched = PATH_TO_VIEW.get(normalized);
  if (matched) {
    return {
      view: matched,
      path: normalized,
      isRoot: false,
      isNotFound: false,
    };
  }

  return {
    view: null,
    path: normalized,
    isRoot: false,
    isNotFound: true,
  };
}

/**
 * Return the canonical URL path for a given CRM view ID.
 */
export function getPathForView(view: AppViewId): string {
  return VIEW_TO_META.get(view)?.path ?? '/leads';
}

/**
 * Return the document <title> for a view or error state.
 */
export function getDocumentTitleForView(view: AppViewId | null, isNotFound = false): string {
  if (isNotFound) return 'Page Not Found · DialPulse Client CRM';
  const meta = view ? VIEW_TO_META.get(view) : undefined;
  return meta ? `${meta.title} · DialPulse Client CRM` : 'DialPulse Client CRM';
}

/**
 * Client-side route access check aligned with server RBAC.
 * Note: Authoritative enforcement always happens on the Express backend;
 * this helper prevents showing inaccessible modules in navigation or direct URLs.
 */
export function canAccessView(
  view: AppViewId,
  securityContext: SecurityContext | null | undefined,
  canFn?: (action: string) => boolean
): boolean {
  const meta = VIEW_TO_META.get(view);
  if (!meta) return false;

  if (meta.requiresPlatformStaff) {
    return Boolean(securityContext?.isPlatformStaff);
  }

  if (meta.requiresAction && canFn) {
    return canFn(meta.requiresAction);
  }

  return true;
}

/**
 * Navigate via the HTML5 History API without triggering full page reloads.
 */
export function pushRoutePath(view: AppViewId, replace = false): void {
  if (typeof window === 'undefined' || !window.history) return;
  const targetPath = getPathForView(view);
  const currentPath = normalizeRoutePath(window.location.pathname);
  if (currentPath === targetPath && !window.location.search) return;

  if (replace) {
    window.history.replaceState({ view }, '', targetPath);
  } else {
    window.history.pushState({ view }, '', targetPath);
  }
}
