import { IncomingEventSchema } from '../schemas/eventSchema.js';
import { DeadlineDetector } from '../engine/deadlineDetector.js';
import { buildExecutionIntervals } from '../engine/intervalBuilder.js';
import { eventRepository } from '../repositories/eventRepository.js';
import { normalizeTimestampUs } from '../utils/timestamps.js';
import { nextEventId } from '../utils/identifiers.js';
import { targetService } from './targetService.js';
import { telemetryService } from './telemetryService.js';
import { incidentService } from './incidentService.js';
import env from '../config/env.js';

const NATIVE_TYPE_TO_FRONTEND = {
  DEADLINE_MISS: 'DEADLINE_VIOLATION',
  MUTEX_ACQUIRED: 'MUTEX_ACQUIRE',
  MUTEX_RELEASED: 'MUTEX_RELEASE',
};

class IngestionService {
  constructor() {
    this.deadlineDetector = new DeadlineDetector();
    this.onEventsBatchCallback = null;
    this.onTasksUpdateCallback = null;
  }

  setCallbacks({ onEventsBatch, onTasksUpdate }) {
    this.onEventsBatchCallback = onEventsBatch;
    this.onTasksUpdateCallback = onTasksUpdate;
  }

  reset() {
    this.deadlineDetector.reset();
    eventRepository.reset();
  }

  normalizeSource(rawSource, defaultSource = 'simulation') {
    if (!rawSource) return defaultSource;
    if (rawSource === 'demo' || rawSource === 'simulation') return 'simulation';
    if (rawSource === 'live_qnx' || rawSource === 'qnx') return 'qnx';
    if (rawSource === 'imported') return 'imported';
    return defaultSource;
  }

  ingestEvent(rawEvent, context = {}) {
    const res = this.ingestBatch([rawEvent], context);
    return {
      accepted: res.acceptedEvents[0] || null,
      duplicate: res.duplicates > 0,
      rejected: res.rejected.length > 0,
      rejectionReason: res.rejected[0]?.reason || null,
      incidentsCreated: res.incidentsCreated,
    };
  }

  ingestBatch(rawEvents, context = {}) {
    const status = targetService.getSystemStatus();
    const defaultSource = context.source || (status.mode === 'live' ? 'qnx' : 'simulation');
    const sessionId = context.sessionId || status.sessionId || 'SES-DEFAULT';
    const targetId = context.targetId || status.targetId || 'UNKNOWN';
    const autoDetectDeadlines = context.autoDetectDeadlines !== false;

    const acceptedEvents = [];
    const rejected = [];
    let duplicates = 0;
    const incidentsCreated = [];

    for (const raw of rawEvents) {
      const parsed = IncomingEventSchema.safeParse(raw);
      if (!parsed.success) {
        rejected.push({
          raw,
          reason: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
        });
        continue;
      }

      const ev = parsed.data;
      const source = this.normalizeSource(ev.source, defaultSource);
      const nativeType = ev.nativeType || ev.type;
      const normalizedType = NATIVE_TYPE_TO_FRONTEND[ev.type] || ev.type;
      const timestampUs = normalizeTimestampUs(ev);

      const normalized = {
        id: ev.id || nextEventId(source === 'qnx' ? 'QNX' : 'EVT'),
        sequenceNumber: ev.sequenceNumber ?? 0,
        sessionId: ev.sessionId || sessionId,
        targetId: ev.targetId || targetId,
        taskId: ev.taskId,
        jobId: ev.jobId,
        timestampUs,
        monotonicNs: ev.monotonicNs,
        cycleCount: ev.cycleCount,
        type: normalizedType,
        nativeType,
        priority: ev.priority,
        durationUs: ev.durationUs,
        relativeDeadlineUs: ev.relativeDeadlineUs ?? ev.deadlineUs,
        deadlineUs: ev.deadlineUs ?? ev.relativeDeadlineUs,
        absoluteDeadlineUs: ev.absoluteDeadlineUs,
        resourceId: ev.resourceId,
        channelId: ev.channelId,
        relatedEventIds: ev.relatedEventIds || [],
        faultId: ev.faultId,
        incidentId: ev.incidentId,
        source,
        detail: ev.detail,
      };

      // 6. Deduplicate sequence numbers / IDs
      if (eventRepository.isDuplicate(normalized)) {
        duplicates += 1;
        continue;
      }

      // 8. Bounded event storage
      eventRepository.recordEvent(normalized);

      // 9. Update task state & telemetry metrics
      targetService.updateTaskStateFromEvent(normalized);
      telemetryService.recordEventMetrics(normalized);

      acceptedEvents.push(normalized);

      // 11. Evaluate available deadline evidence
      if (autoDetectDeadlines) {
        const violations = this.deadlineDetector.processEvent(normalized);
        for (const v of violations) {
          // Only synthesize an incident here if no native snapshot is already handling it
          if (context.suppressAutoIncident !== true) {
            const recentContext = eventRepository
              .latestEvents(40)
              .filter((e) => e.sessionId === normalized.sessionId);
            const { incident, created } = incidentService.createIncident({
              sessionId: v.sessionId,
              targetId: normalized.targetId,
              faultType:
                normalized.resourceId
                  ? 'priority_inversion'
                  : normalized.channelId
                    ? 'ipc_timeout'
                    : 'execution_delay',
              severity: v.severity,
              affectedTaskId: v.taskId,
              affectedJobId: v.jobId,
              expectedDeadlineUs: v.expectedDeadlineUs,
              actualCompletionUs: v.actualCompletionUs,
              overrunUs: v.overrunUs,
              source,
              events: recentContext,
            });
            if (created) incidentsCreated.push(incident);
          }
        }
      }
    }

    if (acceptedEvents.length > 0) {
      // 10. Build execution intervals
      const intervals =
        context.precomputedIntervals && context.precomputedIntervals.length > 0
          ? context.precomputedIntervals
          : buildExecutionIntervals(acceptedEvents, { source: defaultSource });
      eventRepository.recordIntervals(intervals);

      // 13. Broadcast normalized updates (batched)
      if (this.onEventsBatchCallback && !context.silentBroadcast) {
        this.onEventsBatchCallback({
          events: acceptedEvents,
          intervals,
        });
      }
      if (this.onTasksUpdateCallback && !context.silentBroadcast) {
        this.onTasksUpdateCallback(targetService.getTasks());
      }
      if (!context.silentBroadcast && !context.skipTelemetryBroadcast) {
        telemetryService.recordAndMaybeBroadcast(env.TELEMETRY_INTERVAL_MS);
      }
    }

    return {
      acceptedCount: acceptedEvents.length,
      acceptedEvents,
      duplicates,
      rejected,
      incidentsCreated,
    };
  }
}

export const ingestionService = new IngestionService();
