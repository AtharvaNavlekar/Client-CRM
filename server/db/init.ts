import { runMigrations } from './migrate';
import { provisionDevelopmentData } from './provisionDev';
import { activateEmbeddedPostgres, db } from './client';
import { sql } from 'drizzle-orm';

import { execSync } from 'child_process';
import fs from 'fs';

function ensurePostgresRunning() {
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
 */
export async function initializeDatabase(): Promise<void> {
  try {
    ensurePostgresRunning();

    // 1. Verify connection (with automatic embedded PostgreSQL fallback in non-production)
    try {
      await db.execute(sql`SELECT 1 as connected`);
      console.log('[DB] PostgreSQL connection established.');
    } catch (connErr: any) {
      if (process.env.NODE_ENV === 'production') {
        throw connErr;
      }
      console.warn(
        `[DB] External PostgreSQL unreachable (${connErr?.cause?.code || connErr?.code || connErr?.message || 'connection failed'}); starting persistent embedded PostgreSQL (PGlite) in data/pgdata...`
      );
      await activateEmbeddedPostgres();
      await db.execute(sql`SELECT 1 as connected`);
      console.log('[DB] Embedded PostgreSQL (PGlite) connection established.');
    }

    // 2. Run Drizzle migrations
    await runMigrations();

    // 3. Run development provisioning if in development mode
    if (process.env.NODE_ENV === 'development' || !process.env.NODE_ENV) {
      await provisionDevelopmentData();
    }
  } catch (err: any) {
    console.error('[DB INIT ERROR]: Failed to initialize database:', err);
    if (process.env.NODE_ENV === 'development') {
      console.warn('[DB INIT WARNING]: Server continuing with degraded database connectivity.');
    }
  }
}

