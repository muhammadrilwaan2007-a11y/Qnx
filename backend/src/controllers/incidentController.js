import { incidentService } from '../services/incidentService.js';
import { traceRepository } from '../repositories/traceRepository.js';
import { simulationService } from '../services/simulationService.js';
import { targetService } from '../services/targetService.js';
import { eventRepository } from '../repositories/eventRepository.js';
import { nextTraceId } from '../utils/identifiers.js';

export function listIncidents(req, res) {
  const { source, faultType, severity, status, limit, offset } =
    req.validatedQuery || req.query;
  const incidents = incidentService.listIncidents({
    source,
    faultType,
    severity,
    status,
    limit: limit ? Math.min(200, Number(limit)) : 100,
    offset: offset ? Math.max(0, Number(offset)) : 0,
  });
  res.json({
    success: true,
    data: incidents,
  });
}

export function getIncident(req, res) {
  const incident = incidentService.getIncident(req.params.id);
  if (!incident) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }
  return res.json({
    success: true,
    data: incident,
  });
}

export function getIncidentEvents(req, res) {
  const events = incidentService.getIncidentEvents(req.params.id);
  if (!events) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }
  return res.json({
    success: true,
    data: events,
  });
}

export function getIncidentTimeline(req, res) {
  const timeline = incidentService.getIncidentTimeline(req.params.id);
  if (!timeline) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }
  return res.json({
    success: true,
    data: timeline,
  });
}

export function getIncidentDna(req, res) {
  const dna = incidentService.getIncidentDna(req.params.id);
  if (!dna) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }
  return res.json({
    success: true,
    data: dna,
  });
}

export function getIncidentCausality(req, res) {
  const map = incidentService.getIncidentCausality(req.params.id);
  if (!map) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }
  return res.json({
    success: true,
    data: map,
  });
}

export async function analyzeIncident(req, res, next) {
  try {
    const includeAi = req.query.ai === 'true' || req.body?.includeAi === true;
    const updated = await incidentService.analyzeIncident(req.params.id, { includeAi });
    if (!updated) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'UNKNOWN_INCIDENT',
          message: `Incident ${req.params.id} was not found.`,
        },
      });
    }
    return res.json({
      success: true,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
}

export function updateIncident(req, res) {
  const updated = incidentService.updateIncident(req.params.id, req.validatedBody);
  if (!updated) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }
  return res.json({
    success: true,
    data: updated,
  });
}

export function deleteIncident(req, res) {
  const result = incidentService.deleteIncident(req.params.id);
  if (!result.found) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }
  if (result.forbidden) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'DELETE_FORBIDDEN',
        message: result.reason,
      },
    });
  }
  return res.json({
    success: true,
    data: { id: req.params.id, deleted: result.deleted },
  });
}

export function listTraces(req, res) {
  const { source, scenario } = req.query;
  const traces = traceRepository.findAll({ source, scenario });
  res.json({
    success: true,
    data: traces,
  });
}

export function createReferenceTrace(req, res) {
  const status = targetService.getSystemStatus();
  const body = req.validatedBody || {};

  if (status.mode === 'demo' && body.source !== 'qnx') {
    const trace = simulationService.captureHealthyReferenceTrace(
      body.scenario || 'healthy_baseline',
      body.configuration || {}
    );
    return res.status(201).json({
      success: true,
      data: trace,
    });
  }

  // Live QNX Mode: capture actual recorded healthy events from bounded buffer (never fabricate)
  if (!status.targetConnected) {
    return res.status(503).json({
      success: false,
      error: {
        code: 'TARGET_DISCONNECTED',
        message: 'Cannot capture live QNX reference trace while target is disconnected.',
      },
    });
  }

  const liveEvents = eventRepository
    .latestEvents(80)
    .filter((e) => e.source === 'qnx' && e.type !== 'DEADLINE_VIOLATION');
  if (liveEvents.length === 0) {
    return res.status(409).json({
      success: false,
      error: {
        code: 'NO_LIVE_EVENTS',
        message: 'No healthy QNX execution events are currently recorded in the buffer.',
      },
    });
  }

  const trace = traceRepository.save({
    id: nextTraceId(),
    targetId: status.targetId,
    sessionId: status.sessionId,
    scenario: body.scenario || 'qnx_healthy_baseline',
    configuration: body.configuration || {},
    source: 'qnx',
    createdAt: new Date().toISOString(),
    events: liveEvents,
    intervals: eventRepository.latestIntervals(40),
    windowStartUs: liveEvents[0].timestampUs,
    windowEndUs: liveEvents[liveEvents.length - 1].timestampUs,
  });

  return res.status(201).json({
    success: true,
    data: trace,
  });
}

export function compareIncident(req, res) {
  const comparison = incidentService.compareWithReference(
    req.params.id,
    req.query.referenceTraceId || null
  );
  if (!comparison) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }
  return res.json({
    success: true,
    data: comparison,
  });
}
