import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLeadCsv, csvContactRestrictions, importContactRestrictions, normalizeImportedLead } from '../src/utils/leadImport.ts';

test('quoted CSV preserves columns, escaped quotes and embedded line breaks', () => {
  const [headers, first, second] = parseLeadCsv('\uFEFFname,notes,optedOut,paused\r\n"A, B","One ""quote""\nand line",yes,no\r\nC,,false,TRUE\r\n');
  assert.deepEqual(first, ['A, B', 'One "quote"\nand line', 'yes', 'no']);
  assert.deepEqual(csvContactRestrictions(headers, first), { isOptedOut: true, isPaused30Days: false, blockedReason: null });
  assert.equal(csvContactRestrictions(headers, second).isPaused30Days, true);
});

test('malformed CSV and ambiguous restriction columns cannot shift or discard a flag', () => {
  for (const input of ['name,phone\nA', 'name,phone\nA,B,C', 'name,phone\n"A,B', 'name,phone\n"A"x,B', 'name,name\nA,B']) {
    assert.throws(() => parseLeadCsv(input));
  }
  assert.throws(() => csvContactRestrictions(['optedOut', 'opted_out'], ['true', 'false']));
  assert.throws(() => csvContactRestrictions(['optedOut'], ['unknown']));
});

test('imports preserve restrictions across aliases and reject unreadable instructions', () => {
  assert.deepEqual(importContactRestrictions({ optedOut: true, preferences: { isOptedOut: false }, paused: '1', blockedReason: '  Requested  ' }),
    { isOptedOut: true, isPaused30Days: true, blockedReason: 'Requested' });
  assert.equal(importContactRestrictions({ preferences: { isOptedOut: true } }).isOptedOut, true);
  for (const row of [{ preferences: [] }, { optedOut: {} }, { isOptedOut: true, optedOut: 'unknown' }, { blockedReason: 7 }]) {
    assert.throws(() => importContactRestrictions(row));
  }
});

test('legacy records expose canonical preference fields while retaining reasons and expiry', () => {
  const legacy = { preferences: { optedOut: true, paused30Days: true, pausedUntil: '2030-01-01', optOutReason: 'Requested' } };
  assert.deepEqual(normalizeImportedLead(legacy).preferences, { isOptedOut: true, isPaused30Days: true, pausedUntil: '2030-01-01', optOutReason: 'Requested' });
  assert.equal(legacy.preferences.optedOut, true);
  const historical = { createdDate: '2026-01-19T12:00:00Z', preferences: { paused30Days: true } };
  assert.deepEqual(normalizeImportedLead(historical).preferences, { isPaused30Days: true, pausedUntil: '2026-02-18T12:00:00.000Z' });
  const current = { preferences: { isOptedOut: false } };
  assert.equal(normalizeImportedLead(current), current);
});
