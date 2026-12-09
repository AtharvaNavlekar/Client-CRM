import 'dotenv/config';
import { mkdirSync, statSync, writeFileSync, chmodSync, renameSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { databaseConfig, pgTool, checksum, serverMajor, requireMatchingClient } from './lib/postgres-tools';

async function main(){
  const {env}=databaseConfig();
  const postgresMajor=serverMajor(env);
  requireMatchingClient('pg_dump',postgresMajor,env);
  requireMatchingClient('pg_restore',postgresMajor,env);
  const directory=path.resolve(process.env.BACKUP_DIR || path.join(process.cwd(),'backups','db'));
  mkdirSync(directory,{recursive:true,mode:0o700});
  if((statSync(directory).mode & 0o077)!==0) throw new Error('Backup directory must be private (0700)');
  const timestamp=new Date().toISOString();
  const backup=path.join(directory,'crm-backup-'+timestamp.replace(/[:.]/g,'-')+'-'+randomUUID()+'.dump'),partial=backup+'.partial',meta=backup.replace(/\.dump$/,'.meta.json');
  console.log('[Backup] Target: '+backup);
  try{
    writeFileSync(partial,'',{flag:'wx',mode:0o600});
    pgTool('pg_dump',['-Fc','--file',partial],env);
    chmodSync(partial,0o600);
    if(!statSync(partial).size)throw new Error('Empty backup');
    pgTool('pg_restore',['--list',partial],env);
    let appVersion='unknown';try{appVersion=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{}
    const metadata={timestamp,appVersion,postgresMajor,sizeBytes:statSync(partial).size,sha256:await checksum(partial),format:'postgres-custom'};
    renameSync(partial,backup);
    writeFileSync(meta,JSON.stringify(metadata,null,2)+'\n',{mode:0o600,flag:'wx'});
    console.log('[Backup] SUCCESS. Backup validated; upload to approved encrypted storage.');
  }catch(error){for(const file of [partial,backup,meta])if(existsSync(file))rmSync(file);throw error;}
}
main().catch(()=>{console.error('[Backup] Failed; no usable backup produced.');process.exitCode=1;});
