import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export function databaseConfig(raw = process.env.MAINTENANCE_DATABASE_URL || process.env.DATABASE_URL) {
  if (!raw) throw new Error('Maintenance connection required');
  const url = new URL(raw), database = decodeURIComponent(url.pathname.slice(1));
  if (!['postgres:','postgresql:'].includes(url.protocol) || !url.hostname || !url.username || !/^[A-Za-z0-9_-]{1,63}$/.test(database)) throw new Error('Invalid maintenance connection');
  const env: NodeJS.ProcessEnv = { PATH:process.env.PATH, HOME:process.env.HOME, LANG:'C', SystemRoot:process.env.SystemRoot, PGHOST:url.hostname.replace(/^\[|\]$/g,''), PGPORT:url.port || '5432', PGUSER:decodeURIComponent(url.username), PGPASSWORD:decodeURIComponent(url.password), PGDATABASE:database, PGCONNECT_TIMEOUT:'10' };
  for (const [key,value] of url.searchParams) {
    if (!['sslmode','sslrootcert','sslcert','sslkey'].includes(key)) throw new Error('Unsupported connection option');
    env['PG'+key.toUpperCase()] = value;
  }
  if (process.env.NODE_ENV === 'production' && !['verify-ca','verify-full'].includes(env.PGSSLMODE || '')) throw new Error('Production maintenance requires verified TLS');
  return { database, env };
}
export function pgTool(command: 'psql' | 'pg_dump' | 'pg_restore', args: string[], env: NodeJS.ProcessEnv): string {
  try { return execFileSync(command,args,{env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:300000,maxBuffer:4*1024*1024}); }
  catch { throw new Error(command+' failed; inspect restricted operational diagnostics'); }
}
export async function checksum(file:string):Promise<string>{
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export function serverMajor(env: NodeJS.ProcessEnv): number {
  const version = Number(pgTool('psql',['-X','-At','-v','ON_ERROR_STOP=1','-c','SHOW server_version_num'],env).trim());
  if (!Number.isInteger(version) || version < 100000) throw new Error('Cannot identify PostgreSQL server version');
  return Math.floor(version / 10000);
}
export function requireMatchingClient(tool: 'pg_dump' | 'pg_restore', major: number, env: NodeJS.ProcessEnv): void {
  const match = pgTool(tool,['--version'],env).match(/PostgreSQL\)\s+(\d+)\./);
  if (!match || Number(match[1]) !== major) throw new Error('PostgreSQL maintenance client major must match server major');
}
