import { buildExecutionIntervals } from '../engine/intervalBuilder.js';
import { classifySeverity, evaluateDeadline } from '../engine/deadlineDetector.js';
import { buildCausalityMap } from '../engine/causalityBuilder.js';
import { compareTraces } from '../engine/traceComparator.js';
import { incidentRepository } from '../repositories/incidentRepository.js';
import { traceRepository } from '../repositories/traceRepository.js';
import { nextIncidentId, syncIncidentCounterFromExisting } from '../utils/identifiers.js';
import { analyzeIncidentEvidence, generateAiInterpretation } from './analysisService.js';
import { buildFailureDna } from './reportService.js';
import { targetService } from './targetService.js';
import logger from '../utils/logger.js';

class IncidentService {
  constructor() {
    this.onIncidentDetected = null;
    this.onIncidentUpdated = null;
    this.onAnalysisCompleted = null;
  }

  setCallbacks({ onIncidentDetected, onIncidentUpdated, onAnalysisCompleted }) {
    this.onIncidentDetected = onIncidentDetected;
    this.onIncidentUpdated = onIncidentUpdated;
    this.onAnalysisCompleted = onAnalysisCompleted;
  }

  syncCountersFromDb() {
    try {
      const ids = incidentRepository.listIds();
      syncIncidentCounterFromExisting(ids);
    } catch (err) {
      logger.warn('Failed to sync incident counter from DB', { error: err.message });
    }
  }

  normalizeEvent(ev, source, sessionId, targetId) {
    const typeMap = {
      DEADLINE_MISS: 'DEADLINE_VIOLATION',
      MUTEX_ACQUIRED: 'MUTEX_ACQUIRE',
      MUTEX_RELEASED: 'MUTEX_RELEASE',
    };
    const rawType = ev.nativeType || ev.type;
    const normalizedType = typeMap[ev.type] || ev.type;

    return {
      ...ev,
      id: ev.id || `${normalizedType}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sessionId: ev.sessionId || sessionId,
      targetId: ev.targetId || targetId,
      type: normalizedType,
      nativeType: rawType,
      source: ev.source || source,
      relatedEventIds: ev.relatedEventIds || [],
    };
  }

  createIncident(snapshotInput) {
    const source = snapshotInput.source || 'simulation';
    const status = targetService.getSystemStatus();
    const targetId = snapshotInput.targetId || status.targetId;
    const sessionId = snapshotInput.sessionId || status.sessionId;
    const affectedJobId = snapshotInput.affectedJobId || null;

    // Prevent duplicate incident creation for same session/target/task/job
    if (affectedJobId) {
      const dup = incidentRepository.findByDedupeKey(
        sessionId,
        targetId,
        snapshotInput.affectedTaskId,
        affectedJobId
      );
      if (dup) {
        return { incident: dup, created: false };
      }
    }

    if (snapshotInput.id) {
      const existingById = incidentRepository.findById(snapshotInput.id);
      if (existingById) {
        return { incident: existingById, created: false };
      }
    }

    const incidentId = snapshotInput.id || nextIncidentId();
    const tasks = targetService.getTasks();

    const normalizedEvents = (snapshotInput.events || []).map((e) =>
      this.normalizeEvent(e, source, sessionId, targetId)
    );

    const intervals =
      snapshotInput.intervals && snapshotInput.intervals.length > 0
        ? snapshotInput.intervals
        : buildExecutionIntervals(normalizedEvents, { source });

    const actualCompletionUs =
      snapshotInput.actualCompletionUs !== undefined
        ? snapshotInput.actualCompletionUs
        : null;

    let overrunUs =
      snapshotInput.overrunUs !== undefined ? snapshotInput.overrunUs : null;
    if (overrunUs === null && actualCompletionUs !== null) {
      const evalRes = evaluateDeadline(snapshotInput.expectedDeadlineUs, actualCompletionUs);
      overrunUs = evalRes.overrunUs;
    }

    const severity =
      snapshotInput.severity ||
      classifySeverity(snapshotInput.expectedDeadlineUs, overrunUs);

    const draftIncident = {
      id: incidentId,
      sessionId,
      targetId,
      capturedAt: snapshotInput.capturedAt || new Date().toISOString(),
      faultType: snapshotInput.faultType || 'execution_delay',
      severity,
      affectedTaskId: snapshotInput.affectedTaskId,
      affectedJobId,
      expectedDeadlineUs: snapshotInput.expectedDeadlineUs,
      actualCompletionUs,
      overrunUs,
      events: normalizedEvents.map((e) => ({ ...e, incidentId })),
      intervals,
      investigationStatus: 'open',
      notes: snapshotInput.notes || '',
      source,
      overflowStats: snapshotInput.overflowStats || null,
      clockInfo: snapshotInput.clockInfo || null,
      windowStartUs:
        snapshotInput.windowStartUs ??
        (normalizedEvents[0]?.timestampUs !== undefined
          ? Math.max(0, normalizedEvents[0].timestampUs - 20)
          : 0),
      windowEndUs:
        snapshotInput.windowEndUs ??
        (normalizedEvents[normalizedEvents.length - 1]?.timestampUs !== undefined
          ? normalizedEvents[normalizedEvents.length - 1].timestampUs + 40
          : 1000),
    };

    const analysis = analyzeIncidentEvidence(
      draftIncident,
      tasks,
      draftIncident.faultType
    );

    const fullIncident = {
      ...draftIncident,
      suspectedCause: analysis.suspectedCause,
      observedFacts: analysis.observedFacts,
      recommendedSteps: analysis.recommendedSteps,
      supportingEventIds: analysis.supportingEventIds,
      analysis,
    };

    const persisted = incidentRepository.saveWithEvents(fullIncident);

    if (this.onIncidentDetected) {
      this.onIncidentDetected(persisted);
    }

    return { incident: persisted, created: true };
  }

  listIncidents(filters = {}) {
    return incidentRepository.findAll(filters);
  }

  getIncident(id) {
    return incidentRepository.findById(id);
  }

  getIncidentEvents(id) {
    const inc = incidentRepository.findById(id);
    if (!inc) return null;
    const events = incidentRepository.getEventsForIncident(id);
    return events.length > 0 ? events : inc.events || [];
  }

  getIncidentTimeline(id) {
    const inc = incidentRepository.findById(id);
    if (!inc) return null;
    const intervals =
      inc.intervals && inc.intervals.length > 0
        ? inc.intervals
        : buildExecutionIntervals(inc.events || [], { source: inc.source });
    return {
      incidentId: inc.id,
      windowStartUs: inc.windowStartUs ?? 0,
      windowEndUs: inc.windowEndUs ?? 1000,
      intervals,
    };
  }

  getIncidentDna(id) {
    const inc = incidentRepository.findById(id);
    if (!inc) return null;
    return buildFailureDna(inc);
  }

  getIncidentCausality(id) {
    const inc = incidentRepository.findById(id);
    if (!inc) return null;
    return buildCausalityMap(inc, targetService.getTasks());
  }

  async analyzeIncident(id, { includeAi = false } = {}) {
    const inc = incidentRepository.findById(id);
    if (!inc) return null;
    const tasks = targetService.getTasks();
    const analysis = analyzeIncidentEvidence(inc, tasks, inc.faultType);

    let aiInterpretation = inc.aiInterpretation || null;
    if (includeAi) {
      aiInterpretation = await generateAiInterpretation(inc, analysis);
    }

    const updated = incidentRepository.updateSnapshot({
      ...inc,
      suspectedCause: analysis.suspectedCause,
      observedFacts: analysis.observedFacts,
      recommendedSteps: analysis.recommendedSteps,
      supportingEventIds: analysis.supportingEventIds,
      analysis,
      ...(aiInterpretation ? { aiInterpretation } : {}),
    });

    if (this.onAnalysisCompleted) {
      this.onAnalysisCompleted({ incidentId: id, analysis, aiInterpretation });
    }
    if (this.onIncidentUpdated) {
      this.onIncidentUpdated(updated);
    }

    return updated;
  }

  updateIncident(id, patch) {
    const updated = incidentRepository.updateFields(id, patch);
    if (updated && this.onIncidentUpdated) {
      this.onIncidentUpdated(updated);
    }
    return updated;
  }

  deleteIncident(id) {
    const existing = incidentRepository.findById(id);
    if (!existing) {
      return { found: false, deleted: false };
    }
    if (existing.source === 'qnx') {
      return {
        found: true,
        deleted: false,
        forbidden: true,
        reason: 'Live QNX incident evidence cannot be deleted by default.',
      };
    }
    const deleted = incidentRepository.deleteById(id);
    return { found: true, deleted };
  }

  compareWithReference(id, referenceTraceId = null) {
    const inc = incidentRepository.findById(id);
    if (!inc) return null;

    let refTrace = null;
    if (referenceTraceId) {
      refTrace = traceRepository.findById(referenceTraceId);
    } else {
      refTrace = traceRepository.findLatestCompatible(inc.source);
    }

    return compareTraces(refTrace, inc);
  }
}

export const incidentService = new IncidentService();
