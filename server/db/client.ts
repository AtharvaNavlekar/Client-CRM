import { drizzle, PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { drizzle as drizzlePglite, PgliteDatabase } from 'drizzle-orm/pglite';
import { PGlite } from '@electric-sql/pglite';
import postgres from 'postgres';
import fs from 'fs';
import path from 'path';
import * as schema from './schema';
import * as dotenv from 'dotenv';

dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

function resolveDatabaseUrl(): string {
  const configured = process.env.DATABASE_URL?.trim();

  if (isProduction) {
    if (!configured) {
      throw new Error(
        '[DATABASE CRITICAL ERROR] DATABASE_URL environment variable is mandatory in production.'
      );
    }
    try {
      const parsed = new URL(configured);
      if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
        throw new Error('Unsupported protocol');
      }
    } catch {
      throw new Error(
        '[DATABASE CRITICAL ERROR] DATABASE_URL must be a valid PostgreSQL connection string in production.'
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
  return path.join(process.cwd(), 'data', 'pgdata');
}

export async function activateEmbeddedPostgres(
  dataDir = resolveEmbeddedPostgresDataDir()
): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      '[DATABASE CRITICAL ERROR] Embedded PostgreSQL (PGlite) fallback is prohibited in production.'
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
  if (dbHolder.embeddedClient) {
    await dbHolder.embeddedClient.close();
    dbHolder.embeddedClient = null;
    dbHolder.usingEmbedded = false;
  }
  await queryClient.end({ timeout: 1 }).catch(() => {});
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
