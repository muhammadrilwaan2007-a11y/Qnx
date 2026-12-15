import crypto from 'node:crypto';

let incidentSeq = 1;
let eventSeq = 1;
let intervalSeq = 1;
let traceSeq = 1;

export function resetCounters(seed = 1) {
  incidentSeq = seed;
  eventSeq = seed;
  intervalSeq = seed;
  traceSeq = seed;
}

export function syncIncidentCounterFromExisting(existingIds = []) {
  let maxNum = 0;
  for (const id of existingIds) {
    const match = /^TV-(\d+)$/.exec(String(id));
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  incidentSeq = Math.max(incidentSeq, maxNum + 1);
}

export function nextIncidentId() {
  const id = `TV-${String(incidentSeq).padStart(4, '0')}`;
  incidentSeq += 1;
  return id;
}

export function nextEventId(prefix = 'EVT') {
  const id = `${prefix}-${String(eventSeq).padStart(5, '0')}`;
  eventSeq += 1;
  return id;
}

export function nextIntervalId() {
  const id = `IV-${String(intervalSeq).padStart(5, '0')}`;
  intervalSeq += 1;
  return id;
}

export function nextTraceId() {
  const id = `TRC-${String(traceSeq).padStart(4, '0')}`;
  traceSeq += 1;
  return id;
}

export function createSessionId(prefix = 'SES') {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export function createCommandId() {
  return `CMD-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
}
