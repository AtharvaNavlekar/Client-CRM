import 'dotenv/config';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { databaseConfig, pgTool, checksum, serverMajor, requireMatchingClient } from './lib/postgres-tools';

async function main(){
  const input=process.argv[2];
  if(!input||!input.endsWith('.dump'))throw new Error('Backup filename required');
  const backup=path.resolve(input),{database,env}=databaseConfig();
  if(process.env.RESTORE_CONFIRM!=='true'||process.env.RESTORE_TARGET_DATABASE!==database)throw new Error('Explicit confirmation and exact target required');
  const postgresMajor=serverMajor(env);
  requireMatchingClient('pg_restore',postgresMajor,env);
  const meta=JSON.parse(readFileSync(backup.replace(/\.dump$/,'.meta.json'),'utf8'));
  if(meta.format!=='postgres-custom'||meta.postgresMajor!==postgresMajor||meta.sizeBytes!==statSync(backup).size||!(/^[a-f0-9]{64}$/.test(meta.sha256))||meta.sha256!==await checksum(backup))throw new Error('Backup integrity verification failed');
  const existing=pgTool('psql',['-X','-At','-v','ON_ERROR_STOP=1','-c',"SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')"],env).trim();
  if(existing!=='0')throw new Error('Restore target must be empty');
  pgTool('pg_restore',['--list',backup],env);
  pgTool('pg_restore',['--single-transaction','--exit-on-error','--no-owner','--dbname='+database,backup],env);
  const verified=pgTool('psql',['-X','-At','-v','ON_ERROR_STOP=1','-c',"SELECT CASE WHEN to_regclass('public.users') IS NOT NULL AND to_regclass('public.audit_logs') IS NOT NULL AND (SELECT relrowsecurity FROM pg_class WHERE oid='public.leads'::regclass) THEN 'ok' ELSE 'invalid' END"],env).trim();
  if(verified!=='ok')throw new Error('Restored schema or RLS validation failed');
  console.log('[Restore] SUCCESS. Restoration verified. Review access and revoke restored sessions before traffic cutover.');
}
main().catch(()=>{console.error('[Restore] Failed; verify confirmation, empty target, checksum and maintenance permissions.');process.exitCode=1;});
