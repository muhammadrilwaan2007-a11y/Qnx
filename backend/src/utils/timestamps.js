/**
 * Timing and timestamp helpers.
 * Strictly distinguishes wall-clock capture time (ISO UTC) from monotonic target execution time (µs).
 */

export function nowIso() {
  return new Date().toISOString();
}

export function normalizeTimestampUs(event) {
  if (typeof event.timestampUs === 'number' && Number.isFinite(event.timestampUs)) {
    return Math.max(0, Math.round(event.timestampUs));
  }
  if (typeof event.monotonicNs === 'number' && Number.isFinite(event.monotonicNs)) {
    return Math.max(0, Math.round(event.monotonicNs / 1000));
  }
  if (typeof event.timestampNs === 'number' && Number.isFinite(event.timestampNs)) {
    return Math.max(0, Math.round(event.timestampNs / 1000));
  }
  return 0;
}

export function cyclesToMicroseconds(cycles, cyclesPerSec) {
  if (!cyclesPerSec || cyclesPerSec <= 0) return 0;
  return Math.round((cycles * 1_000_000) / cyclesPerSec);
}

export function formatDurationUs(us) {
  if (!Number.isFinite(us)) return 'unknown';
  if (Math.abs(us) >= 10_000) {
    return `${(us / 1000).toFixed(2)} ms`;
  }
  return `${Math.round(us)} µs`;
}
