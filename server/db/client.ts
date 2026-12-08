import { drizzle, PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { drizzle as drizzlePglite, PgliteDatabase } from 'drizzle-orm/pglite';
import { PGlite } from '@electric-sql/pglite';
import postgres from 'postgres';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as schema from './schema';
import * as dotenv from 'dotenv';

dotenv.config();

export function isManagedPreviewRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.K_SERVICE && env.K_SERVICE.startsWith('ais-pre-'));
}

export function isExternalPostgresRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.REQUIRE_EXTERNAL_POSTGRES === 'true';
}

const isStrictProduction = () =>
  process.env.NODE_ENV === 'production' && !isManagedPreviewRuntime();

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
});

const primaryDb = drizzle(queryClient, { schema });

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
      const active = dbHolder.current as any;
      const value = Reflect.get(active, prop, active);
      return typeof value === 'function' ? value.bind(active) : value;
    },
  }
);
