// TypeScript-aware local dependency index; no network or source upload.
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const root=process.cwd();
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(f=>/\.(ts|tsx|js|cjs|mjs)$/.test(f)&&!f.startsWith('scratch/'));
const tracked=new Set(execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean));
const known=new Set(files),edges=[],assets=[],unresolved=[];
const config=ts.readConfigFile(path.join(root,'tsconfig.json'),ts.sys.readFile);
if(config.error)throw new Error('Cannot read TypeScript project configuration');
const options=ts.parseJsonConfigFileContent(config.config,ts.sys,root).options;
const host=ts.sys,cache=ts.createModuleResolutionCache(root,host.useCaseSensitiveFileNames?x=>x:x=>x.toLowerCase(),options);
for(const file of files){
 const source=readFileSync(file,'utf8');
 const parsed=ts.preProcessFile(source,true,true);
 for(const entry of parsed.importedFiles){
  const spec=entry.fileName;
  if(!spec.startsWith('.')&&!spec.startsWith('@/'))continue;
  const result=ts.resolveModuleName(spec,path.join(root,file),options,host,cache).resolvedModule;
  const target=result?path.relative(root,result.resolvedFileName).split(path.sep).join('/'):null;
  if(target&&known.has(target))edges.push({from:file,to:target});
  else {
   const literal=path.posix.normalize(path.posix.join(path.posix.dirname(file),spec));
   if (spec.startsWith('.') && tracked.has(literal) && /\.(css|scss|svg|png|jpe?g|webp|woff2?|json)$/.test(literal)) assets.push({from:file,to:literal});
   else unresolved.push({from:file,import:spec});
  }
 }
}
mkdirSync('.ua',{recursive:true,mode:0o700});
writeFileSync('.ua/local-import-map.json',JSON.stringify({generator:'dialpulse-typescript-import-index',files,edges,assets,unresolved},null,2),{mode:0o600});
console.log('Architecture index:',files.length,'files;',edges.length,'relative import edges;',unresolved.length,'unresolved imports for review.');
for(const item of unresolved)console.log('Unresolved local import:',item.from,'=>',item.import);

if(unresolved.length)process.exitCode=1;
