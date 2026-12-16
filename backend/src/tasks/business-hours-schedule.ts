import type { Issue } from './special-hours';

export type HoursSchedule = { scheduleAt?: string; timeZone?: string };
export const SIMULATED_HOURS_PREFIX = 'horarios-sim-';

// The mirror runs only this pilot's simulations. Never enable it on a live worker
// or when the application's regular scheduler is running.
export function localHoursSimulation(get: (key: string) => string | undefined = key => process.env[key]) {
  return get('NODE_ENV') === 'development'
    && get('SCHEDULED_JOBS_ENABLED') === 'false'
    && get('BULK_HOURS_SIMULATION') === 'true'
    && get('BULK_SPECIAL_HOURS_LIVE') !== 'true'
    && get('BULK_PERMANENT_HOURS_LIVE') !== 'true';
}

export function readHoursSchedule({ scheduleAt, timeZone }: HoursSchedule, now = Date.now(), simulation = false) {
  const issues: Issue[] = [];
  const empty = { scheduleAt: null, timeZone: null, firstDate: null, issues };
  if (scheduleAt === undefined && timeZone === undefined) return empty;
  const invalid = () => {
    issues.push({ cell: 'Schedule', message: 'Use a valid time zone and a UTC execution time.' });
    return empty;
  };
  if (typeof scheduleAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(scheduleAt)
      || typeof timeZone !== 'string' || timeZone.length > 100 || !/^[A-Za-z][A-Za-z_0-9+\-/]*$/.test(timeZone)) {
    return invalid();
  }
  const date = new Date(scheduleAt);
  // Date normalizes February 30 and 24:00. Reject those instead of scheduling another day.
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== scheduleAt.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z')) {
    return invalid();
  }
  // The standard scheduler wakes on five-minute boundaries. Validate special
  // dates against that first possible run, including a rollover at midnight.
  const cadence = 5 * 60_000;
  const firstRun = simulation ? date.getTime() : Math.ceil(date.getTime()/cadence)*cadence;
  if (firstRun >= now + 365 * 86_400_000) {
    issues.push({cell:'Schedule',message:'Choose a time less than 365 days away. Older tasks are archived.'});
    return empty;
  }
  const dayIn = (zone: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(firstRun);
  let localDay: string;
  try { localDay = dayIn(timeZone); }
  catch { return invalid(); }
  if (date.getTime() <= now) {
    issues.push({ cell: 'Schedule', message: 'Choose a future date and time.' });
    return empty;
  }
  // The handler rejects elapsed dates on the Mexico City calendar as well.
  const mexicoDay = dayIn('America/Mexico_City');
  const firstDate = localDay > mexicoDay ? localDay : mexicoDay;
  return { scheduleAt: date.toISOString(), timeZone, firstDate, issues };
}
