import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { dictionaryReport } from '../src/file-integrations/sftp-dictionary-report';

test('exposes the promotions format in older snapshots and preserves other layouts and frequencies', () => {
  const old = { format: 'didi_standard', delimiter: '|', columns: Array.from({ length: 14 }, () => ({name: 'column'})) };
  const other = [{...old, columns: old.columns.slice(0, 6)}, {...old, format: 'custom'}, {...old, format: 'unverified'}];
  const frequency = { medianMinutes: 1440 };
  const report = { families: [{variants: [old, ...other], frequency}] };
  const updated = { families: [{variants: [{...old, format: 'didi_promotions'}, ...other], frequency}] };
  assert.deepEqual(dictionaryReport(report), updated);
  assert.deepEqual(dictionaryReport(updated), updated);
  assert.equal(old.format, 'didi_standard');
  assert.equal(dictionaryReport(null), null);
});
