// Fail-closed, read-only Drizzle metadata drift verification in a disposable workspace.
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = process.cwd();
const scratch = mkdtempSync(path.join(root, '.migration-drift-'));
const out = path.join(scratch, 'migrations');
const schemaPath = path.join(scratch, 'schema.ts');
try {
  cpSync(path.join(root, 'server/db/migrations'), out, { recursive: true });
  const journalPath = path.join(out, 'meta/_journal.json');
  const before = JSON.parse(readFileSync(journalPath, 'utf8'));
  const last = before.entries.at(-1);
  assert.ok(last && Number.isInteger(last.idx));
  assert.ok(existsSync(path.join(out, 'meta', String(last.idx).padStart(4,'0')+'_snapshot.json')), 'Latest snapshot missing');
  assert.ok(existsSync(path.join(out, 'meta/0009_snapshot.json')), 'B01 snapshot missing');
  writeFileSync(schemaPath, readFileSync(path.join(root, 'server/db/schema.ts'), 'utf8'));
  const toPosixRelative = (targetPath) => path.relative(root, targetPath).split(path.sep).join('/');
  const r = spawnSync(process.execPath, [path.join(root,'node_modules/drizzle-kit/bin.cjs'), 'generate', '--dialect=postgresql', '--schema='+toPosixRelative(schemaPath), '--out='+toPosixRelative(out), '--name=schema_drift_check'], {cwd:root,encoding:'utf8',input:'',timeout:90000,env:{PATH:process.env.PATH,CI:'true',NODE_ENV:'test'}});
  if (r.status !== 0) throw new Error('Drizzle generation failed: '+(r.stdout||'')+' '+(r.stderr||''));
  console.log(r.stdout);
  assert.deepEqual(JSON.parse(readFileSync(journalPath,'utf8')),before,'Schema drift: unexpected migration generated');
  console.log('Verified committed Drizzle metadata: no pending schema changes.');
} finally {
  rmSync(scratch,{recursive:true,force:true});
}
