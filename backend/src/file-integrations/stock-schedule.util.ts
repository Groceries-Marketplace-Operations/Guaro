import { nextDailyFileIntegrationRun, validateDailyTime } from './daily-status-activation.util';

export const STOCK_CONTROL_TIMEZONE = 'America/Mexico_City';
export const STOCK_CONTROL_INTERVAL_MINUTES = 45;
export const MAX_STOCK_RUN_TIMES = 24;

export function normalizeStockRunTimes(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_STOCK_RUN_TIMES) {
    throw new Error(`Elige hasta ${MAX_STOCK_RUN_TIMES} horarios de ejecución`);
  }
  const times = value.map(time => {
    if (typeof time !== 'string') throw new Error('Cada horario debe tener el formato HH:MM');
    try { validateDailyTime(time); }
    catch { throw new Error(`Horario inválido: ${time}. Usa HH:MM en formato de 24 horas`); }
    return time;
  });
  if (new Set(times).size !== times.length) throw new Error('No repitas un horario de ejecución');
  return times.sort();
}

export function nextStockControlRun(
  runTimes: readonly string[],
  timezone: string,
  intervalMinutes: number | null,
  now = new Date(),
): Date {
  const times = normalizeStockRunTimes(runTimes);
  if (times.length === 0) {
    return new Date(now.getTime() + Math.max(intervalMinutes ?? STOCK_CONTROL_INTERVAL_MINUTES, 5) * 60_000);
  }
  return times.map(time => nextDailyFileIntegrationRun(time, timezone, now))
    .reduce((earliest, candidate) => candidate < earliest ? candidate : earliest);
}
