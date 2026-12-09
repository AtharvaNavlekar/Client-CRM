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
export function allowDemoUserSwitch(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
}

// Fixed high-impact roles, independent of tenant-editable action grants.
// Production (including preview) cannot opt out. Dev/test may opt in.
export function requiresPrivilegedMfa(role: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const enforce = !['development', 'test'].includes(env.NODE_ENV || '') || env.REQUIRE_PRIVILEGED_MFA === 'true';
  return enforce && (platformRoles.has(role) || ['owner', 'cto', 'it', 'admin'].includes(role.toLowerCase()));
}
