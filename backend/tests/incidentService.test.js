import { afterAll, beforeEach, describe, expect, it } from '@jest/globals';
import { closeDatabase, initDatabase } from '../src/config/database.js';
import { incidentService } from '../src/services/incidentService.js';

describe('IncidentService & SQLite Persistence', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    initDatabase(':memory:');
    incidentService.syncCountersFromDb();
  });

  afterAll(() => {
    closeDatabase();
  });

  it('creates and persists an incident with events in SQLite', () => {
    const { incident, created } = incidentService.createIncident({
      sessionId: 'SES-TEST-1',
      targetId: 'QNX-TEST-1',
      faultType: 'execution_delay',
      affectedTaskId: 'T-CTRL',
      affectedJobId: 'J-101',
      expectedDeadlineUs: 600,
      actualCompletionUs: 820,
      source: 'simulation',
      events: [
        {
          id: 'E-1',
          taskId: 'T-CTRL',
          timestampUs: 100,
          type: 'TASK_START',
          priority: 50,
          source: 'simulation',
        },
        {
          id: 'E-2',
          taskId: 'T-CTRL',
          timestampUs: 920,
          type: 'TASK_COMPLETE',
          durationUs: 820,
          priority: 50,
          source: 'simulation',
        },
      ],
    });

    expect(created).toBe(true);
    expect(incident.id).toMatch(/^TV-\d{4}$/);
    expect(incident.overrunUs).toBe(220);

    const fetched = incidentService.getIncident(incident.id);
    expect(fetched).not.toBeNull();
    expect(fetched.affectedTaskId).toBe('T-CTRL');

    const storedEvents = incidentService.getIncidentEvents(incident.id);
    expect(storedEvents).toHaveLength(2);
  });

  it('prevents duplicate incident creation for the same job', () => {
    const payload = {
      sessionId: 'SES-DUP',
      targetId: 'QNX-DUP',
      faultType: 'ipc_timeout',
      affectedTaskId: 'T-CTRL',
      affectedJobId: 'J-DUP-1',
      expectedDeadlineUs: 500,
      actualCompletionUs: 750,
      source: 'qnx',
      events: [
        {
          id: 'ED-1',
          taskId: 'T-CTRL',
          timestampUs: 10,
          type: 'IPC_SEND',
          priority: 50,
          channelId: 'CH-1',
          source: 'qnx',
        },
      ],
    };

    const first = incidentService.createIncident(payload);
    const second = incidentService.createIncident(payload);

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.incident.id).toBe(first.incident.id);
  });

  it('updates investigation notes and status and protects QNX incidents from deletion', () => {
    const { incident } = incidentService.createIncident({
      sessionId: 'SES-UPD',
      targetId: 'QNX-UPD',
      faultType: 'priority_inversion',
      affectedTaskId: 'T-CTRL',
      affectedJobId: 'J-UPD-1',
      expectedDeadlineUs: 600,
      actualCompletionUs: 900,
      source: 'qnx',
      events: [
        {
          id: 'EU-1',
          taskId: 'T-CTRL',
          timestampUs: 50,
          type: 'TASK_START',
          priority: 60,
          source: 'qnx',
        },
      ],
    });

    const updated = incidentService.updateIncident(incident.id, {
      notes: 'Verified mutex contention on MTX-CALIB',
      investigationStatus: 'reviewed',
    });

    expect(updated.notes).toBe('Verified mutex contention on MTX-CALIB');
    expect(updated.investigationStatus).toBe('reviewed');

    const delAttempt = incidentService.deleteIncident(incident.id);
    expect(delAttempt.deleted).toBe(false);
    expect(delAttempt.forbidden).toBe(true);
  });
});
