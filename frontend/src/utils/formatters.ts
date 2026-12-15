export type TimeUnit = 'us' | 'ms' | 's';

export function formatMicros(us: number, unit: TimeUnit = 'us'): string {
  if (!Number.isFinite(us)) return '0 µs';
  if (unit === 's') {
    return `${(us / 1_000_000).toFixed(4)} s`;
  }
  if (unit === 'ms') {
    return `${(us / 1_000).toFixed(2)} ms`;
  }
  return `${Math.round(us).toLocaleString()} µs`;
}

export function formatDurationUs(us: number): string {
  if (!Number.isFinite(us)) return '0 µs';
  if (Math.abs(us) >= 10_000) {
    return `${(us / 1000).toFixed(2)} ms`;
  }
  return `${Math.round(us)} µs`;
}

export function formatIsoTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}
