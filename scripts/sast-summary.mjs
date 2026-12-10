// CI-only CodeQL SARIF summarizer. Never print source locations, alert text or data.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
const dir = process.env.SARIF_DIR;
if (process.env.CI !== 'true' || !dir) throw new Error('CI SARIF output required');
const files = readdirSync(dir).filter(name => name.endsWith('.sarif'));
if (!files.length) throw new Error('Missing CodeQL SARIF');
let runs = 0, rulesExamined = 0, high = 0, medium = 0, low = 0, unclassified = 0;
for (const name of files) {
  const report = JSON.parse(readFileSync(path.join(dir,name),'utf8'));
  if (report.version !== '2.1.0' || !Array.isArray(report.runs) || !report.runs.length) throw new Error('Invalid SARIF report');
  for (const run of report.runs) {
    runs++;
    const rules = run.tool?.driver?.rules;
    if (!Array.isArray(rules) || !rules.length || !Array.isArray(run.results)) throw new Error('Missing rules/results');
    rulesExamined += rules.length;
    if (run.invocations?.some(i => i.executionSuccessful === false)) throw new Error('CodeQL execution incomplete');
    const byId = new Map(rules.map(rule => [rule.id,rule]));
    for (const result of run.results) {
      const rule = byId.get(result.ruleId) || rules[result.ruleIndex];
      const value = rule?.properties?.['security-severity'];
      const score = value === undefined ? NaN : Number(value);
      if (result.level === 'error' || (Number.isFinite(score) && score >= 7)) high++;
      else if (Number.isFinite(score) && score >= 4) medium++;
      else if (Number.isFinite(score) && score >= 0) low++;
      else unclassified++;
    }
  }
}
console.log(JSON.stringify({scanner:'CodeQL security-extended',runs,rulesExamined,highOrCritical:high,medium,low,unclassified}));
if (!runs || !rulesExamined || high || unclassified) process.exitCode = 1;
