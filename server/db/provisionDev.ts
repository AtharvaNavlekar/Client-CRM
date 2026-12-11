import { and, eq } from 'drizzle-orm';
import { hashPasswordAsync, isBcryptPasswordInput, verifyLoginPassword } from '../security/passwords';
import { db } from './client';
import { classifyRuntimeEnvironment, isManagedPreviewRuntime, isStrictProductionRuntime } from '../security/runtimeEnvironment';
import * as schema from './schema';
import {
  INITIAL_TENANTS,
  TEAMS,
  INITIAL_USERS,
  INITIAL_LEADS
} from '../seed/development';
import { DEFAULT_ROLE_PERMISSIONS } from '../seed/defaultRolePermissions';

export function isDevelopmentProvisioningAllowed(
  env: NodeJS.ProcessEnv = process.env
): { allowed: boolean; reason?: string } {
  if (env.SKIP_DEV_PROVISIONING === 'true') {
    return { allowed: false, reason: 'SKIP_DEV_PROVISIONING=true' };
  }

  const runtime = classifyRuntimeEnvironment(env);
  if (isStrictProductionRuntime(env) || runtime === 'staging') {
    return {
      allowed: false,
      reason: `Development provisioning is strictly prohibited in ${runtime} mode`
    };
  }

  const isDev = env.NODE_ENV === 'development' || !env.NODE_ENV;
  const isPreview = isManagedPreviewRuntime(env);
  const devFlag = env.ENABLE_DEV_PROVISIONING === 'true';

  if (!isDev && !isPreview && !devFlag) {
    return {
      allowed: false,
      reason: 'Development provisioning is disabled in non-development environments'
    };
  }

  return { allowed: true };
}

function resolveDevelopmentDemoPassword(env: NodeJS.ProcessEnv = process.env): {
  password: string;
  explicitlyConfigured: boolean;
} {
  const configured = env.DIALPULSE_DEV_DEMO_PASSWORD;
  if (configured !== undefined && configured.length > 0) {
    if (!isBcryptPasswordInput(configured)) {
      throw new Error(
        '[PROVISION CONFIG ERROR] DIALPULSE_DEV_DEMO_PASSWORD must be a non-empty UTF-8 string up to 72 bytes.'
      );
    }
    return { password: configured, explicitlyConfigured: true };
  }
  return { password: 'password123', explicitlyConfigured: false };
}

/**
 * Narrowly scoped development-only password recovery for synthetic seed accounts.
 * Updates ONLY rows whose BOTH `id` AND `email` exactly match `INITIAL_USERS`.
 * Refuses to execute in production, staging, or when development provisioning is disabled.
 * Never touches real customer accounts, invited users, or production administrators.
 */
export async function recoverSyntheticDevPasswords(
  env: NodeJS.ProcessEnv = process.env
): Promise<{ checked: number; updated: number }> {
  const check = isDevelopmentProvisioningAllowed(env);
  if (!check.allowed) {
    throw new Error(`[PROVISION REFUSED] ${check.reason || 'Development recovery not allowed'}`);
  }

  const { password } = resolveDevelopmentDemoPassword(env);
  const newHash = await hashPasswordAsync(password);
  let checked = 0;
  let updated = 0;

  for (const syntheticUser of INITIAL_USERS) {
    const normalizedEmail = syntheticUser.email.trim().toLowerCase();
    const existingRows = await db
      .select({ id: schema.users.id, email: schema.users.email, passwordHash: schema.users.passwordHash })
      .from(schema.users)
      .where(and(eq(schema.users.id, syntheticUser.id), eq(schema.users.email, normalizedEmail)))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) continue;
    checked++;

    const alreadyMatches = await verifyLoginPassword(password, existing.passwordHash);
    if (!alreadyMatches) {
      await db
        .update(schema.users)
        .set({ passwordHash: newHash })
        .where(and(eq(schema.users.id, syntheticUser.id), eq(schema.users.email, normalizedEmail)));
      updated++;
    }
  }

  if (updated > 0) {
    console.log(`[PROVISION] Synchronized development password hash for ${updated} synthetic account(s).`);
  }

  return { checked, updated };
}

/**
 * Idempotent development-only database provisioner.
 * Guarantees that tenants, teams, permissions, and demo users exist in PostgreSQL
 * for local development and testing without overwriting runtime workspace mutations on restart.
 *
 * STRICT SAFETY RULE:
 * This provisioner is completely disabled in production and staging environments.
 */
export async function provisionDevelopmentData(
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  const check = isDevelopmentProvisioningAllowed(env);
  if (!check.allowed) {
    const runtime = classifyRuntimeEnvironment(env);
    if (isStrictProductionRuntime(env) || runtime === 'staging') {
      console.error('[PROVISION CRITICAL ERROR] Refusing to run development provisioning in production or staging mode!');
    } else {
      console.log(`[PROVISION] Skipped: ${check.reason}.`);
    }
    return;
  }

  console.log('[PROVISION] Running idempotent development provisioning into PostgreSQL...');

  const { password: demoPassword, explicitlyConfigured } = resolveDevelopmentDemoPassword(env);
  const demoPasswordHash = await hashPasswordAsync(demoPassword);

  // 1. Provision Tenants (Non-destructive: never overwrites runtime changes)
  for (const tenant of INITIAL_TENANTS) {
    await db.insert(schema.tenants).values({
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      createdAt: tenant.createdAt || new Date().toISOString(),
      tier: tenant.tier,
      primaryContactName: tenant.primaryContactName,
      primaryContactEmail: tenant.primaryContactEmail,
      leadCap: tenant.leadCap,
      userCap: tenant.userCap,
      timezone: tenant.timezone || 'Asia/Kolkata'
    }).onConflictDoNothing();
  }

  // 2. Provision Teams (Non-destructive)
  for (const team of TEAMS) {
    await db.insert(schema.teams).values({
      id: team.id,
      name: team.name,
      location: team.location,
      tenantId: team.tenantId
    }).onConflictDoNothing();
  }

  // 3. Provision Global Default Role Permissions (Tenant overrides live in tenant_settings)
  for (const perm of DEFAULT_ROLE_PERMISSIONS) {
    await db.insert(schema.rolePermissions).values({
      role: perm.role,
      scope: perm.scope,
      actions: perm.actions,
      requiresApproval: perm.requiresApproval || [],
      canViewAllLeads: perm.canViewAllLeads ?? false,
      canExportData: perm.canExportData ?? false,
      canManageTemplates: perm.canManageTemplates ?? false
    }).onConflictDoUpdate({
      target: schema.rolePermissions.role,
      set: {
        scope: perm.scope,
        actions: perm.actions,
        requiresApproval: perm.requiresApproval || [],
        canViewAllLeads: perm.canViewAllLeads ?? false,
        canExportData: perm.canExportData ?? false,
        canManageTemplates: perm.canManageTemplates ?? false
      }
    });
  }

  // 4. Provision Demo Users (Non-destructive on existing users so restarts keep runtime changes)
  for (const u of INITIAL_USERS) {
    await db.insert(schema.users).values({
      id: u.id,
      tenantId: u.tenantId || null,
      name: u.name,
      email: u.email.trim().toLowerCase(),
      role: u.role,
      isPlatformStaff: u.isPlatformStaff ?? false,
      passwordHash: demoPasswordHash,
      avatar: u.avatar || null,
      title: u.title || null,
      phone: u.phone || null,
      teamId: u.teamId || null,
      managesTeamIds: u.managesTeamIds || null
    }).onConflictDoNothing();
  }

  // If an explicit development password is configured or synthetic recovery is requested,
  // re-sync ONLY known synthetic seed accounts so persistent dev DBs reflect the configured password.
  if (explicitlyConfigured || env.DIALPULSE_DEV_RECOVER_SYNTHETIC_PASSWORDS === 'true') {
    await recoverSyntheticDevPasswords(env);
  }

  // 5. Provision Sample Leads only if leads table is completely empty
  const existingLeads = await db.select({ id: schema.leads.id }).from(schema.leads).limit(1);
  if (existingLeads.length === 0 && INITIAL_LEADS.length > 0) {
    for (const lead of INITIAL_LEADS) {
      await db.insert(schema.leads).values({
        id: lead.id,
        tenantId: lead.tenantId,
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
        stage: lead.stage,
        source: lead.source,
        assignedRepId: lead.assignedRepId || 'usr-3',
        assignedRepName: lead.assignedRepName || null,
        teamId: lead.teamId || null,
        createdDate: (lead as any).createdDate || new Date().toISOString(),
        lastContactDate: (lead as any).lastContactDate || new Date().toISOString(),
        notes: lead.notes || '',
        industry: (lead as any).industry || null,
        value: (lead as any).value || 0,
        customFields: (lead as any).customFields || {}
      }).onConflictDoNothing();
    }
  }

  console.log('[PROVISION] Development demo accounts provisioned successfully.');
}
