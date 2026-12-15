import env from '../config/env.js';
import { evaluateDeadline } from '../engine/deadlineDetector.js';
import { eventRepository } from '../repositories/eventRepository.js';
import { traceRepository } from '../repositories/traceRepository.js';
import { nextEventId, nextIntervalId, nextTraceId } from '../utils/identifiers.js';
import { ingestionService } from './ingestionService.js';
import { incidentService } from './incidentService.js';
import { targetService } from './targetService.js';
import { telemetryService } from './telemetryService.js';

export const DEFAULT_SIMULATION_CONFIG = {
  category: 'priority_inversion',
  priorityInversion: {
    highPriority: 60,
    mediumPriority: 35,
    lowPriority: 15,
    resourceHoldUs: 420,
    deadlineUs: 600,
    mutexProtocol: 'none',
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

export function seededJitter(seed, amplitude) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return Math.round((frac - 0.5) * 2 * amplitude);
}

class SimulationService {
  constructor() {
    this.cycleCounter = 0;
    this.seqCounter = 1;
    this.currentCursorUs = 0;
    this.timer = null;
    this.lastFaultState = { active: false, category: null, injectedAt: null };
    this.onFaultEventCallback = null;
  }

  setCallbacks({ onFaultStarted, onFaultCompleted }) {
    this.onFaultStarted = onFaultStarted;
    this.onFaultCompleted = onFaultCompleted;
  }

  _nextSeq() {
    const s = this.seqCounter;
    this.seqCounter += 1;
    return s;
  }

  initializeSeedData() {
    if (eventRepository.getBufferStats().storedEvents === 0) {
      for (let i = 0; i < 3; i += 1) {
        this.stepHealthyCycle({ silent: true });
      }
    }

    const existingTraces = traceRepository.findAll({ source: 'simulation' });
    if (existingTraces.length === 0) {
      this.captureHealthyReferenceTrace('healthy_baseline');
    }

    const existingIncidents = incidentService.listIncidents({ source: 'simulation', limit: 1 });
    if (existingIncidents.length === 0) {
      this.injectFault(
        {
          category: 'priority_inversion',
          priorityInversion: {
            highPriority: 60,
            mediumPriority: 35,
            lowPriority: 15,
            resourceHoldUs: 460,
            deadlineUs: 600,
            mutexProtocol: 'none',
          },
        },
        { silentBroadcast: true }
      );
    }
  }

  startLoop() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      const status = targetService.getSystemStatus();
      if (status.mode === 'demo' && status.recordingState === 'recording') {
        this.stepHealthyCycle();
      }
    }, Math.max(800, env.TELEMETRY_INTERVAL_MS * 4));
  }

  stopLoop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  resetSimulation() {
    this.cycleCounter = 0;
    this.currentCursorUs = 0;
    this.lastFaultState = { active: false, category: null, injectedAt: null };
    ingestionService.reset();
    telemetryService.reset();
    for (let i = 0; i < 3; i += 1) {
      this.stepHealthyCycle({ silent: true });
    }
    return {
      window: this.getCurrentWindow(),
      telemetry: telemetryService.getCurrentTelemetry(),
    };
  }

  getCurrentWindow() {
    const endUs = Math.max(1000, this.currentCursorUs);
    const startUs = Math.max(0, endUs - 1000);
    return { startUs, endUs };
  }

  generateHealthyCycle(baseUs, seed = 1) {
    const events = [];
    const intervals = [];
    const jobTag = `J-${seed}`;
    const sessionId = targetService.demoSessionId;

    // Watchdog
    const wdogStart = baseUs + 10;
    const wdogDur = 55 + seededJitter(seed + 1, 8);
    const wdogS = nextEventId('SIM');
    const wdogE = nextEventId('SIM');
    events.push(
      {
        id: wdogS,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-WDOG',
        jobId: `${jobTag}-WDOG`,
        timestampUs: wdogStart,
        type: 'TASK_START',
        priority: 63,
        deadlineUs: 300,
        relatedEventIds: [],
        source: 'simulation',
        detail: 'Watchdog heartbeat check started',
      },
      {
        id: wdogE,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-WDOG',
        jobId: `${jobTag}-WDOG`,
        timestampUs: wdogStart + wdogDur,
        type: 'TASK_COMPLETE',
        durationUs: wdogDur,
        priority: 63,
        deadlineUs: 300,
        relatedEventIds: [wdogS],
        source: 'simulation',
        detail: 'Watchdog heartbeat verified',
      }
    );
    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-WDOG',
      jobId: `${jobTag}-WDOG`,
      startUs: wdogStart,
      endUs: wdogStart + wdogDur,
      state: 'completed',
      label: 'application response interval',
      eventIds: [wdogS, wdogE],
      source: 'simulation',
    });

    // Sensor Acquisition
    const sensStart = baseUs + 90;
    const sensDur = 135 + seededJitter(seed + 2, 15);
    const sensS = nextEventId('SIM');
    const sensIpc = nextEventId('SIM');
    const sensE = nextEventId('SIM');
    events.push(
      {
        id: sensS,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-SENS',
        jobId: `${jobTag}-SENS`,
        timestampUs: sensStart,
        type: 'TASK_START',
        priority: 60,
        deadlineUs: 450,
        relatedEventIds: [],
        source: 'simulation',
        detail: 'DMA frame acquisition',
      },
      {
        id: sensIpc,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-SENS',
        jobId: `${jobTag}-SENS`,
        timestampUs: sensStart + Math.round(sensDur * 0.7),
        type: 'IPC_SEND',
        priority: 60,
        channelId: 'CH-SENSOR-BUS',
        relatedEventIds: [sensS],
        source: 'simulation',
        detail: 'Published sample frame to Control Loop',
      },
      {
        id: sensE,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-SENS',
        jobId: `${jobTag}-SENS`,
        timestampUs: sensStart + sensDur,
        type: 'TASK_COMPLETE',
        durationUs: sensDur,
        priority: 60,
        deadlineUs: 450,
        relatedEventIds: [sensS, sensIpc],
        source: 'simulation',
        detail: 'Sensor cycle complete',
      }
    );
    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-SENS',
      jobId: `${jobTag}-SENS`,
      startUs: sensStart,
      endUs: sensStart + sensDur,
      state: 'completed',
      label: 'application response interval',
      eventIds: [sensS, sensIpc, sensE],
      source: 'simulation',
    });

    // Control Loop
    const ctrlStart = sensStart + sensDur + 20;
    const ctrlDur = 210 + seededJitter(seed + 3, 20);
    const ctrlS = nextEventId('SIM');
    const ctrlRecv = nextEventId('SIM');
    const ctrlE = nextEventId('SIM');
    events.push(
      {
        id: ctrlS,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId: `${jobTag}-CTRL`,
        timestampUs: ctrlStart,
        type: 'TASK_START',
        priority: 50,
        deadlineUs: 600,
        relatedEventIds: [],
        source: 'simulation',
        detail: 'Control solver dispatched',
      },
      {
        id: ctrlRecv,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId: `${jobTag}-CTRL`,
        timestampUs: ctrlStart + 22,
        type: 'IPC_RECEIVE',
        durationUs: 22,
        priority: 50,
        channelId: 'CH-SENSOR-BUS',
        relatedEventIds: [sensIpc, ctrlS],
        source: 'simulation',
        detail: 'Received sensor frame',
      },
      {
        id: ctrlE,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId: `${jobTag}-CTRL`,
        timestampUs: ctrlStart + ctrlDur,
        type: 'TASK_COMPLETE',
        durationUs: ctrlDur,
        priority: 50,
        deadlineUs: 600,
        relatedEventIds: [ctrlS, ctrlRecv],
        source: 'simulation',
        detail: 'Actuator command committed',
      }
    );
    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-CTRL',
      jobId: `${jobTag}-CTRL`,
      startUs: ctrlStart,
      endUs: ctrlStart + ctrlDur,
      state: 'completed',
      label: 'application response interval',
      eventIds: [ctrlS, ctrlRecv, ctrlE],
      source: 'simulation',
    });

    // IPC Worker
    const ipcStart = ctrlStart + ctrlDur + 15;
    const ipcDur = 140 + seededJitter(seed + 4, 15);
    const ipcS = nextEventId('SIM');
    const ipcE = nextEventId('SIM');
    events.push(
      {
        id: ipcS,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-IPC',
        jobId: `${jobTag}-IPC`,
        timestampUs: ipcStart,
        type: 'TASK_START',
        priority: 35,
        deadlineUs: 800,
        channelId: 'CH-TELEMETRY',
        relatedEventIds: [],
        source: 'simulation',
      },
      {
        id: ipcE,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-IPC',
        jobId: `${jobTag}-IPC`,
        timestampUs: ipcStart + ipcDur,
        type: 'TASK_COMPLETE',
        durationUs: ipcDur,
        priority: 35,
        deadlineUs: 800,
        channelId: 'CH-TELEMETRY',
        relatedEventIds: [ipcS],
        source: 'simulation',
      }
    );
    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-IPC',
      jobId: `${jobTag}-IPC`,
      startUs: ipcStart,
      endUs: ipcStart + ipcDur,
      state: 'completed',
      label: 'application response interval',
      eventIds: [ipcS, ipcE],
      source: 'simulation',
    });

    // Background Logger
    const logStart = ipcStart + ipcDur + 20;
    const logDur = 180 + seededJitter(seed + 5, 20);
    const logS = nextEventId('SIM');
    const logE = nextEventId('SIM');
    events.push(
      {
        id: logS,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-LOG',
        jobId: `${jobTag}-LOG`,
        timestampUs: logStart,
        type: 'TASK_START',
        priority: 15,
        deadlineUs: 1500,
        relatedEventIds: [],
        source: 'simulation',
      },
      {
        id: logE,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-LOG',
        jobId: `${jobTag}-LOG`,
        timestampUs: logStart + logDur,
        type: 'TASK_COMPLETE',
        durationUs: logDur,
        priority: 15,
        deadlineUs: 1500,
        relatedEventIds: [logS],
        source: 'simulation',
      }
    );
    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-LOG',
      jobId: `${jobTag}-LOG`,
      startUs: logStart,
      endUs: logStart + logDur,
      state: 'completed',
      label: 'application response interval',
      eventIds: [logS, logE],
      source: 'simulation',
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

  stepHealthyCycle(options = {}) {
    const baseUs = this.currentCursorUs;
    this.cycleCounter += 1;
    const cycle = this.generateHealthyCycle(baseUs, this.cycleCounter);

    ingestionService.ingestBatch(cycle.events, {
      source: 'simulation',
      sessionId: targetService.demoSessionId,
      targetId: targetService.demoTargetId,
      precomputedIntervals: cycle.intervals,
      silentBroadcast: options.silent === true,
      skipTelemetryBroadcast: true,
      suppressAutoIncident: true,
    });

    this.currentCursorUs = cycle.windowEndUs;
    const simTel = this._computeSimTelemetry(false);
    const snap = telemetryService.setSimulationSnapshot(simTel);

    if (!options.silent) {
      telemetryService.recordAndMaybeBroadcast(env.TELEMETRY_INTERVAL_MS, snap);
    }

    return {
      events: cycle.events,
      intervals: cycle.intervals,
      telemetry: snap,
      window: { startUs: cycle.windowStartUs, endUs: cycle.windowEndUs },
    };
  }

  captureHealthyReferenceTrace(scenario = 'healthy_baseline', configuration = {}) {
    const baseUs = 0;
    const cycle = this.generateHealthyCycle(baseUs, 1);
    const trace = {
      id: nextTraceId(),
      targetId: targetService.demoTargetId,
      sessionId: targetService.demoSessionId,
      scenario,
      configuration,
      source: 'simulation',
      createdAt: new Date().toISOString(),
      affectedTaskId: cycle.affectedTaskId,
      expectedDeadlineUs: cycle.expectedDeadlineUs,
      actualCompletionUs: cycle.actualCompletionUs,
      windowStartUs: cycle.windowStartUs,
      windowEndUs: cycle.windowEndUs,
      events: cycle.events,
      intervals: cycle.intervals,
    };
    return traceRepository.save(trace);
  }

  generateScenario(configInput) {
    const baseUs = this.currentCursorUs;
    const category = configInput.category || 'priority_inversion';
    const sessionId = targetService.demoSessionId;

    if (category === 'priority_inversion') {
      const p = {
        ...DEFAULT_SIMULATION_CONFIG.priorityInversion,
        ...(configInput.priorityInversion || {}),
      };
      return this._genPriorityInversion(baseUs, p, sessionId);
    }
    if (category === 'cpu_overload') {
      const p = {
        ...DEFAULT_SIMULATION_CONFIG.cpuOverload,
        ...(configInput.cpuOverload || {}),
      };
      return this._genCpuOverload(baseUs, p, sessionId);
    }
    if (category === 'ipc_timeout') {
      const p = {
        ...DEFAULT_SIMULATION_CONFIG.ipcTimeout,
        ...(configInput.ipcTimeout || {}),
      };
      return this._genIpcTimeout(baseUs, p, sessionId);
    }
    const p = {
      ...DEFAULT_SIMULATION_CONFIG.executionDelay,
      ...(configInput.executionDelay || {}),
    };
    return this._genExecutionDelay(baseUs, p, sessionId);
  }

  injectFault(configInput, options = {}) {
    const category = configInput.category || 'priority_inversion';
    this.lastFaultState = {
      active: true,
      category,
      injectedAt: new Date().toISOString(),
    };

    if (!options.silentBroadcast && this.onFaultStarted) {
      this.onFaultStarted({
        category,
        source: 'simulation',
        startedAt: this.lastFaultState.injectedAt,
      });
    }

    const scenario = this.generateScenario(configInput);
    const evalRes = evaluateDeadline(
      scenario.expectedDeadlineUs,
      scenario.actualCompletionUs
    );

    let incident = null;
    if (evalRes.violated) {
      const captureEv = {
        id: nextEventId('SIM-CAP'),
        sequenceNumber: this._nextSeq(),
        sessionId: targetService.demoSessionId,
        taskId: scenario.affectedTaskId,
        jobId: scenario.jobId,
        timestampUs: scenario.windowEndUs - 10,
        type: 'INCIDENT_CAPTURED',
        priority: 63,
        relatedEventIds: scenario.events.slice(-3).map((e) => e.id),
        source: 'simulation',
        detail: `Flight recorder froze snapshot (+${evalRes.overrunUs} µs overrun)`,
      };
      scenario.events.push(captureEv);

      const createdRes = incidentService.createIncident({
        sessionId: targetService.demoSessionId,
        targetId: targetService.demoTargetId,
        faultType: category,
        severity: evalRes.severity,
        affectedTaskId: scenario.affectedTaskId,
        affectedJobId: scenario.jobId,
        expectedDeadlineUs: evalRes.expectedDeadlineUs,
        actualCompletionUs: evalRes.actualCompletionUs,
        overrunUs: evalRes.overrunUs,
        source: 'simulation',
        events: scenario.events,
        intervals: scenario.intervals,
        windowStartUs: scenario.windowStartUs,
        windowEndUs: scenario.windowEndUs,
      });
      incident = createdRes.incident;
      if (incident) {
        scenario.events = incident.events;
      }
    }

    ingestionService.ingestBatch(scenario.events, {
      source: 'simulation',
      sessionId: targetService.demoSessionId,
      targetId: targetService.demoTargetId,
      precomputedIntervals: scenario.intervals,
      silentBroadcast: options.silentBroadcast === true,
      skipTelemetryBroadcast: true,
      suppressAutoIncident: true,
    });

    this.currentCursorUs = scenario.windowEndUs;
    const simTel = this._computeSimTelemetry(evalRes.violated, category);
    const snap = telemetryService.setSimulationSnapshot(simTel);

    if (!options.silentBroadcast) {
      telemetryService.recordAndMaybeBroadcast(0, snap);
      if (this.onFaultCompleted) {
        this.onFaultCompleted({
          category,
          violated: evalRes.violated,
          incidentId: incident?.id || null,
          overrunUs: evalRes.overrunUs,
        });
      }
    }

    return {
      scenario,
      incident,
      telemetry: snap,
      violated: evalRes.violated,
    };
  }

  _computeSimTelemetry(faultActive, category = null) {
    const seed = this.cycleCounter + 1;
    const cpuBase = faultActive && category === 'cpu_overload' ? 94 : faultActive ? 68 : 42;
    const cpuUsage = Math.min(99, Math.max(12, cpuBase + seededJitter(seed, 5)));
    const memoryUsage = Math.min(92, Math.max(24, 38 + seededJitter(seed + 7, 3)));
    const avgLat = faultActive
      ? 410 + seededJitter(seed + 11, 25)
      : 165 + seededJitter(seed + 11, 14);
    const maxLat = faultActive
      ? 890 + seededJitter(seed + 13, 45)
      : 265 + seededJitter(seed + 13, 20);
    const ipcLat =
      faultActive && category === 'ipc_timeout'
        ? 720 + seededJitter(seed + 17, 30)
        : 48 + seededJitter(seed + 17, 6);

    return {
      timestamp: new Date().toISOString(),
      cpuUsage,
      memoryUsage,
      activeTasks: targetService.getTasks().length,
      averageLatencyUs: avgLat,
      maximumLatencyUs: maxLat,
      ipcLatencyUs: ipcLat,
    };
  }

  _genPriorityInversion(baseUs, params, sessionId) {
    const events = [];
    const intervals = [];
    const jobId = `J-PI-${this._nextSeq()}`;

    const lowStart = baseUs + 40;
    const lowStartId = nextEventId('SIM');
    const acqId = nextEventId('SIM');
    events.push(
      {
        id: lowStartId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-LOG',
        jobId: `${jobId}-LOW`,
        timestampUs: lowStart,
        type: 'TASK_START',
        priority: params.lowPriority,
        relatedEventIds: [],
        source: 'simulation',
        detail: 'Low-priority logger started critical write',
      },
      {
        id: acqId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-LOG',
        jobId: `${jobId}-LOW`,
        timestampUs: lowStart + 25,
        type: 'MUTEX_ACQUIRE',
        priority: params.lowPriority,
        resourceId: 'MTX-CALIB',
        relatedEventIds: [lowStartId],
        source: 'simulation',
        detail: `Acquired shared calibration mutex MTX-CALIB (protocol: ${params.mutexProtocol || 'none'})`,
      }
    );

    const highStart = lowStart + 80;
    const highStartId = nextEventId('SIM');
    const blockedId = nextEventId('SIM');
    events.push(
      {
        id: highStartId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId,
        timestampUs: highStart,
        type: 'TASK_START',
        priority: params.highPriority,
        deadlineUs: params.deadlineUs,
        relatedEventIds: [],
        source: 'simulation',
        detail: 'High-priority Control Loop dispatched',
      },
      {
        id: blockedId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId,
        timestampUs: highStart + 35,
        type: 'TASK_BLOCKED',
        priority: params.highPriority,
        resourceId: 'MTX-CALIB',
        relatedEventIds: [highStartId, acqId],
        source: 'simulation',
        detail: 'Blocked waiting for MTX-CALIB held by T-LOG',
      }
    );

    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-CTRL',
      jobId,
      startUs: highStart,
      endUs: highStart + 35,
      state: 'running',
      label: 'application execution interval',
      eventIds: [highStartId],
      source: 'simulation',
    });

    // If PTHREAD_PRIO_INHERIT is selected, medium task cannot preempt boosted holder
    const inheritMode = params.mutexProtocol === 'inherit';
    const medDur = inheritMode ? 60 : Math.max(180, params.resourceHoldUs);
    const medStart = inheritMode ? highStart + 220 : highStart + 55;
    const relTs = inheritMode ? highStart + 100 : medStart + medDur + 60;

    if (!inheritMode) {
      const medStartId = nextEventId('SIM');
      const medEndId = nextEventId('SIM');
      events.push(
        {
          id: medStartId,
          sequenceNumber: this._nextSeq(),
          sessionId,
          taskId: 'T-IPC',
          jobId: `${jobId}-MED`,
          timestampUs: medStart,
          type: 'TASK_START',
          priority: params.mediumPriority,
          relatedEventIds: [],
          source: 'simulation',
          detail: 'Medium-priority IPC Worker preempted T-LOG',
        },
        {
          id: medEndId,
          sequenceNumber: this._nextSeq(),
          sessionId,
          taskId: 'T-IPC',
          jobId: `${jobId}-MED`,
          timestampUs: medStart + medDur,
          type: 'TASK_COMPLETE',
          durationUs: medDur,
          priority: params.mediumPriority,
          relatedEventIds: [medStartId],
          source: 'simulation',
          detail: 'Medium-priority burst completed',
        }
      );

      intervals.push(
        {
          id: nextIntervalId(),
          taskId: 'T-LOG',
          startUs: lowStart,
          endUs: medStart,
          state: 'running',
          label: 'application execution interval',
          eventIds: [lowStartId, acqId],
          source: 'simulation',
        },
        {
          id: nextIntervalId(),
          taskId: 'T-LOG',
          startUs: medStart,
          endUs: medStart + medDur,
          state: 'waiting',
          label: 'preempted wait interval',
          eventIds: [acqId],
          source: 'simulation',
        },
        {
          id: nextIntervalId(),
          taskId: 'T-IPC',
          startUs: medStart,
          endUs: medStart + medDur,
          state: 'completed',
          label: 'application response interval',
          eventIds: [medStartId, medEndId],
          source: 'simulation',
        }
      );
    }

    const relId = nextEventId('SIM');
    const lowEndId = nextEventId('SIM');
    events.push(
      {
        id: relId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-LOG',
        jobId: `${jobId}-LOW`,
        timestampUs: relTs,
        type: 'MUTEX_RELEASE',
        priority: params.lowPriority,
        resourceId: 'MTX-CALIB',
        relatedEventIds: [acqId, blockedId],
        source: 'simulation',
        detail: 'Released MTX-CALIB',
      },
      {
        id: lowEndId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-LOG',
        jobId: `${jobId}-LOW`,
        timestampUs: relTs + 30,
        type: 'TASK_COMPLETE',
        durationUs: relTs + 30 - lowStart,
        priority: params.lowPriority,
        relatedEventIds: [lowStartId, relId],
        source: 'simulation',
      }
    );

    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-CTRL',
      jobId,
      startUs: highStart + 35,
      endUs: relTs,
      state: 'blocked',
      label: 'resource wait interval (MTX-CALIB)',
      eventIds: [blockedId, relId],
      source: 'simulation',
    });

    const ctrlFinish = relTs + 195;
    const actualDuration = ctrlFinish - highStart;
    const violId = nextEventId('SIM');
    const ctrlEndId = nextEventId('SIM');

    if (actualDuration > params.deadlineUs) {
      events.push({
        id: violId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId,
        timestampUs: highStart + params.deadlineUs,
        type: 'DEADLINE_VIOLATION',
        durationUs: actualDuration,
        priority: params.highPriority,
        deadlineUs: params.deadlineUs,
        resourceId: 'MTX-CALIB',
        relatedEventIds: [highStartId, blockedId, relId],
        source: 'simulation',
        detail: `Control Loop missed ${params.deadlineUs} µs deadline by +${
          actualDuration - params.deadlineUs
        } µs`,
      });
    }

    events.push({
      id: ctrlEndId,
      sequenceNumber: this._nextSeq(),
      sessionId,
      taskId: 'T-CTRL',
      jobId,
      timestampUs: ctrlFinish,
      type: 'TASK_COMPLETE',
      durationUs: actualDuration,
      priority: params.highPriority,
      deadlineUs: params.deadlineUs,
      relatedEventIds: [highStartId, blockedId, ...(actualDuration > params.deadlineUs ? [violId] : [])],
      source: 'simulation',
    });

    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-CTRL',
      jobId,
      startUs: relTs,
      endUs: ctrlFinish,
      state: actualDuration > params.deadlineUs ? 'deadline_violation' : 'completed',
      label: 'application response interval',
      eventIds: [violId, ctrlEndId],
      source: 'simulation',
    });

    return {
      jobId,
      events,
      intervals,
      affectedTaskId: 'T-CTRL',
      expectedDeadlineUs: params.deadlineUs,
      actualCompletionUs: actualDuration,
      windowStartUs: baseUs,
      windowEndUs: Math.max(baseUs + 1000, ctrlFinish + 80),
    };
  }

  _genCpuOverload(baseUs, params, sessionId) {
    const events = [];
    const intervals = [];
    const jobId = `J-CPU-${this._nextSeq()}`;
    const taskPool = ['T-WDOG', 'T-SENS', 'T-IPC', 'T-LOG', 'T-SENS'];
    let cursor = baseUs + 30;
    const sliceEach = Math.round(
      params.workloadDurationUs / Math.max(2, params.competingTasks)
    );

    for (let i = 0; i < params.competingTasks; i += 1) {
      const tid = taskPool[i % taskPool.length];
      const sId = nextEventId('SIM');
      const eId = nextEventId('SIM');
      const dur = sliceEach + (i % 2 === 0 ? 25 : -10);
      events.push(
        {
          id: sId,
          sequenceNumber: this._nextSeq(),
          sessionId,
          taskId: tid,
          jobId: `${jobId}-C${i}`,
          timestampUs: cursor,
          type: 'TASK_START',
          priority: Math.max(1, 55 - i * 5),
          relatedEventIds: [],
          source: 'simulation',
          detail: `Competing burst #${i + 1} (${params.cpuUtilizationPct}% target load)`,
        },
        {
          id: eId,
          sequenceNumber: this._nextSeq(),
          sessionId,
          taskId: tid,
          jobId: `${jobId}-C${i}`,
          timestampUs: cursor + dur,
          type: 'TASK_COMPLETE',
          durationUs: dur,
          priority: Math.max(1, 55 - i * 5),
          relatedEventIds: [sId],
          source: 'simulation',
        }
      );
      intervals.push({
        id: nextIntervalId(),
        taskId: tid,
        startUs: cursor,
        endUs: cursor + dur,
        state: 'completed',
        label: 'application response interval',
        eventIds: [sId, eId],
        source: 'simulation',
      });
      cursor += dur + 12;
    }

    const ctrlReady = baseUs + 80;
    const ctrlRunStart = cursor;
    const ctrlDur = 230;
    const ctrlFinish = ctrlRunStart + ctrlDur;
    const totalLatency = ctrlFinish - ctrlReady;

    const waitId = nextEventId('SIM');
    const startId = nextEventId('SIM');
    const violId = nextEventId('SIM');
    const endId = nextEventId('SIM');

    events.push(
      {
        id: waitId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId,
        timestampUs: ctrlReady,
        type: 'TASK_BLOCKED',
        priority: 50,
        deadlineUs: params.targetDeadlineUs,
        relatedEventIds: [],
        source: 'simulation',
        detail: 'Ready-queue contention under CPU load',
      },
      {
        id: startId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId,
        timestampUs: ctrlRunStart,
        type: 'TASK_START',
        priority: 50,
        deadlineUs: params.targetDeadlineUs,
        relatedEventIds: [waitId],
        source: 'simulation',
      }
    );

    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-CTRL',
      jobId,
      startUs: ctrlReady,
      endUs: ctrlRunStart,
      state: 'waiting',
      label: 'ready-queue wait interval',
      eventIds: [waitId],
      source: 'simulation',
    });

    if (totalLatency > params.targetDeadlineUs) {
      events.push({
        id: violId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: 'T-CTRL',
        jobId,
        timestampUs: ctrlReady + params.targetDeadlineUs,
        type: 'DEADLINE_VIOLATION',
        durationUs: totalLatency,
        priority: 50,
        deadlineUs: params.targetDeadlineUs,
        relatedEventIds: [waitId, startId],
        source: 'simulation',
        detail: `Control Loop delayed ${ctrlRunStart - ctrlReady} µs before dispatch`,
      });
    }

    events.push({
      id: endId,
      sequenceNumber: this._nextSeq(),
      sessionId,
      taskId: 'T-CTRL',
      jobId,
      timestampUs: ctrlFinish,
      type: 'TASK_COMPLETE',
      durationUs: totalLatency,
      priority: 50,
      deadlineUs: params.targetDeadlineUs,
      relatedEventIds: [startId, ...(totalLatency > params.targetDeadlineUs ? [violId] : [])],
      source: 'simulation',
    });

    intervals.push({
      id: nextIntervalId(),
      taskId: 'T-CTRL',
      jobId,
      startUs: ctrlRunStart,
      endUs: ctrlFinish,
      state: totalLatency > params.targetDeadlineUs ? 'deadline_violation' : 'completed',
      label: 'application response interval',
      eventIds: [startId, endId],
      source: 'simulation',
    });

    return {
      jobId,
      events,
      intervals,
      affectedTaskId: 'T-CTRL',
      expectedDeadlineUs: params.targetDeadlineUs,
      actualCompletionUs: totalLatency,
      windowStartUs: baseUs,
      windowEndUs: Math.max(baseUs + 1000, ctrlFinish + 80),
    };
  }

  _genIpcTimeout(baseUs, params, sessionId) {
    const events = [];
    const intervals = [];
    const jobId = `J-IPC-${this._nextSeq()}`;
    const sendStart = baseUs + 60;

    const sId = nextEventId('SIM');
    const sendId = nextEventId('SIM');
    const blkId = nextEventId('SIM');

    events.push(
      {
        id: sId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: params.senderTaskId,
        jobId,
        timestampUs: sendStart,
        type: 'TASK_START',
        priority: 50,
        deadlineUs: params.timeoutThresholdUs,
        relatedEventIds: [],
        source: 'simulation',
      },
      {
        id: sendId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: params.senderTaskId,
        jobId,
        timestampUs: sendStart + 40,
        type: 'IPC_SEND',
        priority: 50,
        channelId: 'CH-QNX-SYNC',
        relatedEventIds: [sId],
        source: 'simulation',
        detail: `MsgSend to ${params.receiverTaskId} on CH-QNX-SYNC`,
      },
      {
        id: blkId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: params.senderTaskId,
        jobId,
        timestampUs: sendStart + 45,
        type: 'TASK_BLOCKED',
        priority: 50,
        channelId: 'CH-QNX-SYNC',
        relatedEventIds: [sendId],
        source: 'simulation',
        detail: 'REPLY-blocked awaiting server MsgReply',
      }
    );

    const recvTs = sendStart + 40 + params.simulatedDelayUs;
    const recvSId = nextEventId('SIM');
    const recvId = nextEventId('SIM');
    events.push(
      {
        id: recvSId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: params.receiverTaskId,
        jobId: `${jobId}-SRV`,
        timestampUs: sendStart + 180,
        type: 'TASK_START',
        priority: 35,
        channelId: 'CH-QNX-SYNC',
        relatedEventIds: [sendId],
        source: 'simulation',
      },
      {
        id: recvId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: params.receiverTaskId,
        jobId: `${jobId}-SRV`,
        timestampUs: recvTs,
        type: 'IPC_RECEIVE',
        durationUs: params.simulatedDelayUs,
        priority: 35,
        channelId: 'CH-QNX-SYNC',
        relatedEventIds: [sendId, recvSId],
        source: 'simulation',
        detail: `Delayed reply after ${params.simulatedDelayUs} µs (expected ${params.expectedResponseUs} µs)`,
      }
    );

    intervals.push(
      {
        id: nextIntervalId(),
        taskId: params.senderTaskId,
        jobId,
        startUs: sendStart,
        endUs: sendStart + 45,
        state: 'running',
        label: 'application execution interval',
        eventIds: [sId, sendId],
        source: 'simulation',
      },
      {
        id: nextIntervalId(),
        taskId: params.receiverTaskId,
        startUs: sendStart + 180,
        endUs: recvTs,
        state: 'waiting',
        label: 'ipc server processing interval',
        eventIds: [recvSId, recvId],
        source: 'simulation',
      },
      {
        id: nextIntervalId(),
        taskId: params.senderTaskId,
        jobId,
        startUs: sendStart + 45,
        endUs: recvTs,
        state: 'blocked',
        label: 'ipc wait interval (CH-QNX-SYNC)',
        eventIds: [blkId, recvId],
        source: 'simulation',
      }
    );

    const totalDur = recvTs + 55 - sendStart;
    const violId = nextEventId('SIM');
    const endId = nextEventId('SIM');

    if (totalDur > params.timeoutThresholdUs) {
      events.push({
        id: violId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: params.senderTaskId,
        jobId,
        timestampUs: sendStart + params.timeoutThresholdUs,
        type: 'DEADLINE_VIOLATION',
        durationUs: totalDur,
        priority: 50,
        deadlineUs: params.timeoutThresholdUs,
        channelId: 'CH-QNX-SYNC',
        relatedEventIds: [sendId, blkId, recvId],
        source: 'simulation',
        detail: `IPC round-trip exceeded ${params.timeoutThresholdUs} µs timeout`,
      });
    }

    events.push({
      id: endId,
      sequenceNumber: this._nextSeq(),
      sessionId,
      taskId: params.senderTaskId,
      jobId,
      timestampUs: recvTs + 55,
      type: 'TASK_COMPLETE',
      durationUs: totalDur,
      priority: 50,
      deadlineUs: params.timeoutThresholdUs,
      relatedEventIds: [sId, ...(totalDur > params.timeoutThresholdUs ? [violId] : [])],
      source: 'simulation',
    });

    intervals.push({
      id: nextIntervalId(),
      taskId: params.senderTaskId,
      jobId,
      startUs: recvTs,
      endUs: recvTs + 55,
      state: totalDur > params.timeoutThresholdUs ? 'deadline_violation' : 'completed',
      label: 'application response interval',
      eventIds: [endId],
      source: 'simulation',
    });

    return {
      jobId,
      events,
      intervals,
      affectedTaskId: params.senderTaskId,
      expectedDeadlineUs: params.timeoutThresholdUs,
      actualCompletionUs: totalDur,
      windowStartUs: baseUs,
      windowEndUs: Math.max(baseUs + 1000, recvTs + 120),
    };
  }

  _genExecutionDelay(baseUs, params, sessionId) {
    const events = [];
    const intervals = [];
    const jobId = `J-DEL-${this._nextSeq()}`;
    const startTs = baseUs + 80;
    const totalDur = params.expectedDurationUs + params.additionalDelayUs;
    const endTs = startTs + totalDur;

    const sId = nextEventId('SIM');
    const violId = nextEventId('SIM');
    const eId = nextEventId('SIM');

    events.push({
      id: sId,
      sequenceNumber: this._nextSeq(),
      sessionId,
      taskId: params.targetTaskId,
      jobId,
      timestampUs: startTs,
      type: 'TASK_START',
      priority: 50,
      deadlineUs: params.deadlineUs,
      relatedEventIds: [],
      source: 'simulation',
      detail: `Execution started (WCET budget ${params.expectedDurationUs} µs)`,
    });

    if (totalDur > params.deadlineUs) {
      events.push({
        id: violId,
        sequenceNumber: this._nextSeq(),
        sessionId,
        taskId: params.targetTaskId,
        jobId,
        timestampUs: startTs + params.deadlineUs,
        type: 'DEADLINE_VIOLATION',
        durationUs: totalDur,
        priority: 50,
        deadlineUs: params.deadlineUs,
        relatedEventIds: [sId],
        source: 'simulation',
        detail: `Execution overrun +${totalDur - params.deadlineUs} µs beyond deadline`,
      });
    }

    events.push({
      id: eId,
      sequenceNumber: this._nextSeq(),
      sessionId,
      taskId: params.targetTaskId,
      jobId,
      timestampUs: endTs,
      type: 'TASK_COMPLETE',
      durationUs: totalDur,
      priority: 50,
      deadlineUs: params.deadlineUs,
      relatedEventIds: [sId, ...(totalDur > params.deadlineUs ? [violId] : [])],
      source: 'simulation',
      detail: `Completed with +${params.additionalDelayUs} µs processing delay`,
    });

    intervals.push({
      id: nextIntervalId(),
      taskId: params.targetTaskId,
      jobId,
      startUs: startTs,
      endUs: startTs + Math.min(totalDur, params.deadlineUs),
      state: 'running',
      label: 'application execution interval',
      eventIds: [sId],
      source: 'simulation',
    });

    if (totalDur > params.deadlineUs) {
      intervals.push({
        id: nextIntervalId(),
        taskId: params.targetTaskId,
        jobId,
        startUs: startTs + params.deadlineUs,
        endUs: endTs,
        state: 'deadline_violation',
        label: 'post-deadline overrun interval',
        eventIds: [violId, eId],
        source: 'simulation',
      });
    }

    return {
      jobId,
      events,
      intervals,
      affectedTaskId: params.targetTaskId,
      expectedDeadlineUs: params.deadlineUs,
      actualCompletionUs: totalDur,
      windowStartUs: baseUs,
      windowEndUs: Math.max(baseUs + 1000, endTs + 80),
    };
  }
}

export const simulationService = new SimulationService();
