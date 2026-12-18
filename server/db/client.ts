import { drizzle, PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePglite, PgliteDatabase } from 'drizzle-orm/pglite';
import { PGlite } from '@electric-sql/pglite';
import postgres from 'postgres';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as schema from './schema';
import * as dotenv from 'dotenv';
import {
  isManagedPreviewRuntime,
  isStrictProductionRuntime
} from '../security/runtimeEnvironment';

import { validateEnvironmentIsolation } from '../security/environmentIsolation';

dotenv.config();
// Must run before creating any runtime PostgreSQL client.
validateEnvironmentIsolation(process.env);

export { isManagedPreviewRuntime, isStrictProductionRuntime };

export function isExternalPostgresRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.REQUIRE_EXTERNAL_POSTGRES === 'true';
}

const isStrictProduction = () => isStrictProductionRuntime(process.env);

function resolveDatabaseUrl(): string {
  const configured = process.env.DATABASE_URL?.trim();

  if (isStrictProduction() || isExternalPostgresRequired()) {
    if (!configured) {
      throw new Error(
        isStrictProduction()
          ? '[DATABASE CRITICAL ERROR] DATABASE_URL environment variable is mandatory in production.'
          : '[DATABASE CRITICAL ERROR] DATABASE_URL environment variable is mandatory when REQUIRE_EXTERNAL_POSTGRES=true.'
      );
    }
    try {
      const parsed = new URL(configured);
      if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
        throw new Error('Unsupported protocol');
      }
    } catch {
      throw new Error(
        '[DATABASE CRITICAL ERROR] DATABASE_URL must be a valid PostgreSQL connection string.'
      );
    }
    return configured;
  }

  return configured || 'postgres://postgres@localhost:5432/crm_local';
}

const databaseUrl = resolveDatabaseUrl();

export const queryClient = postgres(databaseUrl, {
  prepare: false,
  connect_timeout: 3,
  connection: {
    TimeZone: 'UTC',
  },
});

const primaryDb = drizzle(queryClient, { schema });
const tenantDatabaseUrl = process.env.TENANT_DATABASE_URL?.trim();
const tenantQueryClient = tenantDatabaseUrl
  ? postgres(tenantDatabaseUrl, {
      prepare: false,
      connect_timeout: 3,
      connection: {
        TimeZone: 'UTC',
      },
    })
  : null;
const tenantDb = tenantQueryClient ? drizzle(tenantQueryClient, { schema }) : null;
type TenantTx = Parameters<Parameters<PostgresJsDatabase<typeof schema>['transaction']>[0]>[0];
type TenantScope = { tx: TenantTx; tenantId: string; actorId: string; afterCommit: Array<() => Promise<void>>; active: boolean };
const tenantStorage = new AsyncLocalStorage<TenantScope>();

export function isCurrentTenantTransaction(tenantId: string, actorId: string, executor: unknown): boolean {
  const scope = tenantStorage.getStore();
  return Boolean(scope?.active && scope.tenantId === tenantId && scope.actorId === actorId && scope.tx === executor);
}

export function deferTenantCommit(action: () => Promise<void>): boolean {
  const scope = tenantStorage.getStore();
  if (!scope) return false;
  if (!scope.active) throw new Error('Tenant transaction has ended');
  scope.afterCommit.push(action);
  return true;
}

export async function withTenantTransaction<T>(tenantId: string, actorId: string, work: (tx: TenantTx) => Promise<T>): Promise<T> {
  if (!tenantId || !actorId) throw new Error('Verified tenant and actor required');
  const existing = tenantStorage.getStore();
  if (existing) {
    if (!existing.active || existing.tenantId !== tenantId || existing.actorId !== actorId) throw new Error('Invalid nested tenant context');
    return work(existing.tx);
  }
  if (isStrictProduction() && !tenantDb) throw new Error('TENANT_DATABASE_URL is required in production');
  const executor = (tenantDb || dbHolder.current) as PostgresJsDatabase<typeof schema>;
  const callbacks: Array<() => Promise<void>> = [];
  const result = await executor.transaction(async tx => {
    await tx.execute(sql.raw('SET LOCAL ROLE dialpulse_tenant_runtime'));
    await tx.execute(sql`select set_config('dialpulse.tenant_id', ${tenantId}, true), set_config('dialpulse.actor_id', ${actorId}, true)`);
    const scope = { tx, tenantId, actorId, afterCommit: callbacks, active: true };
    try { return await tenantStorage.run(scope, () => work(tx)); }
    finally { scope.active = false; }
  });
  for (const callback of callbacks) await callback();
  return result;
}

export async function verifyRuntimeDatabaseRoles(): Promise<void> {
  if (!isStrictProduction()) return;
  if (!tenantDb || !tenantDatabaseUrl || tenantDatabaseUrl === databaseUrl) throw new Error('Separate tenant runtime database credentials required');
  for (const [runner, group, forbidden] of [[primaryDb, 'dialpulse_control_runtime', 'dialpulse_tenant_runtime'], [tenantDb, 'dialpulse_tenant_runtime', 'dialpulse_control_runtime']] as const) {
    const rows = await runner.execute(sql`
      SELECT r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
        EXISTS (SELECT 1 FROM pg_roles elevated WHERE (elevated.rolsuper OR elevated.rolbypassrls OR elevated.rolcreaterole OR elevated.rolcreatedb) AND pg_has_role(current_user,elevated.oid,'MEMBER')) AS elevated_member,
        pg_has_role(current_user, ${group}, 'MEMBER') AS expected,
        pg_has_role(current_user, ${forbidden}, 'MEMBER') AS forbidden,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND pg_has_role(current_user,c.relowner,'MEMBER')) AS owns_tables,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relrowsecurity AND c.relname IN ('tenants','users','teams','leads','calls','messages','tickets','ticket_replies','tenant_settings','compliance_rules','jobs','ai_usage','audit_logs','sessions','mfa_factors','tenant_lead_keys','request_receipts','loan_products','loan_product_policy_revisions','loan_product_eligibility_rules','loan_product_document_requirements','loan_product_workflow_stages','customer_financial_profiles','customer_loan_enquiries','customer_income_employment','customer_financial_obligations','customer_vehicle_relationships','customer_financial_profile_revisions')) AS protected_count
      FROM pg_roles r WHERE r.rolname=current_user
    `);
    const row = rows[0] as any;
    if (!row || row.rolsuper || row.rolbypassrls || row.rolcreaterole || row.rolcreatedb || row.elevated_member || !row.expected || row.forbidden || row.owns_tables || Number(row.protected_count) !== 28) throw new Error('Unsafe runtime database role or missing RLS migration');
  }
  const [permissions] = await primaryDb.execute(sql`SELECT EXISTS (SELECT 1 FROM unnest(ARRAY['leads','calls','messages','tickets','ticket_replies','tenant_lead_keys','request_receipts','loan_products','loan_product_policy_revisions','loan_product_eligibility_rules','loan_product_document_requirements','loan_product_workflow_stages','customer_financial_profiles','customer_loan_enquiries','customer_income_employment','customer_financial_obligations','customer_vehicle_relationships','customer_financial_profile_revisions']) t(name) WHERE has_table_privilege(current_user, 'public.' || t.name, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) AS raw_access`);
  if ((permissions as any)?.raw_access) throw new Error('Control database login has raw tenant data privileges');
}

type ActiveDb = PostgresJsDatabase<typeof schema> | PgliteDatabase<typeof schema>;

const dbHolder: {
  current: ActiveDb;
  embeddedClient: PGlite | null;
  usingEmbedded: boolean;
} = {
  current: primaryDb,
  embeddedClient: null,
  usingEmbedded: false,
};

export function resolveEmbeddedPostgresDataDir(): string {
  const configuredDir = process.env.PGLITE_DATA_DIR?.trim();
  if (configuredDir) {
    return path.resolve(configuredDir);
  }
  const preferred = path.join(process.cwd(), 'data', 'pgdata');
  try {
    fs.mkdirSync(path.dirname(preferred), { recursive: true });
    fs.accessSync(path.dirname(preferred), fs.constants.W_OK);
    return preferred;
  } catch {
    return path.join(os.tmpdir(), 'dialpulse-pgdata');
  }
}

export async function activateEmbeddedPostgres(
  dataDir = resolveEmbeddedPostgresDataDir()
): Promise<void> {
  if (isStrictProduction() || isExternalPostgresRequired()) {
    throw new Error(
      '[DATABASE CRITICAL ERROR] Embedded PostgreSQL (PGlite) fallback is prohibited when external PostgreSQL is required.'
    );
  }

  if (dbHolder.usingEmbedded && dbHolder.embeddedClient) {
    return;
  }

  fs.mkdirSync(path.dirname(dataDir), { recursive: true });
  const pglite = await PGlite.create({ dataDir });
  await pglite.exec("SET TIME ZONE 'UTC';");
  dbHolder.embeddedClient = pglite;
  dbHolder.current = drizzlePglite(pglite, { schema });
  dbHolder.usingEmbedded = true;

  // Quietly close unreachable postgres-js pool so no stray handles remain
  queryClient.end({ timeout: 1 }).catch(() => {});
}

export function isUsingEmbeddedPostgres(): boolean {
  return dbHolder.usingEmbedded;
}

export function getActiveDrizzleDb(): ActiveDb {
  return dbHolder.current;
}

export async function closeDatabaseConnections(): Promise<void> {
  const wasEmbedded = dbHolder.usingEmbedded;
  const errors: Error[] = [];

  if (dbHolder.embeddedClient) {
    try {
      await dbHolder.embeddedClient.close();
    } catch (err: any) {
      errors.push(err instanceof Error ? err : new Error(String(err)));
    } finally {
      dbHolder.embeddedClient = null;
      dbHolder.usingEmbedded = false;
    }
  }

  try {
    if (tenantQueryClient) await tenantQueryClient.end({ timeout: 5 });
    await queryClient.end({ timeout: 5 });
  } catch (err: any) {
    if (!wasEmbedded) {
      errors.push(err instanceof Error ? err : new Error(String(err)));
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(
      errors,
      `Failed to close database connections cleanly: ${errors.map((e) => e.message).join('; ')}`
    );
  }
}

export const db: PostgresJsDatabase<typeof schema> = new Proxy(
  {} as PostgresJsDatabase<typeof schema>,
  {
    get(_target, prop) {
      const scope = tenantStorage.getStore();
      if (scope && !scope.active) throw new Error('Tenant transaction has ended');
      const active = (scope?.tx || dbHolder.current) as any;
      const value = Reflect.get(active, prop, active);
      return typeof value === 'function' ? value.bind(active) : value;
    },
  }
);
