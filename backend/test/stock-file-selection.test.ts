import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sorianaStockFilesForToday } from '../src/file-integrations/file-integration.util';

const mx = 'America/Mexico_City';

test('Soriana stock reads only today-dated files for targeted stores', () => {
  const now = new Date('2026-12-10T01:00:00.000Z'); // December 9 in Mexico City
  const today = new Date('2026-12-09T18:00:00.000Z').getTime();
  const yesterday = new Date('2026-12-08T18:00:00.000Z').getTime();
  const files = [
    { name: 'preciosdidi_suc_10_20261209_1.csv', modifyTime: today },
    { name: 'preciosdidi_suc_0010_20261209_2.csv', modifyTime: today },
    { name: 'preciosdidi_suc_11_20261209_1.csv', modifyTime: today },
    { name: 'preciosdidi_suc_10_20261208_1.csv', modifyTime: today },
    { name: 'preciosdidi_suc_10_20261210_1.csv', modifyTime: today },
    { name: 'preciosdidi_suc_10_20261209_3.csv', modifyTime: yesterday },
    { name: 'catalogo_suc_10_20261209_1.csv', modifyTime: today },
  ];
  assert.deepEqual(
    sorianaStockFilesForToday(files, now, mx, new Set(['10'])).map(file => file.name),
    ['preciosdidi_suc_10_20261209_1.csv', 'preciosdidi_suc_0010_20261209_2.csv'],
  );
});

test('Soriana date selection rolls over at Mexico City midnight', () => {
  const now = new Date('2026-12-10T06:01:00.000Z');
  const files = [
    { name: 'preciosdidi_suc_10_20261209_3.csv', modifyTime: Date.parse('2026-12-10T00:00:00Z') },
    { name: 'preciosdidi_suc_10_20261210_1.csv', modifyTime: Date.parse('2026-12-10T06:00:00Z') },
  ];
  assert.deepEqual(
    sorianaStockFilesForToday(files, now, mx, new Set(['10'])).map(file => file.name),
    ['preciosdidi_suc_10_20261210_1.csv'],
  );
});
