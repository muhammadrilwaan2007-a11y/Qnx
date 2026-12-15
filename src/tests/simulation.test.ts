import { describe, expect, it } from 'vitest';
import { CircularBuffer } from '../simulation/circularBuffer';
import { evaluateDeadline } from '../simulation/deadlineDetector';
import {
  DEFAULT_SCENARIO_CONFIG,
  generateCpuOverloadScenario,
  generateExecutionDelayScenario,
  generateHealthyCycle,
  generateIpcTimeoutScenario,
  generatePriorityInversionScenario,
} from '../simulation/scenarios';
import { SimulationEngine } from '../simulation/engine';

describe('CircularBuffer', () => {
  it('maintains fixed capacity and overwrites oldest items', () => {
    const buf = new CircularBuffer<number>(3);
    buf.pushMany([1, 2, 3, 4, 5]);
    expect(buf.size()).toBe(3);
    expect(buf.toArray()).toEqual([3, 4, 5]);
    expect(buf.fillPercentage()).toBe(100);
  });

  it('clears all items cleanly', () => {
    const buf = new CircularBuffer<string>(4);
    buf.push('a');
    buf.push('b');
    buf.clear();
    expect(buf.size()).toBe(0);
    expect(buf.toArray()).toEqual([]);
  });
});

describe('DeadlineDetector', () => {
  it('flags violation and computes overrun when completion exceeds deadline', () => {
    const res = evaluateDeadline(600, 940);
    expect(res.violated).toBe(true);
    expect(res.overrunUs).toBe(340);
    expect(res.severity).toBe('critical');
  });

  it('passes when completion is within deadline', () => {
    const res = evaluateDeadline(600, 420);
    expect(res.violated).toBe(false);
    expect(res.overrunUs).toBe(0);
  });
});

describe('Scenario Generators & SimulationEngine', () => {
  it('generates healthy cycle without deadline violations', () => {
    const cycle = generateHealthyCycle(0, 1);
    expect(cycle.events.length).toBeGreaterThan(5);
    expect(cycle.events.some((e) => e.type === 'DEADLINE_VIOLATION')).toBe(false);
  });

  it('generates distinct events for each fault scenario', () => {
    const pi = generatePriorityInversionScenario(1000, DEFAULT_SCENARIO_CONFIG.priorityInversion);
    const cpu = generateCpuOverloadScenario(2000, DEFAULT_SCENARIO_CONFIG.cpuOverload);
    const ipc = generateIpcTimeoutScenario(3000, DEFAULT_SCENARIO_CONFIG.ipcTimeout);
    const del = generateExecutionDelayScenario(4000, DEFAULT_SCENARIO_CONFIG.executionDelay);

    expect(pi.events.some((e) => e.type === 'MUTEX_ACQUIRE')).toBe(true);
    expect(cpu.events.filter((e) => e.type === 'TASK_START').length).toBeGreaterThanOrEqual(5);
    expect(ipc.events.some((e) => e.type === 'IPC_SEND')).toBe(true);
    expect(del.events.some((e) => e.type === 'DEADLINE_VIOLATION')).toBe(true);
  });

  it('captures an incident snapshot when a fault violates deadline', () => {
    const engine = new SimulationEngine();
    const result = engine.injectFault(DEFAULT_SCENARIO_CONFIG);
    expect(result.incident).not.toBeNull();
    expect(result.incident?.overrunUs).toBeGreaterThan(0);
    expect(result.incident?.events.length).toBeGreaterThan(0);
    expect(result.incident?.supportingEventIds.length).toBeGreaterThan(0);
  });
});
