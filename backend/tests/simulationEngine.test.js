import { afterAll, beforeEach, describe, expect, it } from '@jest/globals';
import { closeDatabase, initDatabase } from '../src/config/database.js';
import {
  DEFAULT_SIMULATION_CONFIG,
  simulationService,
} from '../src/services/simulationService.js';
import { targetService } from '../src/services/targetService.js';
import { incidentService } from '../src/services/incidentService.js';

describe('SimulationService', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    initDatabase(':memory:');
    incidentService.syncCountersFromDb();
    targetService.setMode('demo');
    simulationService.resetSimulation();
  });

  afterAll(() => {
    simulationService.stopLoop();
    closeDatabase();
  });

  it('generates healthy cycle with source=simulation and zero deadline violations', () => {
    const cycle = simulationService.generateHealthyCycle(0, 1);
    expect(cycle.events.length).toBeGreaterThan(5);
    expect(cycle.events.every((e) => e.source === 'simulation')).toBe(true);
    expect(cycle.events.some((e) => e.type === 'DEADLINE_VIOLATION')).toBe(false);
  });

  it('generates priority inversion scenario and creates incident', () => {
    const res = simulationService.injectFault(
      {
        category: 'priority_inversion',
        priorityInversion: DEFAULT_SIMULATION_CONFIG.priorityInversion,
      },
      { silentBroadcast: true }
    );
    expect(res.violated).toBe(true);
    expect(res.incident).not.toBeNull();
    expect(res.incident.source).toBe('simulation');
    expect(res.scenario.events.some((e) => e.type === 'MUTEX_ACQUIRE')).toBe(true);
    expect(res.scenario.events.some((e) => e.type === 'TASK_BLOCKED')).toBe(true);
  });

  it('avoids priority inversion violation when mutexProtocol is inherit', () => {
    const res = simulationService.injectFault(
      {
        category: 'priority_inversion',
        priorityInversion: {
          ...DEFAULT_SIMULATION_CONFIG.priorityInversion,
          mutexProtocol: 'inherit',
        },
      },
      { silentBroadcast: true }
    );
    expect(res.violated).toBe(false);
    expect(res.incident).toBeNull();
  });

  it('generates cpu overload scenario events', () => {
    const res = simulationService.injectFault(
      {
        category: 'cpu_overload',
        cpuOverload: DEFAULT_SIMULATION_CONFIG.cpuOverload,
      },
      { silentBroadcast: true }
    );
    expect(res.violated).toBe(true);
    expect(res.scenario.events.filter((e) => e.type === 'TASK_START').length).toBeGreaterThanOrEqual(5);
  });

  it('generates ipc timeout scenario events', () => {
    const res = simulationService.injectFault(
      {
        category: 'ipc_timeout',
        ipcTimeout: DEFAULT_SIMULATION_CONFIG.ipcTimeout,
      },
      { silentBroadcast: true }
    );
    expect(res.violated).toBe(true);
    expect(res.scenario.events.some((e) => e.type === 'IPC_SEND')).toBe(true);
    expect(res.scenario.events.some((e) => e.type === 'IPC_RECEIVE')).toBe(true);
  });

  it('generates execution delay scenario events', () => {
    const res = simulationService.injectFault(
      {
        category: 'execution_delay',
        executionDelay: DEFAULT_SIMULATION_CONFIG.executionDelay,
      },
      { silentBroadcast: true }
    );
    expect(res.violated).toBe(true);
    expect(res.scenario.events.some((e) => e.type === 'DEADLINE_VIOLATION')).toBe(true);
  });
});
