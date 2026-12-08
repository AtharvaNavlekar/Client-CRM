import { migrate as migratePostgresJs } from 'drizzle-orm/postgres-js/migrator';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { sql } from 'drizzle-orm';
import * as schema from './schema';
import {
  activateEmbeddedPostgres,
  closeDatabaseConnections,
  db,
  getActiveDrizzleDb,
  isExternalPostgresRequired,
  isUsingEmbeddedPostgres,
} from './client';
import fs from 'fs';
import path from 'path';

function resolveMigrationsFolder(): string {
  const candidates = [
    path.resolve(process.cwd(), 'server', 'db', 'migrations'),
    path.resolve(process.cwd(), 'dist', 'migrations'),
  ];
  if (typeof __dirname === 'string') {
    candidates.push(path.resolve(__dirname, 'migrations'));
  }
  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      return dir;
    }
  }
  return candidates[0];
}

/**
 * Runs pending Drizzle migrations using the active PostgreSQL client.
 * Safe and idempotent.
 */
export async function runMigrations(): Promise<void> {
  const migrationsFolder = resolveMigrationsFolder();
  console.log(`[MIGRATION] Applying PostgreSQL migrations from: ${migrationsFolder}`);

  const activeDb = getActiveDrizzleDb();
  if (isUsingEmbeddedPostgres()) {
    await migratePglite(activeDb as PgliteDatabase<typeof schema>, { migrationsFolder });
  } else {
    await migratePostgresJs(activeDb as PostgresJsDatabase<typeof schema>, { migrationsFolder });
  }
  console.log('[MIGRATION] All Drizzle migrations verified and applied successfully.');
}

async function runCliMigrations(): Promise<void> {
  if (isExternalPostgresRequired()) {
    await db.execute(sql`SELECT 1 as connected`);
    await runMigrations();
    return;
  }

  if (process.env.NODE_ENV !== 'production') {
    const forceEmbedded =
      process.env.USE_EMBEDDED_POSTGRES === 'true' || Boolean(process.env.PGLITE_DATA_DIR?.trim());
    if (forceEmbedded) {
      await activateEmbeddedPostgres();
    } else {
      try {
        await db.execute(sql`SELECT 1 as connected`);
      } catch {
        await activateEmbeddedPostgres();
      }
    }
  }
  await runMigrations();
}

// Direct execution entrypoint (e.g., via `npm run db:migrate`)
if (process.argv[1] && (process.argv[1].endsWith('migrate.ts') || process.argv[1].endsWith('migrate.js'))) {
  runCliMigrations()
    .then(async () => {
      console.log('[MIGRATION] Database schema migration completed successfully.');
      await closeDatabaseConnections();
      process.exit(0);
    })
    .catch(async (error) => {
      console.error('[MIGRATION FAILED]:', error?.message || 'Migration error');
      await closeDatabaseConnections();
      process.exit(1);
    });
}
