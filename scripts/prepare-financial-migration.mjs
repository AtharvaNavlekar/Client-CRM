// Read-only preparation of Drizzle-generated migration metadata in a temporary workspace.
// Does not connect to a database, mutate tracked migrations, or deploy.
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = process.cwd();
const scratch = mkdtempSync(path.join(root, '.b02-migration-'));
const original = path.join(root, 'server/db/migrations');
const out = path.join(scratch, 'migrations');
const schemaPath = path.join(scratch, 'schema.ts');
const generated = path.join(root, 'financial-migration-candidate');
const { mkdirSync } = await import('node:fs');
function generate(name) {
  const r = spawnSync(process.execPath, [path.join(root,'node_modules/drizzle-kit/bin.cjs'), 'generate', '--dialect=postgresql', '--schema='+path.relative(root,schemaPath), '--out='+path.relative(root,out), '--name='+name], {cwd:root,encoding:'utf8',input:'',timeout:90000,env:{PATH:process.env.PATH,CI:'true',NODE_ENV:'test'}});
  if (r.status !== 0) throw new Error('Drizzle generation failed: '+(r.stdout||'')+' '+(r.stderr||''));
  console.log(r.stdout);
}
function statements(sql) {
  return sql.split('--> statement-breakpoint').map(s=>s.trim().replace(/\s+/g,' ')).filter(s=>s && !/^(?:GRANT|REVOKE|CREATE POLICY)\b/i.test(s) && !/^ALTER TABLE .* ENABLE ROW LEVEL SECURITY;$/i.test(s)).sort();
}
try {
  cpSync(original,out,{recursive:true});
  const journalPath=path.join(out,'meta/_journal.json');
  const existingJournal=JSON.parse(readFileSync(journalPath,'utf8'));
  if (existsSync(path.join(out,'meta/0010_snapshot.json'))) {
    assert.ok(existsSync(path.join(out,'meta/0009_snapshot.json')));
    assert.ok(existingJournal.entries.some(e=>e.tag==='0010_financial_profile_provenance'));
    writeFileSync(schemaPath,readFileSync(path.join(root,'server/db/schema.ts'),'utf8'));
    generate('schema_drift_check');
    const after=JSON.parse(readFileSync(journalPath,'utf8'));
    assert.deepEqual(after,existingJournal,'Schema drift: unexpected migration generated');
    console.log('Verified committed Drizzle metadata: no pending schema changes.');
  } else {
  const b01=existingJournal.entries.find(e=>e.idx===9);
  assert.equal(b01.tag,'0009_customer_financial_profiling');
  const originalSql=readFileSync(path.join(out,b01.tag+'.sql'),'utf8');
  rmSync(path.join(out,b01.tag+'.sql'));
  writeFileSync(journalPath,JSON.stringify({...existingJournal,entries:existingJournal.entries.filter(e=>e.idx<9)},null,2));
  const schema=readFileSync(path.join(root,'server/db/schema.ts'),'utf8');
  writeFileSync(schemaPath,schema);
  generate('customer_financial_profiling');
  const generatedB01=readFileSync(path.join(out,b01.tag+'.sql'),'utf8');
  mkdirSync(generated,{recursive:true});
  writeFileSync(path.join(generated,'0009_regenerated.sql'),generatedB01);
  // Do not stamp a generated snapshot if the historical structural migration differs.
  const expected=statements(originalSql), actual=statements(generatedB01);
  if (JSON.stringify(expected)!==JSON.stringify(actual)) {
    const report={missing:expected.filter(x=>!actual.includes(x)),extra:actual.filter(x=>!expected.includes(x))};
    writeFileSync(path.join(generated,'drift.json'),JSON.stringify(report,null,2));
    console.log('B01 structural SQL differs; review generated drift report before adopting snapshot.');
    process.exitCode=1;
  } else {
    console.log('B01 structural statements match; security DDL remains in original migration.');
    cpSync(path.join(out,'meta/0009_snapshot.json'),path.join(generated,'0009_snapshot.json'));
    // Preserve the already-applied migration's journal identity/timestamp.
    writeFileSync(journalPath,JSON.stringify(existingJournal,null,2));
    const anchor="  creditScoreBand: text('credit_score_band').notNull().default('unknown'),";
    assert.equal(schema.split(anchor).length,2);
    const fieldSource="  informationSource: text('information_source').notNull().default('not_recorded'),\n  verificationStatus: text('verification_status').notNull().default('unverified'),";
    const anchor2="  creditScoreBandCheck: check('cfp_credit_score_band_check',";
    assert.equal(schema.split(anchor2).length,2);
    const addedChecks="  informationSourceCheck: check('cfp_information_source_check', sql"+String.fromCharCode(96)+"${table.informationSource} IN ('not_recorded','customer_reported','staff_entered')"+String.fromCharCode(96)+"),\n  verificationStatusCheck: check('cfp_verification_status_check', sql"+String.fromCharCode(96)+"${table.verificationStatus} IN ('unverified','customer_confirmed')"+String.fromCharCode(96)+"),\n";
    const nextSchema=schema.replace(anchor,anchor+'\n'+fieldSource).replace(anchor2,addedChecks+anchor2);
    writeFileSync(schemaPath,nextSchema);
    generate('financial_profile_provenance');
    const latest=JSON.parse(readFileSync(journalPath,'utf8'));
    const b02=latest.entries.find(e=>e.idx===10);
    assert.equal(b02.tag,'0010_financial_profile_provenance');
    const migration=readFileSync(path.join(out,b02.tag+'.sql'),'utf8');
    assert.ok(migration.includes('information_source')&&migration.includes('verification_status'));
    writeFileSync(path.join(generated,b02.tag+'.sql'),migration);
    cpSync(path.join(out,'meta/0010_snapshot.json'),path.join(generated,'0010_snapshot.json'));
    writeFileSync(path.join(generated,'_journal.json'),JSON.stringify(latest,null,2));
    writeFileSync(path.join(generated,'schema.ts'),nextSchema);
    console.log('Generated candidate: '+readdirSync(generated).join(', '));
  }
  }
} finally {
  rmSync(scratch,{recursive:true,force:true});
}
