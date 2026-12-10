// Temporary reviewer-only location handoff. No raw report, messages, source or secrets.
// Recipient private key is generated outside CI and never stored in this repository.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createCipheriv, publicEncrypt, randomBytes, constants } from 'node:crypto';
import { gzipSync } from 'node:zlib';
const dir = process.env.SARIF_DIR;
if (process.env.CI !== 'true' || !dir) throw new Error('CI analysis output required');
const files = readdirSync(dir).filter(name => name.endsWith('.sarif'));
if (!files.length) throw new Error('Missing SARIF for reviewer evidence');
const entries = [];
function location(loc) {
  const physical = loc?.physicalLocation;
  const uri = physical?.artifactLocation?.uri;
  const line = physical?.region?.startLine;
  if (typeof uri !== 'string' || !Number.isInteger(line)) return null;
  return { uri: uri.slice(0, 500), line, endLine: physical.region.endLine ?? line };
}
for (const name of files) {
  const report = JSON.parse(readFileSync(path.join(dir,name),'utf8'));
  for (const run of report.runs ?? []) for (const result of run.results ?? []) {
    const rule = result.ruleId ?? result.rule?.id;
    if (typeof rule !== 'string' || !/^js\/[a-z0-9/-]{1,120}$/.test(rule)) continue;
    const locations = (result.locations ?? []).map(location).filter(Boolean);
    const related = (result.relatedLocations ?? []).map(location).filter(Boolean).slice(0,8);
    const flows = (result.codeFlows ?? []).flatMap(f => (f.threadFlows ?? []).flatMap(t => {
      const steps = t.locations ?? []; return [steps[0], steps[steps.length - 1]].map(s => location(s?.location)).filter(Boolean);
    })).slice(0,8);
    entries.push({ rule, locations, related, flows });
  }
}
const key = randomBytes(32), iv = randomBytes(12);
const cipher = createCipheriv('aes-256-gcm', key, iv);
const encrypted = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(entries)))), cipher.final()]);
const wrapped = publicEncrypt({key:`-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAj95og8k73ZcupcaFLd4u
WHC2g2Gjb8HuwNCo6vT2qqfCnfZkuoVJpLt1xNEmlsU5jUU5EUHieYY6kwhhzXqo
jsOuApoyp1ZGFyYwnrFGWjzdIFjZAgqZNuwaeYKLlY5O1EV+lR7LjV3vUvb4fJKH
HiNoRLk+gx2k2Sh2swcHLymLP7TC76ynQjbd+k0l8hVr5QYWVcl08JwWVcfxVWG9
LvwgQZIz6n5MTzoKmSiXdtN6v0Wu95FQjqJxPMnYchPBm5pIJakEI85Ap6EIgih0
p9ZEEUJCVjg1lw5j4DYS6oIMQCNI84igLwG0YbhKvmCZz/5qszEF+QxX03jM+uDe
MrcWrA6bZTXSi0/CvxSyEQsprbL2jGHhkLHftuj6GLEjlfthsEvhPHfiNmacmleL
SdrHXOkqUbVEzpfutkQnHgD2lxr81i8PZt5AAxO0dv3s1TphjgUnHwhCMg5nhwGp
oyJ88Q5OnLQMJjIwczEk3vW7uItFopYzK688b1fNgn9HAgMBAAE=
-----END PUBLIC KEY-----`,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
const envelope = {v:1,key:wrapped.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')};
console.log('SEALED_SAST_V1:' + Buffer.from(JSON.stringify(envelope)).toString('base64'));
key.fill(0);
