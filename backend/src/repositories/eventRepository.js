import { CircularBuffer } from '../engine/circularBuffer.js';
import env from '../config/env.js';

/**
 * Bounded in-memory event & interval repository.
 * High-frequency telemetry events remain in bounded memory instead of flooding SQLite.
 */
export class EventRepository {
  constructor(capacity = env.MAX_EVENT_BUFFER) {
    this.eventBuffer = new CircularBuffer(capacity);
    this.intervalBuffer = new CircularBuffer(Math.max(256, Math.floor(capacity / 2)));
    this.eventsById = new Map();
    this.seenSeqBySession = new Map();
  }

  reset(capacity = this.eventBuffer.capacity) {
    this.eventBuffer = new CircularBuffer(capacity);
    this.intervalBuffer = new CircularBuffer(Math.max(256, Math.floor(capacity / 2)));
    this.eventsById.clear();
    this.seenSeqBySession.clear();
  }

  isDuplicate(event) {
    if (event.id && this.eventsById.has(event.id)) {
      return true;
    }
    if (event.sessionId && event.sequenceNumber > 0) {
      const seqSet = this.seenSeqBySession.get(event.sessionId);
      if (seqSet && seqSet.has(event.sequenceNumber)) {
        return true;
      }
    }
    return false;
  }

  recordEvent(event) {
    this.eventBuffer.push(event);
    if (event.id) {
      this.eventsById.set(event.id, event);
      if (this.eventsById.size > this.eventBuffer.capacity * 2) {
        const oldestKey = this.eventsById.keys().next().value;
        if (oldestKey) this.eventsById.delete(oldestKey);
      }
    }
    if (event.sessionId && event.sequenceNumber > 0) {
      let seqSet = this.seenSeqBySession.get(event.sessionId);
      if (!seqSet) {
        seqSet = new Set();
        this.seenSeqBySession.set(event.sessionId, seqSet);
      }
      seqSet.add(event.sequenceNumber);
      if (seqSet.size > this.eventBuffer.capacity * 2) {
        const firstSeq = seqSet.values().next().value;
        if (firstSeq !== undefined) seqSet.delete(firstSeq);
      }
    }
  }

  recordIntervals(intervals) {
    if (Array.isArray(intervals) && intervals.length > 0) {
      this.intervalBuffer.pushMany(intervals);
    }
  }

  getById(eventId) {
    return this.eventsById.get(eventId) || null;
  }

  query({ taskId, type, eventType, sessionId, source, startUs, endUs, page = 1, limit = 200 } = {}) {
    const effectiveType = type || eventType;
    let list = this.eventBuffer.toArray();

    if (taskId) list = list.filter((e) => e.taskId === taskId);
    if (effectiveType) {
      list = list.filter((e) => e.type === effectiveType || e.nativeType === effectiveType);
    }
    if (sessionId) list = list.filter((e) => e.sessionId === sessionId);
    if (source) list = list.filter((e) => e.source === source);
    if (startUs !== undefined) list = list.filter((e) => e.timestampUs >= startUs);
    if (endUs !== undefined) list = list.filter((e) => e.timestampUs <= endUs);

    const total = list.length;
    const startIdx = (page - 1) * limit;
    const items = list.slice(startIdx, startIdx + limit);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  latestEvents(n = 120) {
    return this.eventBuffer.latest(n);
  }

  latestIntervals(n = 120) {
    return this.intervalBuffer.latest(n);
  }

  getBufferStats() {
    return this.eventBuffer.getStats();
  }
}

export const eventRepository = new EventRepository();
