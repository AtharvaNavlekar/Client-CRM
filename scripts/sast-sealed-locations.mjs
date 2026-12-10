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
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAl2wNY6idTZbuDjLAvSOL
UXPs33Y9GO6rpLWdFeXoz7iUfH8Cr8R8WCdKDv+Fv2LLJmJTA3ysh7qZf65WQRV4
7pNav1Pf4UvGoITG4711kOUCHqAk6UOkSGyWP59acXNLuijWAlVabtUG+C/4h+4U
2kIo5gAL/q0Y9ZAEEZZnhqH/ipJGW6esX8eGE3nMLSFt+Qm9ATSHH91CktP/Cwg7
Pu8NJ6esqpML8ZxhuZHG0S0csGd+MaVfsC2h2T0bRXn5niAvSRgJ6TzxluDc6bUj
u0jrexd8z4tiPFbBzoOhygfcI2muNS/z309TtcY2A24NFxRN9fKB7CsVHtHPqsiV
hNcitSgvTPm6oahZgcCw9/ogl7qKuZFlcbkKqM7p7/OzFNmxKMQ5RRzRdnuhLjgV
HGX3GwyS6wRCuiGDFklEZ0jQUP9Z+94/wVh4K/Dfss8Nh/CH5DyE9IkhQ2xF/ab3
bxhUgJamO4BdvIswMfYbxo2eYfADlQEe7tmAPVf9XWJRAgMBAAE=
-----END PUBLIC KEY-----`,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
const envelope = {v:1,key:wrapped.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')};
console.log('SEALED_SAST_V1:' + Buffer.from(JSON.stringify(envelope)).toString('base64'));
key.fill(0);
