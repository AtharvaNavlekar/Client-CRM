// Local static import index; no network, LLM or runtime dependencies.
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(f=>/\.(ts|tsx|js|cjs|mjs)$/.test(f));
const known=new Set(files),edges=[],unresolved=[];
for(const file of files){
 const source=readFileSync(file,'utf8');
 for(const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"](\.[^'"]+)['"]/g)){
  const target=path.posix.normalize(path.posix.join(path.posix.dirname(file),match[1]));
  const resolved=[target,...['.ts','.tsx','.js','.cjs','.mjs','/index.ts','/index.tsx'].map(x=>target+x)].find(x=>known.has(x));
  if(resolved)edges.push({from:file,to:resolved});else unresolved.push({from:file,import:match[1]});
 }
}
mkdirSync('.ua',{recursive:true,mode:0o700});
writeFileSync('.ua/local-import-map.json',JSON.stringify({generator:'dialpulse-static-import-index',files,edges,unresolved},null,2),{mode:0o600});
console.log('Architecture index:',files.length,'files;',edges.length,'relative import edges;',unresolved.length,'unresolved imports for review.');
