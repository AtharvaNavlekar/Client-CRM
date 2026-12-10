import { classifyRuntimeEnvironment } from './runtimeEnvironment';

// Platform authority requires both the persisted platform role and staff flag,
// and a global (non-tenant) identity. Contradictory records fail closed.
const platformRoles = new Set(['platform_admin', 'platform_support', 'platform_security']);
type Identity = { role: string; isPlatformStaff?: boolean | null; tenantId?: string | null };
export function classifyIdentity(user: Identity): 'platform' | 'tenant' | 'invalid' {
  const platformRole = platformRoles.has(user.role);
  if (platformRole || user.isPlatformStaff === true) {
    return platformRole && user.isPlatformStaff === true && !user.tenantId ? 'platform' : 'invalid';
  }
  return user.tenantId ? 'tenant' : 'invalid';
}

// The legacy demo account switch does not preserve actor attribution and must
// never become a production impersonation mechanism.
export function allowSyntheticIdentityShortcuts(env: NodeJS.ProcessEnv = process.env): boolean {
  // Preserve isolated development/test preview fixtures, but never let a
  // development NODE_ENV weaken explicit production or staging identity policy.
  if (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test') return false;
  const runtime = classifyRuntimeEnvironment(env);
  return runtime === 'local_development' || runtime === 'test' ||
    runtime === 'ai_studio_dev_preview' || runtime === 'ai_studio_shared_preview';
}

export function allowDemoUserSwitch(env: NodeJS.ProcessEnv = process.env): boolean {
  return allowSyntheticIdentityShortcuts(env);
}

// Fixed high-impact roles, independent of tenant-editable action grants.
// Production and staging cannot opt out. Isolated dev/test previews retain their existing fixture exception.
export function requiresPrivilegedMfa(role: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const enforce = !allowSyntheticIdentityShortcuts(env) || env.REQUIRE_PRIVILEGED_MFA === 'true';
  return enforce && (platformRoles.has(role) || ['owner', 'cto', 'it', 'admin'].includes(role.toLowerCase()));
}
