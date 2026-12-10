import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeSarif } from './sast-summary.mjs';

const rule = (id, score) => ({id, properties:{'security-severity':score}});
const report = (run) => ({version:'2.1.0',runs:[run]});
const driver = {name:'CodeQL',rules:[rule('js/example','7.5')]};
test('SARIF extension rules and empty driver array are valid; severities use scanner metadata', () => {
  const r = summarizeSarif([report({tool:{driver:{name:'CodeQL'},extensions:[{rules:[rule('js/medium','5.0'),rule('js/high','8.0')]}]},results:[{ruleId:'js/medium',level:'error'},{ruleId:'js/high',level:'warning'}]})]);
  assert.equal(r.ruleDescriptors,2); assert.equal(r.highOrCritical,1); assert.equal(r.medium,1);
});
test('verified empty results differ from missing or incomplete analysis', () => {
  assert.equal(summarizeSarif([report({tool:{driver},results:[]})]).highOrCritical,0);
  assert.throws(()=>summarizeSarif([report({tool:{driver}})]));
  assert.throws(()=>summarizeSarif([report({tool:{driver:{name:'CodeQL'}},results:[]})]));
  assert.throws(()=>summarizeSarif([report({tool:{driver},results:[],invocations:[{executionSuccessful:false}]})]));
});
test('unknown metadata fails closed and extension index resolves accurately', () => {
  const r=summarizeSarif([report({tool:{driver,extensions:[{rules:[rule('js/low','2.0')]}]},results:[{ruleId:'js/unknown'},{rule:{index:0,toolComponent:{index:0}}}]})]);
  assert.equal(r.unclassified,1); assert.equal(r.low,1); assert.equal(r.highOrCritical,0);
});
