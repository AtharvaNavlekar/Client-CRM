import { runMigrations } from './migrate';
import { provisionDevelopmentData } from './provisionDev';
import {
  activateEmbeddedPostgres,
  db,
  isExternalPostgresRequired,
  isManagedPreviewRuntime,
  resolveEmbeddedPostgresDataDir,
  verifyRuntimeDatabaseRoles
} from './client';
import { sql } from 'drizzle-orm';

import { execSync } from 'child_process';
import fs from 'fs';

let databaseInitialized = false;
let lastInitError: string | null = null;

export function isDatabaseInitialized(): boolean {
  return databaseInitialized;
}

export function getDatabaseInitError(): string | null {
  return lastInitError;
}

function ensurePostgresRunning() {
  if (process.env.NODE_ENV === 'production') {
    return;
  }
  if (fs.existsSync('/app/pgdata')) {
    try {
      execSync('mkdir -p /var/run/postgresql && chown -R postgres:postgres /var/run/postgresql', { stdio: 'ignore' });
      execSync('su - postgres -c "/usr/lib/postgresql/15/bin/pg_ctl -D /app/pgdata -l /app/pgdata/logfile start"', { stdio: 'ignore' });
    } catch {
      // already running or managed externally
    }
  }
}

/**
 * Initializes the database on server startup.
 * Ensures connectivity, executes pending migrations, and runs idempotent dev provisioning.
 * Fails loudly on connectivity or migration errors instead of silently degrading.
 */
export async function initializeDatabase(): Promise<void> {
  databaseInitialized = false;
  lastInitError = null;

  try {
    const strictExternalDb =
      (process.env.NODE_ENV === 'production' && !isManagedPreviewRuntime()) ||
      isExternalPostgresRequired();
    const forceEmbedded =
      !strictExternalDb &&
      (process.env.USE_EMBEDDED_POSTGRES === 'true' || Boolean(process.env.PGLITE_DATA_DIR?.trim()));

    if (forceEmbedded) {
      const dataDir = resolveEmbeddedPostgresDataDir();
      await activateEmbeddedPostgres(dataDir);
      await db.execute(sql`SELECT 1 as connected`);
      console.log('[DB] Embedded PostgreSQL (PGlite) connection established.');
    } else {
      ensurePostgresRunning();

      // 1. Verify connection (with automatic embedded PostgreSQL fallback only when external DB is not strictly required)
      try {
        await db.execute(sql`SELECT 1 as connected`);
        console.log('[DB] PostgreSQL connection established.');
      } catch (connErr: any) {
        if (strictExternalDb) {
          throw new Error('Failed to connect to required external PostgreSQL database.');
        }
        const safeCode = connErr?.cause?.code || connErr?.code || 'CONNECTION_FAILED';
        console.warn(
          `[DB] External PostgreSQL unreachable (${safeCode}); starting persistent embedded PostgreSQL (PGlite)...`
        );
        await activateEmbeddedPostgres();
        await db.execute(sql`SELECT 1 as connected`);
        console.log('[DB] Embedded PostgreSQL (PGlite) connection established.');
      }
    }

    // Production runtime logins must never own schema or run DDL.
    if (process.env.NODE_ENV === 'production' && !isManagedPreviewRuntime()) await verifyRuntimeDatabaseRoles();
    else await runMigrations();

    // 3. Run development provisioning if in development mode or managed preview and not explicitly skipped
    const skipProvisioning = process.env.SKIP_DEV_PROVISIONING === 'true';
    if (!skipProvisioning && (process.env.NODE_ENV === 'development' || !process.env.NODE_ENV || isManagedPreviewRuntime())) {
      await provisionDevelopmentData();
    }

    databaseInitialized = true;
  } catch (err: any) {
    databaseInitialized = false;
    lastInitError = err?.message || 'Database initialization failed';
    console.error('[DB INIT ERROR]: Database initialization failed:', lastInitError);
    throw err;
  }
}
