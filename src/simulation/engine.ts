import type {
  ExecutionEvent,
  ExecutionInterval,
  FaultCategory,
  FaultScenarioConfig,
  Incident,
  Task,
  Telemetry,
} from '../types';
import { CircularBuffer } from './circularBuffer';
import { evaluateDeadline } from './deadlineDetector';
import { analyzeIncidentEvidence } from './analysisEngine';
import {
  DEFAULT_TASKS,
  generateCpuOverloadScenario,
  generateExecutionDelayScenario,
  generateHealthyCycle,
  generateIpcTimeoutScenario,
  generatePriorityInversionScenario,
  seededJitter,
  type ScenarioOutput,
} from './scenarios';

export class SimulationEngine {
  public readonly eventBuffer = new CircularBuffer<ExecutionEvent>(320);
  public readonly intervalBuffer = new CircularBuffer<ExecutionInterval>(180);
  private cycleCounter = 0;
  private incidentCounter = 1;
  private deadlineMissCount = 0;
  private currentCursorUs = 0;
  private tasks: Task[] = DEFAULT_TASKS.map((t) => ({ ...t }));

  constructor() {
    this.seedInitialHealthyWindow();
  }

  public seedInitialHealthyWindow(): void {
    this.eventBuffer.clear();
    this.intervalBuffer.clear();
    this.cycleCounter = 0;
    this.currentCursorUs = 0;
    this.deadlineMissCount = 0;

    for (let i = 0; i < 3; i++) {
      const cycle = generateHealthyCycle(i * 1000, i + 1);
      this.eventBuffer.pushMany(cycle.events);
      this.intervalBuffer.pushMany(cycle.intervals);
      this.cycleCounter += 1;
      this.currentCursorUs = (i + 1) * 1000;
    }
  }

  public getTasks(): Task[] {
    return this.tasks.map((t) => ({ ...t }));
  }

  public getCurrentWindow(): { startUs: number; endUs: number } {
    const endUs = Math.max(1000, this.currentCursorUs);
    const startUs = Math.max(0, endUs - 1000);
    return { startUs, endUs };
  }

  public stepHealthyCycle(): {
    events: ExecutionEvent[];
    intervals: ExecutionInterval[];
    telemetry: Telemetry;
    window: { startUs: number; endUs: number };
  } {
    const baseUs = this.currentCursorUs;
    this.cycleCounter += 1;
    const cycle = generateHealthyCycle(baseUs, this.cycleCounter);

    this.eventBuffer.pushMany(cycle.events);
    this.intervalBuffer.pushMany(cycle.intervals);
    this.currentCursorUs = cycle.windowEndUs;

    const telemetry = this.computeTelemetry(false);
    return {
      events: this.eventBuffer.toArray(),
      intervals: this.intervalBuffer.toArray(),
      telemetry,
      window: { startUs: cycle.windowStartUs, endUs: cycle.windowEndUs },
    };
  }

  public injectFault(config: FaultScenarioConfig): {
    scenario: ScenarioOutput;
    incident: Incident | null;
    events: ExecutionEvent[];
    intervals: ExecutionInterval[];
    telemetry: Telemetry;
  } {
    const baseUs = this.currentCursorUs;
    let scenario: ScenarioOutput;

    switch (config.category) {
      case 'priority_inversion':
        scenario = generatePriorityInversionScenario(baseUs, config.priorityInversion);
        break;
      case 'cpu_overload':
        scenario = generateCpuOverloadScenario(baseUs, config.cpuOverload);
        break;
      case 'ipc_timeout':
        scenario = generateIpcTimeoutScenario(baseUs, config.ipcTimeout);
        break;
      case 'execution_delay':
        scenario = generateExecutionDelayScenario(baseUs, config.executionDelay);
        break;
    }

    const evaluation = evaluateDeadline(
      scenario.expectedDeadlineUs,
      scenario.actualCompletionUs
    );

    let capturedIncident: Incident | null = null;

    if (evaluation.violated) {
      this.deadlineMissCount += 1;
      const incidentId = `TV-${String(this.incidentCounter).padStart(4, '0')}`;
      this.incidentCounter += 1;

      const captureEvent: ExecutionEvent = {
        id: `EVT-CAP-${incidentId}`,
        taskId: scenario.affectedTaskId,
        timestampUs: scenario.windowEndUs - 10,
        type: 'INCIDENT_CAPTURED',
        priority: 63,
        incidentId,
        relatedEventIds: scenario.events.map((e) => e.id).slice(-3),
        source: 'demo',
        detail: `Flight recorder froze snapshot ${incidentId} (+${evaluation.overrunUs} µs overrun)`,
      };

      scenario.events.push(captureEvent);

      const taggedEvents = scenario.events.map((e) => ({
        ...e,
        incidentId,
      }));

      const analysis = analyzeIncidentEvidence(
        taggedEvents,
        scenario.intervals,
        this.tasks,
        config.category
      );

      capturedIncident = {
        id: incidentId,
        capturedAt: new Date().toISOString(),
        faultType: config.category,
        severity: evaluation.severity,
        affectedTaskId: scenario.affectedTaskId,
        expectedDeadlineUs: evaluation.expectedDeadlineUs,
        actualCompletionUs: evaluation.actualCompletionUs,
        overrunUs: evaluation.overrunUs,
        events: taggedEvents,
        intervals: scenario.intervals,
        suspectedCause: analysis.suspectedCause,
        observedFacts: analysis.observedFacts,
        recommendedSteps: analysis.recommendedSteps,
        supportingEventIds: analysis.supportingEventIds,
        investigationStatus: 'open',
        notes: '',
        source: 'demo',
        windowStartUs: scenario.windowStartUs,
        windowEndUs: scenario.windowEndUs,
      };

      this.eventBuffer.pushMany(taggedEvents);
    } else {
      this.eventBuffer.pushMany(scenario.events);
    }

    this.intervalBuffer.pushMany(scenario.intervals);
    this.currentCursorUs = scenario.windowEndUs;

    const telemetry = this.computeTelemetry(evaluation.violated, config.category);

    return {
      scenario,
      incident: capturedIncident,
      events: this.eventBuffer.toArray(),
      intervals: this.intervalBuffer.toArray(),
      telemetry,
    };
  }

  public createSeedIncident(): Incident {
    const config: FaultScenarioConfig = {
      category: 'priority_inversion',
      priorityInversion: {
        highPriority: 60,
        mediumPriority: 35,
        lowPriority: 15,
        resourceHoldUs: 460,
        deadlineUs: 600,
      },
      cpuOverload: {
        competingTasks: 5,
        cpuUtilizationPct: 95,
        workloadDurationUs: 860,
        targetDeadlineUs: 600,
      },
      ipcTimeout: {
        senderTaskId: 'T-CTRL',
        receiverTaskId: 'T-IPC',
        expectedResponseUs: 200,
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
    const scenario = generatePriorityInversionScenario(10000, config.priorityInversion);
    const incidentId = `TV-${String(this.incidentCounter).padStart(4, '0')}`;
    this.incidentCounter += 1;
    const evaluation = evaluateDeadline(
      scenario.expectedDeadlineUs,
      scenario.actualCompletionUs
    );
    const taggedEvents = scenario.events.map((e) => ({ ...e, incidentId }));
    const analysis = analyzeIncidentEvidence(
      taggedEvents,
      scenario.intervals,
      this.tasks,
      'priority_inversion'
    );

    return {
      id: incidentId,
      capturedAt: new Date(Date.now() - 1000 * 60 * 14).toISOString(),
      faultType: 'priority_inversion',
      severity: evaluation.severity,
      affectedTaskId: scenario.affectedTaskId,
      expectedDeadlineUs: evaluation.expectedDeadlineUs,
      actualCompletionUs: evaluation.actualCompletionUs,
      overrunUs: evaluation.overrunUs,
      events: taggedEvents,
      intervals: scenario.intervals,
      suspectedCause: analysis.suspectedCause,
      observedFacts: analysis.observedFacts,
      recommendedSteps: analysis.recommendedSteps,
      supportingEventIds: analysis.supportingEventIds,
      investigationStatus: 'open',
      notes: 'Initial baseline anomaly captured during startup verification.',
      source: 'demo',
      windowStartUs: scenario.windowStartUs,
      windowEndUs: scenario.windowEndUs,
    };
  }

  public computeTelemetry(faultActive: boolean, category?: FaultCategory): Telemetry {
    const seed = this.cycleCounter + 1;
    const cpuBase = faultActive && category === 'cpu_overload' ? 94 : faultActive ? 68 : 42;
    const cpuUsage = Math.min(99, Math.max(12, cpuBase + seededJitter(seed, 5)));
    const memoryUsage = Math.min(92, Math.max(24, 38 + seededJitter(seed + 7, 3)));
    const avgLat = faultActive ? 410 + seededJitter(seed + 11, 25) : 165 + seededJitter(seed + 11, 14);
    const maxLat = faultActive ? 890 + seededJitter(seed + 13, 45) : 265 + seededJitter(seed + 13, 20);
    const ipcLat =
      faultActive && category === 'ipc_timeout'
        ? 720 + seededJitter(seed + 17, 30)
        : 48 + seededJitter(seed + 17, 6);

    return {
      timestamp: new Date().toISOString(),
      cpuUsage,
      memoryUsage,
      activeTasks: this.tasks.length,
      averageLatencyUs: avgLat,
      maximumLatencyUs: maxLat,
      ipcLatencyUs: ipcLat,
      deadlineMisses: this.deadlineMissCount,
      bufferUsage: this.eventBuffer.fillPercentage(),
    };
  }
}

export const sharedSimulationEngine = new SimulationEngine();
