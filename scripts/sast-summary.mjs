// Parse CodeQL SARIF 2.1.0; no messages, paths, source snippets or payloads in public CI.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function summarizeSarif(reports) {
  const totals = { runs: 0, ruleDescriptors: 0, highOrCritical: 0, medium: 0, low: 0, unclassified: 0 };
  const counts = new Map();
  for (const report of reports) {
    if (report.version !== '2.1.0' || !Array.isArray(report.runs) || !report.runs.length) throw new Error('Invalid SARIF report');
    for (const run of report.runs) {
      totals.runs++;
      const driver = run.tool?.driver;
      if (typeof driver?.name !== 'string' || !/codeql/i.test(driver.name) || !Array.isArray(run.results)) throw new Error('Missing CodeQL tool or results array');
      if (run.invocations?.some(i => i.executionSuccessful === false || i.toolExecutionNotifications?.some(n => n.level === 'error'))) throw new Error('CodeQL execution incomplete');
      const components = [driver, ...(run.tool.extensions ?? [])];
      const rules = components.flatMap(component => component.rules ?? []);
      if (!rules.length) throw new Error('Missing CodeQL rule descriptors');
      totals.ruleDescriptors += rules.length;
      const byId = new Map(rules.filter(rule => typeof rule.id === 'string').map(rule => [rule.id, rule]));
      for (const result of run.results) {
        const id = result.ruleId ?? result.rule?.id;
        const extensionIndex = result.rule?.toolComponent?.index;
        const component = Number.isInteger(extensionIndex) && extensionIndex >= 0 ? run.tool.extensions?.[extensionIndex] : driver;
        const indexedRule = component?.rules?.[result.rule?.index ?? result.ruleIndex];
        const rule = typeof id === 'string' ? byId.get(id) ?? (indexedRule?.id === id ? indexedRule : undefined) : indexedRule;
        const value = rule?.properties?.['security-severity'];
        const score = typeof value === 'string' && value.trim() !== '' || typeof value === 'number' ? Number(value) : NaN;
        const severity = Number.isFinite(score) && score >= 0 && score <= 10
          ? (score >= 7 ? 'highOrCritical' : score >= 4 ? 'medium' : 'low')
          : (result.level === 'error' ? 'highOrCritical' : 'unclassified');
        totals[severity]++;
        // Only scanner rule identifiers and counts. Never report raw vulnerability details.
        const label = typeof rule?.id === 'string' && /^js\/[a-z0-9/-]{1,120}$/.test(rule.id) ? rule.id : 'unclassified-rule';
        const key = severity + ':' + label;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  if (!totals.runs || !totals.ruleDescriptors) throw new Error('No CodeQL analysis evidence');
  return { scanner: 'CodeQL security-extended', ...totals, rulesWithFindings: Object.fromEntries([...counts].sort()) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const dir = process.env.SARIF_DIR;
  if (process.env.CI !== 'true' || !dir) throw new Error('CI SARIF output required');
  const files = readdirSync(dir).filter(name => name.endsWith('.sarif'));
  if (!files.length) throw new Error('Missing CodeQL SARIF');
  const summary = summarizeSarif(files.map(name => JSON.parse(readFileSync(path.join(dir,name),'utf8'))));
  console.log(JSON.stringify(summary));
  if (summary.highOrCritical || summary.unclassified) process.exitCode = 1;
}
