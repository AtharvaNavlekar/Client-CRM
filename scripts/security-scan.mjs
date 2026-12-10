// High-confidence format checks; print locations/categories only, never matched values.
import {execFileSync,spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFileSync,openSync,fstatSync,closeSync,constants} from 'node:fs';
const patterns=[
 ['private-key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
 ['github-token',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b/],
 ['google-api-key',/\bAIza[0-9A-Za-z_-]{35}\b/],
 ['aws-access-key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
 ['openai-key',/\bsk-(?:proj-)?[A-Za-z0-9_-]{35,}\b/]
];
const hits=new Set();
function scan(line,where){for(const [kind,re] of patterns)if(re.test(line))hits.add(where+' '+kind);}
for(const file of execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean)){
 if(file==='bun.lock')continue;
 // Inspect and read the same non-following file descriptor, not a path checked earlier.
 let fd;
 try{
   fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   const stats=fstatSync(fd);
   if(!stats.isFile()||stats.size>5*1024*1024){console.error('Review unsupported tracked file:',file);process.exitCode=1;continue;}
   for(const line of readFileSync(fd,'utf8').split('\n'))scan(line,'HEAD:'+file);
 }catch{console.error('Unable to safely scan tracked file:',file);process.exitCode=1;}
 finally{if(fd!==undefined)closeSync(fd);}
}
if(process.argv.includes('--history')){
 const child=spawn('git',['log','--all','--full-history','--format=commit:%H','--no-ext-diff','--no-textconv','-p','--'],{stdio:['ignore','pipe','ignore']});
 const closed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
 let where='history';
 for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
  if(/^commit:[0-9a-f]{40}$/.test(line))where=line;
  else if(line.startsWith('+')&&!line.startsWith('+++'))scan(line,where);
 }
 if(await closed!==0)throw new Error('History scan failed');
}
for(const hit of hits)console.error('Potential secret:',hit);
console.log('Repository scan:',hits.size,'potential matches (high-confidence formats only).');
if(hits.size)process.exitCode=1;
