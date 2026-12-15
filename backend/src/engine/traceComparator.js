/**
 * Parallel Reality healthy vs failed trace comparison engine.
 * Validates compatibility and never fabricates a healthy QNX trace.
 */

function firstTaskEventUs(events, taskId) {
  const match = events
    .filter((e) => e.taskId === taskId && (e.type === 'TASK_RELEASE' || e.type === 'TASK_START'))
    .sort((a, b) => a.timestampUs - b.timestampUs)[0];
  if (match) return match.timestampUs;
  const anyForTask = events
    .filter((e) => e.taskId === taskId)
    .sort((a, b) => a.timestampUs - b.timestampUs)[0];
  return anyForTask ? anyForTask.timestampUs : events[0]?.timestampUs ?? 0;
}

function measureIpcDurationUs(events) {
  const sends = events.filter((e) => e.type === 'IPC_SEND');
  const recvs = events.filter((e) => e.type === 'IPC_RECEIVE' || e.type === 'IPC_REPLY');
  if (sends.length === 0 || recvs.length === 0) return null;
  const firstSend = sends[0];
  const matchingRecv = recvs.find(
    (r) =>
      r.relatedEventIds?.includes(firstSend.id) ||
      (r.channelId && r.channelId === firstSend.channelId && r.timestampUs >= firstSend.timestampUs)
  );
  if (!matchingRecv) return null;
  return Math.max(0, matchingRecv.timestampUs - firstSend.timestampUs);
}

function measureResourceWaitUs(events) {
  const waits = events.filter((e) => e.type === 'TASK_BLOCKED' || e.type === 'MUTEX_WAIT');
  if (waits.length === 0) return 0;
  let total = 0;
  for (const w of waits) {
    const resume = events.find(
      (e) =>
        e.taskId === w.taskId &&
        e.timestampUs >= w.timestampUs &&
        (e.type === 'MUTEX_RELEASE' ||
          e.type === 'MUTEX_RELEASED' ||
          e.type === 'TASK_RESUMED' ||
          e.type === 'IPC_RECEIVE' ||
          e.type === 'TASK_COMPLETE')
    );
    if (resume) {
      total += resume.timestampUs - w.timestampUs;
    }
  }
  return total;
}

export function compareTraces(referenceTrace, incident) {
  if (!referenceTrace) {
    return {
      available: false,
      reason: 'No compatible healthy reference trace exists for this source/session.',
      referenceTrace: null,
      incidentTrace: {
        id: incident.id,
        source: incident.source,
        affectedTaskId: incident.affectedTaskId,
      },
      alignment: null,
      matchedTasks: [],
      metrics: null,
      divergenceEvent: null,
      limitations: [
        'A compatible healthy reference trace must be captured from the same execution source before comparison can run.',
      ],
    };
  }

  const refEvents = [...(referenceTrace.events || [])].sort(
    (a, b) => a.timestampUs - b.timestampUs
  );
  const incEvents = [...(incident.events || [])].sort(
    (a, b) => a.timestampUs - b.timestampUs
  );

  const refTasks = new Set(refEvents.map((e) => e.taskId));
  const incTasks = new Set(incEvents.map((e) => e.taskId));
  const matchedTasks = Array.from(incTasks).filter((t) => refTasks.has(t));

  const limitations = [];
  if (matchedTasks.length === 0) {
    return {
      available: false,
      reason: 'Reference trace and incident trace have no overlapping task identities.',
      referenceTrace: {
        id: referenceTrace.id,
        source: referenceTrace.source,
      },
      incidentTrace: {
        id: incident.id,
        source: incident.source,
      },
      alignment: null,
      matchedTasks: [],
      metrics: null,
      divergenceEvent: null,
      limitations: ['Task identities do not match between reference and incident traces.'],
    };
  }

  if (referenceTrace.source !== incident.source) {
    limitations.push(
      `Source mismatch warning: reference is ${referenceTrace.source} while incident is ${incident.source}.`
    );
  }

  const alignTask = incTasks.has(incident.affectedTaskId)
    ? incident.affectedTaskId
    : matchedTasks[0];

  const refAnchorUs = firstTaskEventUs(refEvents, alignTask);
  const incAnchorUs = firstTaskEventUs(incEvents, alignTask);

  const normalizedRefEvents = refEvents.map((e) => ({
    ...e,
    relativeUs: e.timestampUs - refAnchorUs,
  }));
  const normalizedIncEvents = incEvents.map((e) => ({
    ...e,
    relativeUs: e.timestampUs - incAnchorUs,
  }));

  const refDurationUs =
    referenceTrace.actualCompletionUs ??
    (() => {
      const comp = refEvents.find(
        (e) => e.taskId === alignTask && e.type === 'TASK_COMPLETE' && e.durationUs !== undefined
      );
      return comp?.durationUs ?? null;
    })();

  const incDurationUs = incident.actualCompletionUs ?? null;
  const responseTimeDiffUs =
    refDurationUs !== null && incDurationUs !== null
      ? incDurationUs - refDurationUs
      : null;

  const refDeadlineCompliant = !refEvents.some(
    (e) => e.type === 'DEADLINE_VIOLATION' || e.type === 'DEADLINE_MISS'
  );
  const incDeadlineCompliant = !incEvents.some(
    (e) => e.type === 'DEADLINE_VIOLATION' || e.type === 'DEADLINE_MISS'
  );

  const refIpcUs = measureIpcDurationUs(refEvents);
  const incIpcUs = measureIpcDurationUs(incEvents);
  const ipcDurationDiffUs =
    refIpcUs !== null && incIpcUs !== null ? incIpcUs - refIpcUs : null;

  const refWaitUs = measureResourceWaitUs(refEvents);
  const incWaitUs = measureResourceWaitUs(incEvents);
  const resourceWaitDiffUs = incWaitUs - refWaitUs;

  // First observable divergence: first anomalous event or event type mismatch at aligned relative offsets
  const anomalyTypes = new Set([
    'TASK_BLOCKED',
    'MUTEX_WAIT',
    'IPC_TIMEOUT',
    'DEADLINE_VIOLATION',
    'DEADLINE_MISS',
    'WATCHDOG_TIMEOUT',
  ]);
  let divergence = normalizedIncEvents.find((e) => anomalyTypes.has(e.type)) || null;
  if (!divergence) {
    for (let i = 0; i < normalizedIncEvents.length; i += 1) {
      const ie = normalizedIncEvents[i];
      const re = normalizedRefEvents[i];
      if (!re || re.type !== ie.type || re.taskId !== ie.taskId) {
        divergence = ie;
        break;
      }
    }
  }

  return {
    available: true,
    referenceTrace: {
      id: referenceTrace.id,
      scenario: referenceTrace.scenario,
      source: referenceTrace.source,
      events: normalizedRefEvents,
      intervals: referenceTrace.intervals || [],
      actualCompletionUs: refDurationUs,
      windowStartUs: referenceTrace.windowStartUs ?? (refEvents[0]?.timestampUs ?? 0),
      windowEndUs:
        referenceTrace.windowEndUs ??
        (refEvents[refEvents.length - 1]?.timestampUs ?? 1000),
    },
    incidentTrace: {
      id: incident.id,
      source: incident.source,
      affectedTaskId: incident.affectedTaskId,
      events: normalizedIncEvents,
      intervals: incident.intervals || [],
      actualCompletionUs: incDurationUs,
      overrunUs: incident.overrunUs,
    },
    alignment: {
      alignedOnTaskId: alignTask,
      referenceAnchorUs: refAnchorUs,
      incidentAnchorUs: incAnchorUs,
    },
    matchedTasks,
    metrics: {
      referenceDurationUs: refDurationUs,
      incidentDurationUs: incDurationUs,
      responseTimeDiffUs,
      referenceDeadlineCompliant: refDeadlineCompliant,
      incidentDeadlineCompliant: incDeadlineCompliant,
      referenceIpcDurationUs: refIpcUs,
      incidentIpcDurationUs: incIpcUs,
      ipcDurationDiffUs,
      referenceResourceWaitUs: refWaitUs,
      incidentResourceWaitUs: incWaitUs,
      resourceWaitDiffUs,
    },
    divergenceEvent: divergence,
    limitations,
  };
}
