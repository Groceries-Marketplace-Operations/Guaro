import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { nextStockControlRun, normalizeStockRunTimes, STOCK_CONTROL_INTERVAL_MINUTES, STOCK_CONTROL_TIMEZONE } from '../src/file-integrations/stock-schedule.util';

test('stock execution times are validated and sorted', () => {
  assert.deepEqual(normalizeStockRunTimes(['18:00', '09:00', '13:30']), ['09:00', '13:30', '18:00']);
  assert.throws(() => normalizeStockRunTimes(['09:00', '09:00']), /No repitas/);
  assert.throws(() => normalizeStockRunTimes(['25:00']), /Horario inválido/);
  assert.throws(() => normalizeStockRunTimes('09:00'), /Elige hasta/);
});

test('stock execution chooses the next selected Mexico City time', () => {
  const times = ['18:00', '09:00', '12:30'];
  assert.equal(nextStockControlRun(times, STOCK_CONTROL_TIMEZONE, 60,
    new Date('2026-12-09T15:10:00.000Z')).toISOString(), '2026-12-09T18:30:00.000Z');
  assert.equal(nextStockControlRun(times, STOCK_CONTROL_TIMEZONE, 60,
    new Date('2026-12-10T00:01:00.000Z')).toISOString(), '2026-12-10T15:00:00.000Z');
});

test('stock interval runs every 45 minutes when no specific times are selected', () => {
  const now = new Date('2026-12-09T15:10:00.000Z');
  assert.equal(STOCK_CONTROL_INTERVAL_MINUTES, 45);
  assert.equal(nextStockControlRun([], STOCK_CONTROL_TIMEZONE, STOCK_CONTROL_INTERVAL_MINUTES, now)
    .toISOString(), '2026-12-09T15:55:00.000Z');
  assert.equal(nextStockControlRun([], STOCK_CONTROL_TIMEZONE, null, now)
    .toISOString(), '2026-12-09T15:55:00.000Z');
});
