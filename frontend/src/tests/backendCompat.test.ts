import { describe, expect, it } from 'vitest';
import {
  ExecutionEventSchema,
  IncidentSchema,
  SystemStatusSchema,
  TelemetrySchema,
} from '../types/schemas';
import { isLiveQnxSource } from '../types';
import { LIVE_EMPTY_TELEMETRY, useTelemetryStore } from '../stores/telemetryStore';
import { useSystemStore } from '../stores/systemStore';

describe('Backend & Native QNX Schema Compatibility', () => {
  it('accepts nullable cpuUsage/memoryUsage in Live QNX telemetry without fabricated values', () => {
    const parsed = TelemetrySchema.parse({
      timestamp: '2026-12-15T10:00:00.000Z',
      source: 'qnx',
      cpuUsage: null,
      memoryUsage: null,
      cpuAvailable: false,
      memoryAvailable: false,
      activeTasks: 4,
      averageLatencyUs: 190,
      maximumLatencyUs: 310,
      ipcLatencyUs: 45,
      deadlineMisses: 0,
      bufferUsage: 12,
      targetConnected: true,
    });
    expect(parsed.cpuUsage).toBeNull();
    expect(parsed.memoryUsage).toBeNull();
    expect(parsed.cpuAvailable).toBe(false);
  });

  it('distinguishes backendOnline vs targetConnected in SystemStatus', () => {
    const status = SystemStatusSchema.parse({
      connected: false,
      backendOnline: true,
      targetConnected: false,
      targetId: 'UNCONNECTED-TARGET',
      osVersion: 'QNX Neutrino 8.0.0 (awaiting target)',
      recordingState: 'stopped',
      mode: 'live',
      lastHeartbeat: null,
    });
    expect(status.backendOnline).toBe(true);
    expect(status.targetConnected).toBe(false);
    expect(status.connected).toBe(false);
  });

  it('accepts QNX native event types and null optional fields', () => {
    const evt = ExecutionEventSchema.parse({
      id: 'EVT-QNX-1',
      sequenceNumber: 14,
      sessionId: 'SES-1',
      taskId: 'TSK-CTRL',
      jobId: 'J14',
      timestampUs: 4520,
      type: 'IPC_TIMEOUT',
      nativeType: 'IPC_TIMEOUT',
      durationUs: null,
      priority: 60,
      deadlineUs: 400,
      resourceId: null,
      channelId: 'CH-SYNC',
      relatedEventIds: ['EVT-QNX-12'],
      source: 'qnx',
      detail: 'TimerTimeout expired',
    });
    expect(evt.source).toBe('qnx');
    expect(evt.durationUs).toBeUndefined();
    expect(evt.resourceId).toBeUndefined();
  });

  it('accepts incidents with simulation/qnx sources and unfinished timeout values', () => {
    const inc = IncidentSchema.parse({
      id: 'INC-2026-0099',
      capturedAt: '2026-12-15T10:01:00.000Z',
      faultType: 'ipc_timeout',
      severity: 'critical',
      affectedTaskId: 'TSK-IPC',
      expectedDeadlineUs: 500,
      actualCompletionUs: null,
      overrunUs: null,
      events: [],
      intervals: [],
      suspectedCause: 'Blocked waiting on IPC reply',
      supportingEventIds: [],
      investigationStatus: 'open',
      notes: null,
      source: 'qnx',
    });
    expect(isLiveQnxSource(inc.source)).toBe(true);
    expect(isLiveQnxSource('simulation')).toBe(false);
    expect(inc.actualCompletionUs).toBeNull();
    expect(inc.notes).toBe('');
  });

  it('keeps live telemetry unmeasured fields null and clears targetConnected on mode switch', () => {
    useTelemetryStore.getState().resetTelemetry(true);
    const liveCurrent = useTelemetryStore.getState().current;
    expect(liveCurrent.cpuUsage).toBeNull();
    expect(liveCurrent.memoryUsage).toBeNull();
    expect(LIVE_EMPTY_TELEMETRY.cpuAvailable).toBe(false);

    useSystemStore.getState().setSystemStatus({
      backendOnline: true,
      targetConnected: true,
      connected: true,
    });
    useSystemStore.getState().setMode('live');
    expect(useSystemStore.getState().targetConnected).toBe(false);
    expect(useSystemStore.getState().connected).toBe(false);
  });
});
