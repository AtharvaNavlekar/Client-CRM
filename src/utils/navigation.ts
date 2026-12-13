import type { EffectiveAccessProfile, SecurityContext, UserRole } from '../types';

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

export type NavSectionId =
  | 'Workspace'
  | 'Customer Operations'
  | 'Communication'
  | 'Oversight & Insights'
  | 'Administration'
  | 'Platform';

export interface RouteMeta {
  view: AppViewId;
  path: string;
  title: string;
  section: NavSectionId;
  priority: number;
  requiresPlatformStaff?: boolean;
  requiresAction?: string;
  allowedRoles?: UserRole[];
  hideInNavRoles?: UserRole[];
}

export const APP_ROUTES: readonly RouteMeta[] = [
  { view: 'platform', path: '/platform', title: 'Platform Operations', section: 'Platform', priority: 1, requiresPlatformStaff: true },
  { view: 'dashboard', path: '/dashboard', title: 'Overview', section: 'Workspace', priority: 10 },
  { view: 'leads', path: '/leads', title: 'Leads', section: 'Customer Operations', priority: 20 },
  { view: 'pipeline', path: '/pipeline', title: 'Pipeline', section: 'Customer Operations', priority: 21 },
  { view: 'loan-products', path: '/loan-products', title: 'Loan Products', section: 'Customer Operations', priority: 22 },
  { view: 'calls', path: '/calls', title: 'Calls', section: 'Communication', priority: 30 },
  { view: 'whatsapp', path: '/messages', title: 'Messages', section: 'Communication', priority: 31 },
  { view: 'leaderboard', path: '/leaderboard', title: 'Team Performance', section: 'Oversight & Insights', priority: 40 },
  {
    view: 'reports',
    path: '/reports',
    title: 'Reports',
    section: 'Oversight & Insights',
    priority: 41,
    hideInNavRoles: ['telecaller', 'it'],
  },
  { view: 'compliance', path: '/compliance', title: 'Governance', section: 'Oversight & Insights', priority: 42 },
  { view: 'support', path: '/support', title: 'Support', section: 'Oversight & Insights', priority: 43 },
  {
    view: 'activity',
    path: '/activity',
    title: 'Audit',
    section: 'Administration',
    priority: 50,
    allowedRoles: ['owner', 'cto', 'it', 'platform_admin', 'platform_security'],
  },
  {
    view: 'settings',
    path: '/settings',
    title: 'Settings',
    section: 'Administration',
    priority: 51,
    allowedRoles: ['owner', 'cto', 'it'],
  },
  { view: 'home', path: '/getting-started', title: 'Getting Started', section: 'Workspace', priority: 90 },
] as const;

const PATH_TO_VIEW = new Map<string, AppViewId>(
  APP_ROUTES.map((route) => [route.path, route.view])
);

const VIEW_TO_META = new Map<AppViewId, RouteMeta>(
  APP_ROUTES.map((route) => [route.view, route])
);

function normalizeClientRole(role: string | undefined): string {
  return (role || '').trim().toLowerCase();
}

/**
 * Role-specific, business-language titles for navigation and page headers.
 */
export function getRoleModuleTitle(view: AppViewId, role?: string): string {
  const r = normalizeClientRole(role);
  if (r === 'telecaller') {
    if (view === 'dashboard') return 'My Work';
    if (view === 'leads') return 'My Customers';
    if (view === 'loan-products') return 'Active Loan Products';
    if (view === 'support') return 'Help & Support';
  }
  if (r === 'tl') {
    if (view === 'dashboard') return 'Team Overview';
    if (view === 'leads') return 'Team Leads';
    if (view === 'reports') return 'Team Reports';
  }
  if (r === 'tl_head') {
    if (view === 'dashboard') return 'Overview';
    if (view === 'leaderboard') return 'Team Performance';
  }
  if (r === 'owner') {
    if (view === 'dashboard') return 'Overview';
    if (view === 'leads') return 'Customers';
    if (view === 'compliance') return 'Governance';
    if (view === 'activity') return 'Audit';
  }
  if (r === 'cto') {
    if (view === 'dashboard') return 'System Overview';
    if (view === 'compliance') return 'Governance';
    if (view === 'support') return 'Technical Support';
    if (view === 'activity') return 'Audit';
    if (view === 'settings') return 'System Settings';
    if (view === 'leads') return 'Customers';
  }
  if (r === 'it') {
    if (view === 'dashboard') return 'System Overview';
    if (view === 'support') return 'Technical Support';
    if (view === 'activity') return 'Audit';
    if (view === 'settings') return 'Users & Access';
    if (view === 'leads') return 'Customers';
  }
  if (r === 'platform_support' && view === 'platform') return 'Platform Support';
  if (r === 'platform_security' && view === 'platform') return 'Platform Security';

  return VIEW_TO_META.get(view)?.title ?? 'Workspace';
}

/**
 * Resolves the role-appropriate default landing view after sign-in or root navigation.
 */
export function getDefaultViewForAccess(
  effectiveAccess: EffectiveAccessProfile | null | undefined,
  securityContext: SecurityContext | null | undefined
): AppViewId {
  if (securityContext?.isPlatformStaff && !securityContext?.impersonating) {
    return 'platform';
  }
  if (effectiveAccess?.defaultModule && VIEW_TO_META.has(effectiveAccess.defaultModule as AppViewId)) {
    return effectiveAccess.defaultModule as AppViewId;
  }
  return 'dashboard';
}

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
  defaultView: AppViewId = 'dashboard'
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

  // Legacy & human-friendly path aliases
  if (normalized === '/whatsapp') {
    return { view: 'whatsapp', path: '/messages', isRoot: false, isNotFound: false };
  }
  if (normalized === '/my-work') {
    return { view: 'dashboard', path: '/dashboard', isRoot: false, isNotFound: false };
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
  return VIEW_TO_META.get(view)?.path ?? '/dashboard';
}

/**
 * Return the document <title> for a view or error state.
 */
export function getDocumentTitleForView(
  view: AppViewId | null,
  isNotFound = false,
  role?: string
): string {
  if (isNotFound) return 'Page Not Found · DialPulse Client CRM';
  if (!view) return 'DialPulse Client CRM';
  const title = getRoleModuleTitle(view, role);
  return `${title} · DialPulse Client CRM`;
}

/**
 * Authoritative client-side route guard aligned 1:1 with backend EffectiveAccessProfile.
 */
export function canAccessView(
  view: AppViewId,
  securityContext: SecurityContext | null | undefined,
  canFn?: (action: string) => boolean,
  effectiveAccess?: EffectiveAccessProfile | null
): boolean {
  const meta = VIEW_TO_META.get(view);
  if (!meta) return false;

  if (effectiveAccess) {
    if (effectiveAccess.allowedModules.includes(view)) {
      return true;
    }
    return false;
  }

  if (meta.requiresPlatformStaff) {
    return Boolean(securityContext?.isPlatformStaff);
  }
  if (securityContext?.isPlatformStaff && !securityContext?.impersonating) {
    if (view === 'platform') return true;
    if (view === 'activity') {
      const role = normalizeClientRole(String(securityContext.actorRole || ''));
      return role === 'platform_admin' || role === 'platform_security';
    }
    return false;
  }

  if (meta.allowedRoles && meta.allowedRoles.length > 0 && securityContext) {
    const role = normalizeClientRole(String(securityContext.actorRole || ''));
    if (!meta.allowedRoles.includes(role as UserRole)) {
      if (view === 'settings' && canFn && (canFn('MANAGE_POLICY') || canFn('MANAGE_USERS'))) {
        return true;
      }
      return false;
    }
  }

  if (meta.requiresAction && canFn) {
    return canFn(meta.requiresAction);
  }

  return true;
}

/**
 * Primary navigation visibility check for Desktop Sidebar and Mobile Drawer.
 * Renders ONLY the concise, role-relevant primary destinations defined by backend EffectiveAccessProfile.
 */
export function canShowNavItem(
  view: AppViewId,
  securityContext: SecurityContext | null | undefined,
  canFn?: (action: string) => boolean,
  effectiveAccess?: EffectiveAccessProfile | null
): boolean {
  if (!canAccessView(view, securityContext, canFn, effectiveAccess)) return false;

  if (effectiveAccess) {
    return effectiveAccess.primaryNavModules.includes(view);
  }

  const meta = VIEW_TO_META.get(view);
  if (!meta) return false;
  if (meta.hideInNavRoles && securityContext) {
    const role = normalizeClientRole(String(securityContext.actorRole || ''));
    if (meta.hideInNavRoles.includes(role as UserRole)) {
      return false;
    }
  }
  return true;
}

export type MobileBottomNavItemId = AppViewId | 'add';

export interface MobileBottomNavSpec {
  id: MobileBottomNavItemId;
  label: string;
}

/**
 * Permission-driven mobile bottom navigation bar specification.
 * Guarantees unauthorized actions (e.g. Add Lead, Calls, Messages for CTO/IT/Platform staff)
 * never appear on mobile viewports.
 */
export function getMobileBottomNavItems(
  effectiveAccess: EffectiveAccessProfile | null | undefined,
  securityContext: SecurityContext | null | undefined
): MobileBottomNavSpec[] {
  const role = normalizeClientRole(effectiveAccess?.role || String(securityContext?.actorRole || ''));
  const isPlatformStaff = Boolean(securityContext?.isPlatformStaff) && !Boolean(securityContext?.impersonating);

  if (isPlatformStaff) {
    const items: MobileBottomNavSpec[] = [
      { id: 'platform', label: role === 'platform_security' ? 'Security' : role === 'platform_support' ? 'Support' : 'Platform' },
    ];
    if (effectiveAccess?.allowedModules.includes('activity') || role === 'platform_admin' || role === 'platform_security') {
      items.push({ id: 'activity', label: 'Audit' });
    }
    return items;
  }

  if (role === 'telecaller') {
    const items: MobileBottomNavSpec[] = [
      { id: 'dashboard', label: 'My Work' },
      { id: 'leads', label: 'Customers' },
    ];
    if (effectiveAccess?.capabilities.create) items.push({ id: 'add', label: 'Add' });
    items.push({ id: 'calls', label: 'Calls' });
    items.push({ id: 'whatsapp', label: 'Messages' });
    return items;
  }

  if (role === 'tl') {
    const items: MobileBottomNavSpec[] = [
      { id: 'dashboard', label: 'Overview' },
      { id: 'leads', label: 'Leads' },
    ];
    if (effectiveAccess?.capabilities.create) items.push({ id: 'add', label: 'Add' });
    items.push({ id: 'calls', label: 'Calls' });
    items.push({ id: 'reports', label: 'Reports' });
    return items;
  }

  if (role === 'tl_head') {
    const items: MobileBottomNavSpec[] = [
      { id: 'dashboard', label: 'Overview' },
      { id: 'leads', label: 'Leads' },
    ];
    if (effectiveAccess?.capabilities.create) items.push({ id: 'add', label: 'Add' });
    items.push({ id: 'pipeline', label: 'Pipeline' });
    items.push({ id: 'reports', label: 'Reports' });
    return items;
  }

  if (role === 'owner') {
    const items: MobileBottomNavSpec[] = [
      { id: 'dashboard', label: 'Overview' },
      { id: 'leads', label: 'Customers' },
    ];
    if (effectiveAccess?.capabilities.create) items.push({ id: 'add', label: 'Add' });
    items.push({ id: 'reports', label: 'Reports' });
    items.push({ id: 'settings', label: 'Settings' });
    return items;
  }

  if (role === 'cto') {
    return [
      { id: 'dashboard', label: 'Overview' },
      { id: 'compliance', label: 'Governance' },
      { id: 'support', label: 'Support' },
      { id: 'activity', label: 'Audit' },
      { id: 'settings', label: 'Settings' },
    ];
  }

  if (role === 'it') {
    return [
      { id: 'dashboard', label: 'Overview' },
      { id: 'support', label: 'Support' },
      { id: 'activity', label: 'Audit' },
      { id: 'settings', label: 'Users' },
    ];
  }

  return [{ id: 'dashboard', label: 'Overview' }];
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
