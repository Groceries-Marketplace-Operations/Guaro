export type Format = 'didi_standard' | 'didi_promotions' | 'custom' | 'unverified';
export const formatName: Record<Format, string> = {
  didi_standard: 'Precios y stock · estándar DiDi',
  didi_promotions: 'Promociones · referencia YZAPromoProd',
  custom: 'Custom',
  unverified: 'Por verificar',
};
export type Variant = {
  sheet?: string;
  format: Format;
  reason: string;
  encoding: string | null;
  delimiter: string | null;
  hasHeader: boolean | null;
  columns: { name: string | null; types: string[] }[];
  rows: number;
  examples: { file: string; sheet?: string; size: number; mtime: string | null }[];
};
export type Family = {
  pattern: string;
  count: number;
  variants: Variant[];
  frequency: {
    timezone: string;
    days: number;
    from: string | null;
    to: string | null;
    hours: string[];
    medianMinutes: number | null;
    intervals: number;
    byStore: boolean;
    namedDaily?: { median: number; days: number; groups: number } | null;
  };
};
export type Snapshot = {
  checkedAt: string;
  status: 'empty' | 'unavailable' | 'partial' | 'disabled' | 'observed';
  directories?: string[];
  skipped?: number;
  limits?: string[];
  families?: Family[];
  lastAttempt?: { checkedAt: string; status: 'unavailable' | 'disabled' };
  schedules?: { name: string; pattern: string; active: boolean; timezone: string; when: string }[];
};
export type Entry = {
  id: string;
  name: string;
  active: boolean;
  brand: { brandName: string } | null;
  snapshot: Snapshot | null;
  fileIntegrationRules: {
    id: string;
    name: string;
    active: boolean;
    filePattern: string;
    dailyTime: string | null;
    intervalMinutes: number | null;
    stockRunTimes: string[];
    timezone: string;
  }[];
  offerMenuUploadRules: {
    id: string;
    name: string;
    active: boolean;
    filePattern: string;
    scheduleHours: number[];
    timezone: string;
  }[];
  sftpApiRules: {
    timeZone: string;
    id: string;
    active: boolean;
    fileRegex: string;
    delimiter: string;
    hasHeader: boolean;
    mapping: Record<string, unknown>;
    schedules: { mode: string; time: string }[];
    brand: { brandName: string };
  }[];
};
export const formatsOf = (families: Family[]) => [
  ...new Set(families.flatMap((f) => f.variants.map((v) => v.format))),
];
export const dateTime = (stamp: string | null, zone = 'America/Mexico_City') =>
  stamp
    ? new Intl.DateTimeFormat('es-MX', {
        timeZone: zone,
        dateStyle: 'short',
        timeStyle: 'short',
        hourCycle: 'h23',
      }).format(new Date(stamp))
    : '—';
