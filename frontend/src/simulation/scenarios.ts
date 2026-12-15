import type {
  CpuOverloadParams,
  ExecutionDelayParams,
  ExecutionEvent,
  ExecutionInterval,
  FaultScenarioConfig,
  IpcTimeoutParams,
  PriorityInversionParams,
  Task,
} from '../types';

export const DEFAULT_TASKS: Task[] = [
  {
    id: 'T-WDOG',
    name: 'Watchdog',
    priority: 63,
    state: 'idle',
    deadlineUs: 300,
    color: '#D9A441',
    description: 'Hardware safety heartbeat & fault supervisor',
  },
  {
    id: 'T-SENS',
    name: 'Sensor Acquisition',
    priority: 60,
    state: 'idle',
    deadlineUs: 450,
    color: '#B6C8A7',
    description: 'High-frequency IMU & actuator DMA sampler',
  },
  {
    id: 'T-CTRL',
    name: 'Control Loop',
    priority: 50,
    state: 'idle',
    deadlineUs: 600,
    color: '#F0EDE5',
    description: 'Closed-loop PID trajectory solver',
  },
  {
    id: 'T-IPC',
    name: 'IPC Worker',
    priority: 35,
    state: 'idle',
    deadlineUs: 800,
    color: '#888B90',
    description: 'QNX MsgSend/MsgReceive telemetry router',
  },
  {
    id: 'T-LOG',
    name: 'Background Logger',
    priority: 15,
    state: 'idle',
    deadlineUs: 1500,
    color: '#92948F',
    description: 'Ring-buffer persistence & diagnostic writer',
  },
];

export const DEFAULT_SCENARIO_CONFIG: FaultScenarioConfig = {
  category: 'priority_inversion',
  priorityInversion: {
    highPriority: 60,
    mediumPriority: 35,
    lowPriority: 15,
    resourceHoldUs: 420,
    deadlineUs: 600,
  },
  cpuOverload: {
    competingTasks: 5,
    cpuUtilizationPct: 96,
    workloadDurationUs: 860,
    targetDeadlineUs: 600,
  },
  ipcTimeout: {
    senderTaskId: 'T-CTRL',
    receiverTaskId: 'T-IPC',
    expectedResponseUs: 220,
    simulatedDelayUs: 760,
    timeoutThresholdUs: 600,
  },
  executionDelay: {
    targetTaskId: 'T-CTRL',
    expectedDurationUs: 240,
    additionalDelayUs: 490,
    deadlineUs: 600,
  },
};

// Deterministic pseudo-random helper
export function seededJitter(seed: number, amplitude: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return Math.round((frac - 0.5) * 2 * amplitude);
}

let eventCounter = 1;
function nextEventId(prefix = 'EVT'): string {
  const id = `${prefix}-${String(eventCounter).padStart(5, '0')}`;
  eventCounter += 1;
  return id;
}

let intervalCounter = 1;
function nextIntervalId(): string {
  const id = `IV-${String(intervalCounter).padStart(5, '0')}`;
  intervalCounter += 1;
  return id;
}

export interface ScenarioOutput {
  events: ExecutionEvent[];
  intervals: ExecutionInterval[];
  affectedTaskId: string;
  expectedDeadlineUs: number;
  actualCompletionUs: number;
  windowStartUs: number;
  windowEndUs: number;
}

export function generateHealthyCycle(baseUs: number, seed = 1): ScenarioOutput {
  const events: ExecutionEvent[] = [];
  const intervals: ExecutionInterval[] = [];

  const wdogStart = baseUs + 10;
  const wdogDur = 55 + seededJitter(seed + 1, 8);
  const wdogS = nextEventId();
  const wdogE = nextEventId();
  events.push(
    {
      id: wdogS,
      taskId: 'T-WDOG',
      timestampUs: wdogStart,
      type: 'TASK_START',
      priority: 63,
      deadlineUs: 300,
      relatedEventIds: [],
      source: 'demo',
      detail: 'Watchdog heartbeat check started',
    },
    {
      id: wdogE,
      taskId: 'T-WDOG',
      timestampUs: wdogStart + wdogDur,
      type: 'TASK_COMPLETE',
      durationUs: wdogDur,
      priority: 63,
      deadlineUs: 300,
      relatedEventIds: [wdogS],
      source: 'demo',
      detail: 'Watchdog heartbeat verified',
    }
  );
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-WDOG',
    startUs: wdogStart,
    endUs: wdogStart + wdogDur,
    state: 'completed',
    eventIds: [wdogS, wdogE],
  });

  // Sensor Acquisition
  const sensStart = baseUs + 90;
  const sensDur = 135 + seededJitter(seed + 2, 15);
  const sensS = nextEventId();
  const sensIpc = nextEventId();
  const sensE = nextEventId();
  events.push(
    {
      id: sensS,
      taskId: 'T-SENS',
      timestampUs: sensStart,
      type: 'TASK_START',
      priority: 60,
      deadlineUs: 450,
      relatedEventIds: [],
      source: 'demo',
      detail: 'DMA frame acquisition',
    },
    {
      id: sensIpc,
      taskId: 'T-SENS',
      timestampUs: sensStart + Math.round(sensDur * 0.7),
      type: 'IPC_SEND',
      priority: 60,
      channelId: 'CH-SENSOR-BUS',
      relatedEventIds: [sensS],
      source: 'demo',
      detail: 'Published sample frame to Control Loop',
    },
    {
      id: sensE,
      taskId: 'T-SENS',
      timestampUs: sensStart + sensDur,
      type: 'TASK_COMPLETE',
      durationUs: sensDur,
      priority: 60,
      deadlineUs: 450,
      relatedEventIds: [sensS, sensIpc],
      source: 'demo',
      detail: 'Sensor cycle complete',
    }
  );
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-SENS',
    startUs: sensStart,
    endUs: sensStart + sensDur,
    state: 'completed',
    eventIds: [sensS, sensIpc, sensE],
  });

  // Control Loop
  const ctrlStart = sensStart + sensDur + 20;
  const ctrlDur = 210 + seededJitter(seed + 3, 20);
  const ctrlS = nextEventId();
  const ctrlRecv = nextEventId();
  const ctrlE = nextEventId();
  events.push(
    {
      id: ctrlS,
      taskId: 'T-CTRL',
      timestampUs: ctrlStart,
      type: 'TASK_START',
      priority: 50,
      deadlineUs: 600,
      relatedEventIds: [],
      source: 'demo',
      detail: 'Control solver dispatched',
    },
    {
      id: ctrlRecv,
      taskId: 'T-CTRL',
      timestampUs: ctrlStart + 22,
      type: 'IPC_RECEIVE',
      priority: 50,
      channelId: 'CH-SENSOR-BUS',
      relatedEventIds: [sensIpc, ctrlS],
      source: 'demo',
      detail: 'Received sensor frame',
    },
    {
      id: ctrlE,
      taskId: 'T-CTRL',
      timestampUs: ctrlStart + ctrlDur,
      type: 'TASK_COMPLETE',
      durationUs: ctrlDur,
      priority: 50,
      deadlineUs: 600,
      relatedEventIds: [ctrlS, ctrlRecv],
      source: 'demo',
      detail: 'Actuator command committed',
    }
  );
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-CTRL',
    startUs: ctrlStart,
    endUs: ctrlStart + ctrlDur,
    state: 'completed',
    eventIds: [ctrlS, ctrlRecv, ctrlE],
  });

  // IPC Worker
  const ipcStart = ctrlStart + ctrlDur + 15;
  const ipcDur = 140 + seededJitter(seed + 4, 15);
  const ipcS = nextEventId();
  const ipcE = nextEventId();
  events.push(
    {
      id: ipcS,
      taskId: 'T-IPC',
      timestampUs: ipcStart,
      type: 'TASK_START',
      priority: 35,
      deadlineUs: 800,
      channelId: 'CH-TELEMETRY',
      relatedEventIds: [],
      source: 'demo',
    },
    {
      id: ipcE,
      taskId: 'T-IPC',
      timestampUs: ipcStart + ipcDur,
      type: 'TASK_COMPLETE',
      durationUs: ipcDur,
      priority: 35,
      deadlineUs: 800,
      channelId: 'CH-TELEMETRY',
      relatedEventIds: [ipcS],
      source: 'demo',
    }
  );
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-IPC',
    startUs: ipcStart,
    endUs: ipcStart + ipcDur,
    state: 'completed',
    eventIds: [ipcS, ipcE],
  });

  // Background Logger
  const logStart = ipcStart + ipcDur + 20;
  const logDur = 180 + seededJitter(seed + 5, 20);
  const logS = nextEventId();
  const logE = nextEventId();
  events.push(
    {
      id: logS,
      taskId: 'T-LOG',
      timestampUs: logStart,
      type: 'TASK_START',
      priority: 15,
      deadlineUs: 1500,
      relatedEventIds: [],
      source: 'demo',
    },
    {
      id: logE,
      taskId: 'T-LOG',
      timestampUs: logStart + logDur,
      type: 'TASK_COMPLETE',
      durationUs: logDur,
      priority: 15,
      deadlineUs: 1500,
      relatedEventIds: [logS],
      source: 'demo',
    }
  );
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-LOG',
    startUs: logStart,
    endUs: logStart + logDur,
    state: 'completed',
    eventIds: [logS, logE],
  });

  return {
    events,
    intervals,
    affectedTaskId: 'T-CTRL',
    expectedDeadlineUs: 600,
    actualCompletionUs: ctrlDur,
    windowStartUs: baseUs,
    windowEndUs: baseUs + 1000,
  };
}

export function generatePriorityInversionScenario(
  baseUs: number,
  params: PriorityInversionParams
): ScenarioOutput {
  const events: ExecutionEvent[] = [];
  const intervals: ExecutionInterval[] = [];

  // 1. Low priority task (T-LOG) acquires shared mutex MTX-CALIB
  const lowStart = baseUs + 40;
  const acqId = nextEventId();
  const lowStartId = nextEventId();
  events.push(
    {
      id: lowStartId,
      taskId: 'T-LOG',
      timestampUs: lowStart,
      type: 'TASK_START',
      priority: params.lowPriority,
      relatedEventIds: [],
      source: 'demo',
      detail: 'Low-priority logger started critical write',
    },
    {
      id: acqId,
      taskId: 'T-LOG',
      timestampUs: lowStart + 25,
      type: 'MUTEX_ACQUIRE',
      priority: params.lowPriority,
      resourceId: 'MTX-CALIB',
      relatedEventIds: [lowStartId],
      source: 'demo',
      detail: 'Acquired shared calibration mutex MTX-CALIB',
    }
  );

  // 2. High priority task (T-CTRL) starts and blocks on MTX-CALIB
  const highStart = lowStart + 80;
  const highStartId = nextEventId();
  const blockedId = nextEventId();
  events.push(
    {
      id: highStartId,
      taskId: 'T-CTRL',
      timestampUs: highStart,
      type: 'TASK_START',
      priority: params.highPriority,
      deadlineUs: params.deadlineUs,
      relatedEventIds: [],
      source: 'demo',
      detail: 'High-priority Control Loop dispatched',
    },
    {
      id: blockedId,
      taskId: 'T-CTRL',
      timestampUs: highStart + 35,
      type: 'TASK_BLOCKED',
      priority: params.highPriority,
      resourceId: 'MTX-CALIB',
      relatedEventIds: [highStartId, acqId],
      source: 'demo',
      detail: 'Blocked waiting for MTX-CALIB held by T-LOG',
    }
  );

  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-CTRL',
    startUs: highStart,
    endUs: highStart + 35,
    state: 'running',
    eventIds: [highStartId],
  });

  // 3. Medium priority task (T-IPC) preempts T-LOG and runs for resourceHoldUs
  const medStart = highStart + 55;
  const medDur = Math.max(180, params.resourceHoldUs);
  const medStartId = nextEventId();
  const medEndId = nextEventId();
  events.push(
    {
      id: medStartId,
      taskId: 'T-IPC',
      timestampUs: medStart,
      type: 'TASK_START',
      priority: params.mediumPriority,
      relatedEventIds: [],
      source: 'demo',
      detail: 'Medium-priority IPC Worker preempted T-LOG',
    },
    {
      id: medEndId,
      taskId: 'T-IPC',
      timestampUs: medStart + medDur,
      type: 'TASK_COMPLETE',
      durationUs: medDur,
      priority: params.mediumPriority,
      relatedEventIds: [medStartId],
      source: 'demo',
      detail: 'Medium-priority burst completed',
    }
  );

  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-LOG',
    startUs: lowStart,
    endUs: medStart,
    state: 'running',
    eventIds: [lowStartId, acqId],
  });
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-LOG',
    startUs: medStart,
    endUs: medStart + medDur,
    state: 'waiting',
    eventIds: [acqId],
  });
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-IPC',
    startUs: medStart,
    endUs: medStart + medDur,
    state: 'completed',
    eventIds: [medStartId, medEndId],
  });

  // 4. T-LOG resumes and releases MTX-CALIB
  const relTs = medStart + medDur + 60;
  const relId = nextEventId();
  const lowEndId = nextEventId();
  events.push(
    {
      id: relId,
      taskId: 'T-LOG',
      timestampUs: relTs,
      type: 'MUTEX_RELEASE',
      priority: params.lowPriority,
      resourceId: 'MTX-CALIB',
      relatedEventIds: [acqId, blockedId],
      source: 'demo',
      detail: 'Released MTX-CALIB',
    },
    {
      id: lowEndId,
      taskId: 'T-LOG',
      timestampUs: relTs + 30,
      type: 'TASK_COMPLETE',
      durationUs: relTs + 30 - lowStart,
      priority: params.lowPriority,
      relatedEventIds: [lowStartId, relId],
      source: 'demo',
    }
  );
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-LOG',
    startUs: medStart + medDur,
    endUs: relTs + 30,
    state: 'completed',
    eventIds: [relId, lowEndId],
  });

  // 5. Blocked interval for T-CTRL until relTs, then resumes and violates deadline
  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-CTRL',
    startUs: highStart + 35,
    endUs: relTs,
    state: 'blocked',
    eventIds: [blockedId, relId],
  });

  const ctrlFinish = relTs + 195;
  const actualDuration = ctrlFinish - highStart;
  const violId = nextEventId();
  const ctrlEndId = nextEventId();
  const deadlineTs = highStart + params.deadlineUs;

  if (actualDuration > params.deadlineUs) {
    events.push({
      id: violId,
      taskId: 'T-CTRL',
      timestampUs: deadlineTs,
      type: 'DEADLINE_VIOLATION',
      durationUs: actualDuration,
      priority: params.highPriority,
      deadlineUs: params.deadlineUs,
      resourceId: 'MTX-CALIB',
      relatedEventIds: [highStartId, blockedId, relId],
      source: 'demo',
      detail: `Control Loop missed ${params.deadlineUs} µs deadline by +${actualDuration - params.deadlineUs} µs`,
    });
  }

  events.push({
    id: ctrlEndId,
    taskId: 'T-CTRL',
    timestampUs: ctrlFinish,
    type: 'TASK_COMPLETE',
    durationUs: actualDuration,
    priority: params.highPriority,
    deadlineUs: params.deadlineUs,
    relatedEventIds: [highStartId, blockedId, violId],
    source: 'demo',
  });

  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-CTRL',
    startUs: relTs,
    endUs: ctrlFinish,
    state: actualDuration > params.deadlineUs ? 'deadline_violation' : 'completed',
    eventIds: [violId, ctrlEndId],
  });

  return {
    events,
    intervals,
    affectedTaskId: 'T-CTRL',
    expectedDeadlineUs: params.deadlineUs,
    actualCompletionUs: actualDuration,
    windowStartUs: baseUs,
    windowEndUs: Math.max(baseUs + 1000, ctrlFinish + 80),
  };
}

export function generateCpuOverloadScenario(
  baseUs: number,
  params: CpuOverloadParams
): ScenarioOutput {
  const events: ExecutionEvent[] = [];
  const intervals: ExecutionInterval[] = [];

  const taskPool = ['T-WDOG', 'T-SENS', 'T-IPC', 'T-LOG', 'T-SENS'];
  let cursor = baseUs + 30;
  const sliceEach = Math.round(params.workloadDurationUs / Math.max(2, params.competingTasks));

  for (let i = 0; i < params.competingTasks; i++) {
    const tid = taskPool[i % taskPool.length];
    const sId = nextEventId();
    const eId = nextEventId();
    const dur = sliceEach + (i % 2 === 0 ? 25 : -10);
    events.push(
      {
        id: sId,
        taskId: tid,
        timestampUs: cursor,
        type: 'TASK_START',
        priority: 55 - i * 5,
        relatedEventIds: [],
        source: 'demo',
        detail: `Competing burst #${i + 1} (${params.cpuUtilizationPct}% CPU load)`,
      },
      {
        id: eId,
        taskId: tid,
        timestampUs: cursor + dur,
        type: 'TASK_COMPLETE',
        durationUs: dur,
        priority: 55 - i * 5,
        relatedEventIds: [sId],
        source: 'demo',
      }
    );
    intervals.push({
      id: nextIntervalId(),
      taskId: tid,
      startUs: cursor,
      endUs: cursor + dur,
      state: 'completed',
      eventIds: [sId, eId],
    });
    cursor += dur + 12;
  }

  // Target Control Loop queued & delayed
  const ctrlReady = baseUs + 80;
  const ctrlRunStart = cursor;
  const ctrlDur = 230;
  const ctrlFinish = ctrlRunStart + ctrlDur;
  const totalLatency = ctrlFinish - ctrlReady;

  const waitId = nextEventId();
  const startId = nextEventId();
  const violId = nextEventId();
  const endId = nextEventId();

  events.push(
    {
      id: waitId,
      taskId: 'T-CTRL',
      timestampUs: ctrlReady,
      type: 'TASK_BLOCKED',
      priority: 50,
      deadlineUs: params.targetDeadlineUs,
      relatedEventIds: [],
      source: 'demo',
      detail: 'Ready-queue starvation under CPU saturation',
    },
    {
      id: startId,
      taskId: 'T-CTRL',
      timestampUs: ctrlRunStart,
      type: 'TASK_START',
      priority: 50,
      deadlineUs: params.targetDeadlineUs,
      relatedEventIds: [waitId],
      source: 'demo',
    }
  );

  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-CTRL',
    startUs: ctrlReady,
    endUs: ctrlRunStart,
    state: 'waiting',
    eventIds: [waitId],
  });

  if (totalLatency > params.targetDeadlineUs) {
    events.push({
      id: violId,
      taskId: 'T-CTRL',
      timestampUs: ctrlReady + params.targetDeadlineUs,
      type: 'DEADLINE_VIOLATION',
      durationUs: totalLatency,
      priority: 50,
      deadlineUs: params.targetDeadlineUs,
      relatedEventIds: [waitId, startId],
      source: 'demo',
      detail: `Control Loop starved for ${ctrlRunStart - ctrlReady} µs before dispatch`,
    });
  }

  events.push({
    id: endId,
    taskId: 'T-CTRL',
    timestampUs: ctrlFinish,
    type: 'TASK_COMPLETE',
    durationUs: totalLatency,
    priority: 50,
    deadlineUs: params.targetDeadlineUs,
    relatedEventIds: [startId, violId],
    source: 'demo',
  });

  intervals.push({
    id: nextIntervalId(),
    taskId: 'T-CTRL',
    startUs: ctrlRunStart,
    endUs: ctrlFinish,
    state: totalLatency > params.targetDeadlineUs ? 'deadline_violation' : 'completed',
    eventIds: [startId, violId, endId],
  });

  return {
    events,
    intervals,
    affectedTaskId: 'T-CTRL',
    expectedDeadlineUs: params.targetDeadlineUs,
    actualCompletionUs: totalLatency,
    windowStartUs: baseUs,
    windowEndUs: Math.max(baseUs + 1000, ctrlFinish + 80),
  };
}

export function generateIpcTimeoutScenario(
  baseUs: number,
  params: IpcTimeoutParams
): ScenarioOutput {
  const events: ExecutionEvent[] = [];
  const intervals: ExecutionInterval[] = [];

  const sendStart = baseUs + 60;
  const sId = nextEventId();
  const sendId = nextEventId();
  const blkId = nextEventId();

  events.push(
    {
      id: sId,
      taskId: params.senderTaskId,
      timestampUs: sendStart,
      type: 'TASK_START',
      priority: 50,
      deadlineUs: params.timeoutThresholdUs,
      relatedEventIds: [],
      source: 'demo',
    },
    {
      id: sendId,
      taskId: params.senderTaskId,
      timestampUs: sendStart + 40,
      type: 'IPC_SEND',
      priority: 50,
      channelId: 'CH-QNX-SYNC',
      relatedEventIds: [sId],
      source: 'demo',
      detail: `MsgSend to ${params.receiverTaskId} on CH-QNX-SYNC`,
    },
    {
      id: blkId,
      taskId: params.senderTaskId,
      timestampUs: sendStart + 45,
      type: 'TASK_BLOCKED',
      priority: 50,
      channelId: 'CH-QNX-SYNC',
      relatedEventIds: [sendId],
      source: 'demo',
      detail: 'REPLY-blocked awaiting server MsgReply',
    }
  );

  intervals.push({
    id: nextIntervalId(),
    taskId: params.senderTaskId,
    startUs: sendStart,
    endUs: sendStart + 45,
    state: 'running',
    eventIds: [sId, sendId],
  });

  const recvTs = sendStart + 40 + params.simulatedDelayUs;
  const recvSId = nextEventId();
  const recvId = nextEventId();
  events.push(
    {
      id: recvSId,
      taskId: params.receiverTaskId,
      timestampUs: sendStart + 180,
      type: 'TASK_START',
      priority: 35,
      channelId: 'CH-QNX-SYNC',
      relatedEventIds: [sendId],
      source: 'demo',
    },
    {
      id: recvId,
      taskId: params.receiverTaskId,
      timestampUs: recvTs,
      type: 'IPC_RECEIVE',
      durationUs: params.simulatedDelayUs,
      priority: 35,
      channelId: 'CH-QNX-SYNC',
      relatedEventIds: [sendId, recvSId],
      source: 'demo',
      detail: `Delayed reply after ${params.simulatedDelayUs} µs (expected ${params.expectedResponseUs} µs)`,
    }
  );

  intervals.push({
    id: nextIntervalId(),
    taskId: params.receiverTaskId,
    startUs: sendStart + 180,
    endUs: recvTs,
    state: 'waiting',
    eventIds: [recvSId, recvId],
  });

  const totalDur = recvTs + 55 - sendStart;
  const violId = nextEventId();
  const endId = nextEventId();

  intervals.push({
    id: nextIntervalId(),
    taskId: params.senderTaskId,
    startUs: sendStart + 45,
    endUs: recvTs,
    state: 'blocked',
    eventIds: [blkId, recvId],
  });

  if (totalDur > params.timeoutThresholdUs) {
    events.push({
      id: violId,
      taskId: params.senderTaskId,
      timestampUs: sendStart + params.timeoutThresholdUs,
      type: 'DEADLINE_VIOLATION',
      durationUs: totalDur,
      priority: 50,
      deadlineUs: params.timeoutThresholdUs,
      channelId: 'CH-QNX-SYNC',
      relatedEventIds: [sendId, blkId, recvId],
      source: 'demo',
      detail: `IPC round-trip exceeded ${params.timeoutThresholdUs} µs timeout`,
    });
  }

  events.push({
    id: endId,
    taskId: params.senderTaskId,
    timestampUs: recvTs + 55,
    type: 'TASK_COMPLETE',
    durationUs: totalDur,
    priority: 50,
    deadlineUs: params.timeoutThresholdUs,
    relatedEventIds: [sId, violId],
    source: 'demo',
  });

  intervals.push({
    id: nextIntervalId(),
    taskId: params.senderTaskId,
    startUs: recvTs,
    endUs: recvTs + 55,
    state: totalDur > params.timeoutThresholdUs ? 'deadline_violation' : 'completed',
    eventIds: [violId, endId],
  });

  return {
    events,
    intervals,
    affectedTaskId: params.senderTaskId,
    expectedDeadlineUs: params.timeoutThresholdUs,
    actualCompletionUs: totalDur,
    windowStartUs: baseUs,
    windowEndUs: Math.max(baseUs + 1000, recvTs + 120),
  };
}

export function generateExecutionDelayScenario(
  baseUs: number,
  params: ExecutionDelayParams
): ScenarioOutput {
  const events: ExecutionEvent[] = [];
  const intervals: ExecutionInterval[] = [];

  const startTs = baseUs + 80;
  const totalDur = params.expectedDurationUs + params.additionalDelayUs;
  const endTs = startTs + totalDur;

  const sId = nextEventId();
  const violId = nextEventId();
  const eId = nextEventId();

  events.push({
    id: sId,
    taskId: params.targetTaskId,
    timestampUs: startTs,
    type: 'TASK_START',
    priority: 50,
    deadlineUs: params.deadlineUs,
    relatedEventIds: [],
    source: 'demo',
    detail: `Execution started (WCET budget ${params.expectedDurationUs} µs)`,
  });

  if (totalDur > params.deadlineUs) {
    events.push({
      id: violId,
      taskId: params.targetTaskId,
      timestampUs: startTs + params.deadlineUs,
      type: 'DEADLINE_VIOLATION',
      durationUs: totalDur,
      priority: 50,
      deadlineUs: params.deadlineUs,
      relatedEventIds: [sId],
      source: 'demo',
      detail: `Execution overrun +${totalDur - params.deadlineUs} µs beyond deadline`,
    });
  }

  events.push({
    id: eId,
    taskId: params.targetTaskId,
    timestampUs: endTs,
    type: 'TASK_COMPLETE',
    durationUs: totalDur,
    priority: 50,
    deadlineUs: params.deadlineUs,
    relatedEventIds: [sId, violId],
    source: 'demo',
    detail: `Completed with +${params.additionalDelayUs} µs processing delay`,
  });

  intervals.push({
    id: nextIntervalId(),
    taskId: params.targetTaskId,
    startUs: startTs,
    endUs: startTs + Math.min(totalDur, params.deadlineUs),
    state: 'running',
    eventIds: [sId],
  });

  if (totalDur > params.deadlineUs) {
    intervals.push({
      id: nextIntervalId(),
      taskId: params.targetTaskId,
      startUs: startTs + params.deadlineUs,
      endUs: endTs,
      state: 'deadline_violation',
      eventIds: [violId, eId],
    });
  }

  return {
    events,
    intervals,
    affectedTaskId: params.targetTaskId,
    expectedDeadlineUs: params.deadlineUs,
    actualCompletionUs: totalDur,
    windowStartUs: baseUs,
    windowEndUs: Math.max(baseUs + 1000, endTs + 80),
  };
}
