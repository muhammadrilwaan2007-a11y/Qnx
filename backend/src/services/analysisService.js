import env from '../config/env.js';
import logger from '../utils/logger.js';

/**
 * Deterministic rule-based forensic root cause analysis engine.
 * Works completely offline without requiring any AI API.
 * Uses descriptive evidence levels instead of invented confidence percentages.
 */

let lastAiCallAt = 0;

export function analyzeIncidentEvidence(incident, tasks = [], hintCategory = null) {
  const events = [...(incident.events || [])].sort((a, b) => a.timestampUs - b.timestampUs);
  const intervals = incident.intervals || [];
  const taskMap = new Map(tasks.map((t) => [t.id, t]));

  const violation = events.find(
    (e) => e.type === 'DEADLINE_VIOLATION' || e.type === 'DEADLINE_MISS'
  );
  const blockedEvents = events.filter(
    (e) => e.type === 'TASK_BLOCKED' || e.type === 'MUTEX_WAIT'
  );
  const mutexAcquire = events.filter(
    (e) => e.type === 'MUTEX_ACQUIRE' || e.type === 'MUTEX_ACQUIRED'
  );
  const mutexRelease = events.filter(
    (e) => e.type === 'MUTEX_RELEASE' || e.type === 'MUTEX_RELEASED'
  );
  const ipcSends = events.filter((e) => e.type === 'IPC_SEND');
  const ipcReceives = events.filter(
    (e) => e.type === 'IPC_RECEIVE' || e.type === 'IPC_REPLY'
  );
  const ipcTimeouts = events.filter((e) => e.type === 'IPC_TIMEOUT');
  const starts = events.filter((e) => e.type === 'TASK_START');
  const completes = events.filter((e) => e.type === 'TASK_COMPLETE');

  const observedFacts = [];
  const supportingEventIds = [];
  const affectedTasks = Array.from(new Set(events.map((e) => e.taskId)));
  const evidenceLimitations = [];

  if (events.length === 0) {
    return {
      incidentId: incident.id,
      detectedPattern: hintCategory || incident.faultType || 'execution_delay',
      evidenceLevel: 'insufficient evidence',
      suspectedCause:
        'Insufficient recorded events to determine root cause. No execution trace events were attached to this incident.',
      observedFacts: ['No execution events recorded inside the incident snapshot.'],
      supportingEventIds: [],
      affectedTasks: [incident.affectedTaskId].filter(Boolean),
      timingImpact: {
        expectedDeadlineUs: incident.expectedDeadlineUs,
        actualCompletionUs: incident.actualCompletionUs ?? null,
        overrunUs: incident.overrunUs ?? null,
      },
      evidenceLimitations: ['Incident snapshot contains zero recorded events.'],
      alternativeExplanations: ['Transport queue drop or recorder disabled prior to trigger.'],
      recommendedSteps: [
        'Verify native circular buffer capacity and transport connectivity.',
        'Reproduce the fault with recorder active to capture full task release-to-completion trace.',
      ],
    };
  }

  if (violation) {
    const taskName = taskMap.get(violation.taskId)?.name ?? violation.taskId;
    const measuredStr =
      incident.actualCompletionUs !== null && incident.actualCompletionUs !== undefined
        ? `${incident.actualCompletionUs} µs`
        : 'completion unknown (unfinished at snapshot)';
    observedFacts.push(
      `Task ${taskName} (${violation.taskId}) violated its ${incident.expectedDeadlineUs} µs deadline at ${violation.timestampUs} µs (measured: ${measuredStr}).`
    );
    supportingEventIds.push(violation.id);
  } else if (incident.overrunUs > 0) {
    observedFacts.push(
      `Task ${incident.affectedTaskId} exceeded deadline ${incident.expectedDeadlineUs} µs with measured completion ${incident.actualCompletionUs} µs (+${incident.overrunUs} µs overrun).`
    );
  }

  for (const blk of blockedEvents) {
    const tName = taskMap.get(blk.taskId)?.name ?? blk.taskId;
    observedFacts.push(
      `Task ${tName} (${blk.taskId}) entered blocked/wait state at ${blk.timestampUs} µs${
        blk.resourceId ? ` on resource ${blk.resourceId}` : ''
      }${blk.channelId ? ` on IPC channel ${blk.channelId}` : ''}.`
    );
    supportingEventIds.push(blk.id);
  }

  // Rule 1: Priority Inversion
  if (blockedEvents.length > 0 && mutexAcquire.length > 0) {
    for (const blocked of blockedEvents) {
      if (!blocked.resourceId) continue;
      const holderAcquire = mutexAcquire.find(
        (m) =>
          m.resourceId === blocked.resourceId &&
          m.taskId !== blocked.taskId &&
          m.priority < blocked.priority &&
          m.timestampUs <= blocked.timestampUs
      );
      if (holderAcquire) {
        const holderName = taskMap.get(holderAcquire.taskId)?.name ?? holderAcquire.taskId;
        observedFacts.push(
          `Lower-priority task ${holderName} (P${holderAcquire.priority}) acquired ${holderAcquire.resourceId} at ${holderAcquire.timestampUs} µs before higher-priority task ${blocked.taskId} (P${blocked.priority}) blocked.`
        );
        supportingEventIds.push(holderAcquire.id);

        const release = mutexRelease.find(
          (r) =>
            r.resourceId === holderAcquire.resourceId &&
            r.taskId === holderAcquire.taskId &&
            r.timestampUs >= blocked.timestampUs
        );
        if (release) {
          observedFacts.push(
            `Mutex ${release.resourceId} remained held for ${
              release.timestampUs - holderAcquire.timestampUs
            } µs until release at ${release.timestampUs} µs.`
          );
          supportingEventIds.push(release.id);
        } else {
          evidenceLimitations.push(
            `No matching MUTEX_RELEASE observed for ${holderAcquire.resourceId} within the snapshot window.`
          );
        }

        const mediumPreemptors = events.filter(
          (e) =>
            e.type === 'TASK_START' &&
            e.taskId !== holderAcquire.taskId &&
            e.taskId !== blocked.taskId &&
            e.priority > holderAcquire.priority &&
            e.priority < blocked.priority &&
            e.timestampUs >= holderAcquire.timestampUs &&
            e.timestampUs <= (release?.timestampUs ?? violation?.timestampUs ?? Infinity)
        );

        if (mediumPreemptors.length > 0) {
          const med = mediumPreemptors[0];
          observedFacts.push(
            `Intermediate-priority task ${med.taskId} (P${med.priority}) executed at ${med.timestampUs} µs while ${holderAcquire.resourceId} was held.`
          );
          supportingEventIds.push(med.id);
        } else {
          evidenceLimitations.push(
            'No intermediate-priority task preemption event was explicitly captured; blocking may be caused by long critical section hold time.'
          );
        }

        const evidenceLevel =
          violation && release && mediumPreemptors.length > 0
            ? 'sufficient evidence'
            : 'partial evidence';

        return {
          incidentId: incident.id,
          detectedPattern: 'priority_inversion',
          evidenceLevel,
          suspectedCause:
            'Suspected Priority Inversion: Higher-priority task blocked waiting on a shared mutex held by a lower-priority task while intermediate-priority execution or lock contention delayed release.',
          observedFacts,
          supportingEventIds: Array.from(new Set(supportingEventIds)),
          affectedTasks,
          timingImpact: {
            expectedDeadlineUs: incident.expectedDeadlineUs,
            actualCompletionUs: incident.actualCompletionUs ?? null,
            overrunUs: incident.overrunUs ?? null,
            mutexHoldUs: release ? release.timestampUs - holderAcquire.timestampUs : null,
          },
          evidenceLimitations,
          alternativeExplanations: [
            'Long unpreempted critical section in the low-priority mutex holder.',
            'Priority inheritance disabled (PTHREAD_PRIO_NONE) on the shared mutex.',
          ],
          recommendedSteps: [
            'Configure shared mutexes with PTHREAD_PRIO_INHERIT on QNX 8.0 and verify pthread_mutexattr_setprotocol() return value.',
            'Reduce critical section work performed while holding shared mutexes.',
            'Audit thread scheduling policies (SCHED_FIFO / SCHED_RR) and priority bands.',
          ],
        };
      }
    }
  }

  // Rule 2: IPC Timeout / Communication Delay
  if (
    ipcTimeouts.length > 0 ||
    (ipcSends.length > 0 &&
      (ipcReceives.length < ipcSends.length ||
        blockedEvents.some((b) => Boolean(b.channelId)) ||
        hintCategory === 'ipc_timeout'))
  ) {
    const send = ipcSends[0];
    const recv = ipcReceives[0];
    const timeoutEv = ipcTimeouts[0];

    if (send) {
      observedFacts.push(
        `IPC_SEND initiated by ${send.taskId} on channel ${send.channelId || 'CH-0'} at ${send.timestampUs} µs.`
      );
      supportingEventIds.push(send.id);
    }
    if (timeoutEv) {
      observedFacts.push(
        `IPC_TIMEOUT recorded on channel ${timeoutEv.channelId || 'CH-0'} at ${timeoutEv.timestampUs} µs.`
      );
      supportingEventIds.push(timeoutEv.id);
    }
    if (recv && send) {
      observedFacts.push(
        `IPC response (${recv.type}) recorded at ${recv.timestampUs} µs (${
          recv.timestampUs - send.timestampUs
        } µs after send).`
      );
      supportingEventIds.push(recv.id);
    } else if (send) {
      evidenceLimitations.push(
        'No matching IPC_RECEIVE / IPC_REPLY observed after IPC_SEND within the snapshot.'
      );
    }

    const evidenceLevel =
      send && (timeoutEv || recv) && (violation || ipcTimeouts.length > 0)
        ? 'sufficient evidence'
        : 'partial evidence';

    return {
      incidentId: incident.id,
      detectedPattern: 'ipc_timeout',
      evidenceLevel,
      suspectedCause:
        'Suspected IPC Communication Timeout / Delayed Reply: Synchronous MsgSend/MsgReceive round-trip exceeded caller deadline or TimerTimeout() bound.',
      observedFacts,
      supportingEventIds: Array.from(new Set(supportingEventIds)),
      affectedTasks,
      timingImpact: {
        expectedDeadlineUs: incident.expectedDeadlineUs,
        actualCompletionUs: incident.actualCompletionUs ?? null,
        overrunUs: incident.overrunUs ?? null,
        ipcRoundTripUs: send && recv ? recv.timestampUs - send.timestampUs : null,
      },
      evidenceLimitations,
      alternativeExplanations: [
        'Receiver thread blocked or delayed by higher-priority CPU load before calling MsgReply().',
        'Timeout threshold configured tighter than worst-case server processing time.',
      ],
      recommendedSteps: [
        'Inspect server thread priority and MsgReceive() worker availability.',
        'Bound synchronous MsgSend() waits with TimerTimeout() and handle ETIMEDOUT gracefully.',
        'Consider non-blocking MsgSendPulse() for latency-critical notifications.',
      ],
    };
  }

  // Rule 3: CPU Contention
  const uniqueCompetingTasks = new Set(starts.map((e) => e.taskId));
  if (uniqueCompetingTasks.size >= 3 || hintCategory === 'cpu_overload' || hintCategory === 'cpu_contention') {
    observedFacts.push(
      `${uniqueCompetingTasks.size} distinct tasks started execution within the captured window across ${starts.length} dispatch events.`
    );
    const hasCpuEvidence = Boolean(
      incident.telemetryContext?.cpuAvailable || uniqueCompetingTasks.size >= 4
    );
    if (!hasCpuEvidence) {
      evidenceLimitations.push(
        'Application-level instrumentation does not directly capture kernel scheduler ready-queue residency; CPU contention is inferred from concurrent competing bursts.'
      );
    }

    const evidenceLevel =
      violation && uniqueCompetingTasks.size >= 4
        ? 'sufficient evidence'
        : uniqueCompetingTasks.size >= 3
          ? 'partial evidence'
          : 'insufficient evidence';

    return {
      incidentId: incident.id,
      detectedPattern: 'cpu_overload',
      evidenceLevel,
      suspectedCause:
        'Suspected CPU Contention / Ready-Queue Saturation: Concurrent task bursts delayed execution of the target task past its deadline.',
      observedFacts,
      supportingEventIds: Array.from(new Set([...supportingEventIds, ...starts.slice(0, 4).map((e) => e.id)])),
      affectedTasks,
      timingImpact: {
        expectedDeadlineUs: incident.expectedDeadlineUs,
        actualCompletionUs: incident.actualCompletionUs ?? null,
        overrunUs: incident.overrunUs ?? null,
        competingTaskCount: uniqueCompetingTasks.size,
      },
      evidenceLimitations,
      alternativeExplanations: [
        'Host VM / QEMU scheduling jitter if running inside a virtualized target.',
        'Unbounded worker loop consuming CPU budget without yielding.',
      ],
      recommendedSteps: [
        'Review priority assignments and ensure safety/control threads outrank competing worker threads.',
        'Evaluate QNX Adaptive Partitioning (APS) budgets for critical partitions.',
        'Capture kernel trace (tracelogger) on QNX target to confirm exact CPU core scheduling intervals.',
      ],
    };
  }

  // Rule 4: Task Execution Overrun
  const affectedStart = starts.find((s) => s.taskId === incident.affectedTaskId);
  const affectedComplete = completes.find((c) => c.taskId === incident.affectedTaskId);
  if (affectedStart) supportingEventIds.push(affectedStart.id);
  if (affectedComplete) supportingEventIds.push(affectedComplete.id);

  if (affectedStart && affectedComplete) {
    const measured = affectedComplete.durationUs ?? affectedComplete.timestampUs - affectedStart.timestampUs;
    observedFacts.push(
      `Task ${incident.affectedTaskId} ran from ${affectedStart.timestampUs} µs to ${affectedComplete.timestampUs} µs (${measured} µs response time) without recorded mutex/IPC blocking.`
    );
  } else {
    evidenceLimitations.push(
      'Missing complete release/start/completion event pair for the affected task.'
    );
  }

  const evidenceLevel =
    affectedStart && (affectedComplete || violation)
      ? 'sufficient evidence'
      : starts.length > 0 || completes.length > 0
        ? 'partial evidence'
        : 'insufficient evidence';

  return {
    incidentId: incident.id,
    detectedPattern: 'execution_delay',
    evidenceLevel,
    suspectedCause:
      'Suspected Task Execution Overrun: Affected task exceeded its configured execution budget or deadline without recorded resource/IPC blocking.',
    observedFacts,
    supportingEventIds: Array.from(new Set(supportingEventIds)),
    affectedTasks,
    timingImpact: {
      expectedDeadlineUs: incident.expectedDeadlineUs,
      actualCompletionUs: incident.actualCompletionUs ?? null,
      overrunUs: incident.overrunUs ?? null,
    },
    evidenceLimitations,
    alternativeExplanations: [
      'Preemption by uninstrumented higher-priority system threads or interrupts.',
      'Unexpected algorithmic workload spike or cache miss.',
    ],
    recommendedSteps: [
      'Profile computation hotspots inside the affected task loop.',
      'Verify worst-case execution time (WCET) against the configured relative deadline.',
      'Check for uninstrumented OS/interrupt interference on the target core.',
    ],
  };
}

export async function generateAiInterpretation(incident, deterministicAnalysis) {
  if (!env.AI_ENABLED || !env.GEMINI_API_KEY) {
    return null;
  }

  const now = Date.now();
  if (now - lastAiCallAt < 5000) {
    return {
      provider: 'gemini',
      isInterpretation: true,
      available: false,
      note: 'AI explanation rate-limited; using deterministic rule-based analysis.',
    };
  }
  lastAiCallAt = now;

  const boundedEvents = (incident.events || []).slice(0, 40).map((e) => ({
    id: e.id,
    taskId: e.taskId,
    type: e.type,
    timestampUs: e.timestampUs,
    durationUs: e.durationUs,
    priority: e.priority,
    resourceId: e.resourceId,
    channelId: e.channelId,
  }));

  const promptPayload = {
    incidentId: incident.id,
    affectedTaskId: incident.affectedTaskId,
    expectedDeadlineUs: incident.expectedDeadlineUs,
    actualCompletionUs: incident.actualCompletionUs,
    overrunUs: incident.overrunUs,
    deterministicPattern: deterministicAnalysis.detectedPattern,
    observedFacts: deterministicAnalysis.observedFacts,
    events: boundedEvents,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const model = env.GEMINI_MODEL || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are assisting a real-time QNX engineer investigating a software timing failure. Based strictly on the bounded trace summary below, explain: (1) what happened, (2) which task was affected, (3) which event IDs support the suspected cause, (4) what timing requirement was violated, (5) what to investigate next, and (6) what information is missing. Respond ONLY in JSON with keys: whatHappened, affectedTask, supportingEventIds, violatedRequirement, nextSteps, missingInformation.\n\nTRACE_SUMMARY:\n${JSON.stringify(
                  promptPayload
                )}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini HTTP ${response.status}`);
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = rawText ? JSON.parse(rawText) : null;

    return {
      provider: 'gemini',
      model,
      isInterpretation: true,
      available: true,
      disclaimer: 'AI-generated interpretation; recorded trace evidence remains authoritative.',
      explanation: parsed,
    };
  } catch (err) {
    logger.warn('Gemini AI interpretation unavailable, falling back to rule-based analysis', {
      error: err.message,
    });
    return {
      provider: 'gemini',
      isInterpretation: true,
      available: false,
      note: 'AI service unavailable; deterministic rule-based analysis used.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
