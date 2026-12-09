import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, statSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { databaseConfig, pgTool } from '../scripts/lib/postgres-tools';
test('synthetic PostgreSQL backup, isolated restore, RLS and tamper rejection',async()=>{
 assert.equal(process.env.CI,'true','Recovery rehearsal is restricted to synthetic CI infrastructure');
 const raw=process.env.DATABASE_URL!;
 const source=databaseConfig(raw);
 assert.match(source.database,/^dialpulse_ci_/);
 const name='dp_restore_'+randomBytes(6).toString('hex');
 const targetUrl=new URL(raw);targetUrl.pathname='/'+name;
 const target=databaseConfig(targetUrl.toString());
 const folder=mkdtempSync(path.join(tmpdir(),'dp-recovery-'));
 const run=(script:string,args:string[],env:NodeJS.ProcessEnv)=>execFileSync(process.execPath,['--import','tsx',script,...args],{env:{...process.env,...env},stdio:['ignore','pipe','pipe'],timeout:300000});
 let created=false;
 try{
  pgTool('psql',['-X','-v','ON_ERROR_STOP=1','-c','CREATE DATABASE '+name],source.env);created=true;
  run('scripts/backup.ts',[],{MAINTENANCE_DATABASE_URL:raw,BACKUP_DIR:folder});
  const file=path.join(folder,readdirSync(folder).find(x=>x.endsWith('.dump'))!);
  assert.equal(statSync(file).mode & 0o077,0);
  const env={MAINTENANCE_DATABASE_URL:targetUrl.toString(),RESTORE_CONFIRM:'true',RESTORE_TARGET_DATABASE:name};
  assert.throws(()=>run('scripts/restore.ts',[file],{...env,RESTORE_CONFIRM:'false'}));
  run('scripts/restore.ts',[file],env);
  const count=(e:NodeJS.ProcessEnv)=>pgTool('psql',['-X','-At','-v','ON_ERROR_STOP=1','-c','SELECT count(*) FROM leads'],e).trim();
  assert.equal(count(target.env),count(source.env));
  const denied=pgTool('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-c',"BEGIN; SET LOCAL ROLE dialpulse_tenant_runtime; SELECT count(*) FROM leads; ROLLBACK;"],target.env).trim();
  assert.equal(denied,'0','Restored RLS must deny reads without tenant context');
  assert.throws(()=>run('scripts/restore.ts',[file],env));
  appendFileSync(file,'tampered');
  assert.throws(()=>run('scripts/restore.ts',[file],env));
 }finally{if(created)pgTool('psql',['-X','-v','ON_ERROR_STOP=1','-c','DROP DATABASE '+name+' WITH (FORCE)'],source.env);rmSync(folder,{recursive:true,force:true});}
});
