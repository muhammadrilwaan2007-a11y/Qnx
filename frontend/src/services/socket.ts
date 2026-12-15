import { io, type Socket } from 'socket.io-client';
import {
  ExecutionEventSchema,
  ExecutionIntervalSchema,
  IncidentSchema,
  SystemStatusSchema,
  TaskSchema,
  TelemetrySchema,
} from '../types/schemas';
import { useSystemStore } from '../stores/systemStore';
import { useTelemetryStore } from '../stores/telemetryStore';
import { useExecutionStore } from '../stores/executionStore';
import { useIncidentStore } from '../stores/incidentStore';
import { useNotificationStore } from '../stores/notificationStore';
import { usePlaybackStore } from '../stores/playbackStore';
import { incidentService } from './incidentService';
import { z } from 'zod';

class TimeVaultSocketClient {
  private socket: Socket | null = null;
  private seenEventIds = new Set<string>();

  private rememberEventId(id: string): boolean {
    if (this.seenEventIds.has(id)) return false;
    this.seenEventIds.add(id);
    if (this.seenEventIds.size > 2000) {
      const first = this.seenEventIds.values().next().value;
      if (first) this.seenEventIds.delete(first);
    }
    return true;
  }

  public connect(url: string): void {
    this.disconnect();

    this.socket = io(url, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 5000,
      timeout: 5000,
    });

    this.socket.io.on('reconnect', () => {
      incidentService
        .listIncidents()
        .then((list) => {
          useIncidentStore.getState().setIncidents(list);
        })
        .catch(() => {
          // Best-effort resync on socket reconnect
        });
    });

    this.socket.on('connect', () => {
      const state = useSystemStore.getState();
      state.setSystemStatus({
        backendOnline: true,
        connected: state.mode === 'demo' ? true : state.targetConnected,
        lastHeartbeat: state.mode === 'demo' ? new Date().toISOString() : state.lastHeartbeat,
      });
      state.setConnectionError(null);
    });

    this.socket.on('disconnect', (reason) => {
      useSystemStore.getState().setSystemStatus({
        backendOnline: false,
        connected: false,
        targetConnected: false,
      });
      useSystemStore
        .getState()
        .setConnectionError(`Backend socket disconnected (${reason})`);
    });

    this.socket.on('connect_error', (err) => {
      useSystemStore.getState().setSystemStatus({
        backendOnline: false,
        connected: false,
        targetConnected: false,
      });
      useSystemStore
        .getState()
        .setConnectionError(err.message || 'Unable to reach TimeVault backend socket');
    });

    this.socket.on('system:status', (payload: unknown) => {
      const parsed = SystemStatusSchema.safeParse(payload);
      if (parsed.success) {
        const currentMode = useSystemStore.getState().mode;
        const targetConn = Boolean(parsed.data.targetConnected);
        useSystemStore.getState().setSystemStatus({
          ...parsed.data,
          backendOnline: parsed.data.backendOnline ?? true,
          targetConnected: targetConn,
          connected: currentMode === 'live' ? targetConn : true,
        });
      }
    });

    this.socket.on('target:connected', (payload: unknown) => {
      const targetPayload = payload as { targetId?: string; osVersion?: string };
      useSystemStore.getState().setSystemStatus({
        targetConnected: true,
        connected: true,
        targetId: targetPayload?.targetId || useSystemStore.getState().targetId,
        osVersion: targetPayload?.osVersion || useSystemStore.getState().osVersion,
        lastHeartbeat: new Date().toISOString(),
      });
      useNotificationStore.getState().push({
        title: 'QNX Target Connected',
        message: `${targetPayload?.targetId || 'QNX Target'} linked over TCP ingestion`,
        severity: 'success',
      });
    });

    this.socket.on('target:disconnected', (payload: unknown) => {
      const info = payload as { targetId?: string; reason?: string };
      const sys = useSystemStore.getState();
      sys.setSystemStatus({
        targetConnected: false,
        connected: sys.mode === 'demo',
      });
      useNotificationStore.getState().push({
        title: 'QNX Target Disconnected',
        message: `${info?.targetId || 'QNX Target'} disconnected (${info?.reason || 'socket closed'})`,
        severity: 'warning',
      });
    });

    this.socket.on('telemetry:update', (payload: unknown) => {
      const parsed = TelemetrySchema.safeParse(payload);
      if (parsed.success) {
        useTelemetryStore.getState().pushTelemetry(parsed.data);
        const sys = useSystemStore.getState();
        if (parsed.data.lastHeartbeat) {
          sys.setSystemStatus({ lastHeartbeat: parsed.data.lastHeartbeat });
        }
      }
    });

    this.socket.on('task:update', (payload: unknown) => {
      if (Array.isArray(payload)) {
        const valid = payload
          .map((item) => TaskSchema.safeParse(item))
          .filter((r) => r.success)
          .map((r) => r.data);
        if (valid.length > 0) {
          useExecutionStore.getState().setTasks(valid);
        }
      }
    });

    this.socket.on('event:recorded', (payload: unknown) => {
      const parsed = ExecutionEventSchema.safeParse(payload);
      if (parsed.success && this.rememberEventId(parsed.data.id)) {
        useExecutionStore.getState().appendLiveEvent(parsed.data);
      }
    });

    this.socket.on('events:batch', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      const obj = payload as { events?: unknown; intervals?: unknown };
      const evResult = z.array(ExecutionEventSchema).safeParse(obj.events ?? []);
      const intResult = z.array(ExecutionIntervalSchema).safeParse(obj.intervals ?? []);
      if (!evResult.success || evResult.data.length === 0) return;

      const freshEvents = evResult.data.filter((e) => this.rememberEventId(e.id));
      const newIntervals = intResult.success ? intResult.data : [];

      if (freshEvents.length > 0 || newIntervals.length > 0) {
        const store = useExecutionStore.getState();
        const mergedEvents = [...store.events, ...freshEvents].slice(-320);
        const mergedIntervals = [...store.intervals, ...newIntervals].slice(-240);
        const winStart = mergedEvents[0]?.timestampUs ?? 0;
        const winEnd = Math.max(
          winStart + 1000,
          mergedEvents[mergedEvents.length - 1]?.timestampUs ?? winStart + 1000
        );
        store.setExecutionData(mergedEvents, mergedIntervals, winStart, winEnd);
        const pb = usePlaybackStore.getState();
        if (pb.mode === 'live') {
          pb.setCursorUs(Math.max(winStart, winEnd - 40));
        }
      }
    });

    this.socket.on('incident:detected', (payload: unknown) => {
      const parsed = IncidentSchema.safeParse(payload);
      if (parsed.success) {
        useIncidentStore.getState().addIncident(parsed.data);
        useIncidentStore.getState().triggerFracture(parsed.data.id);
        useNotificationStore.getState().push({
          title: `Incident ${parsed.data.id}`,
          message: `Deadline overrun ${
            parsed.data.overrunUs !== null ? `+${parsed.data.overrunUs} µs` : 'detected'
          } on ${parsed.data.affectedTaskId}`,
          severity: 'critical',
          incidentId: parsed.data.id,
        });
      }
    });

    this.socket.on('incident:updated', (payload: unknown) => {
      const parsed = IncidentSchema.safeParse(payload);
      if (parsed.success) {
        useIncidentStore.getState().upsertIncident(parsed.data);
      }
    });

    this.socket.on('analysis:completed', (payload: unknown) => {
      const parsed = IncidentSchema.safeParse(payload);
      if (parsed.success) {
        useIncidentStore.getState().upsertIncident(parsed.data);
      }
    });

    this.socket.on('recorder:status', (payload: unknown) => {
      if (
        payload &&
        typeof payload === 'object' &&
        'recordingState' in payload &&
        typeof (payload as { recordingState: unknown }).recordingState === 'string'
      ) {
        const st = (payload as { recordingState: string }).recordingState;
        if (st === 'recording' || st === 'paused' || st === 'stopped' || st === 'frozen') {
          useSystemStore.getState().setRecordingState(st);
        }
      }
    });

    this.socket.on('error:notification', (payload: unknown) => {
      const errObj = payload as { code?: string; message?: string };
      if (errObj?.message) {
        useNotificationStore.getState().push({
          title: errObj.code || 'Backend Warning',
          message: errObj.message,
          severity: 'warning',
        });
      }
    });
  }

  public disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.seenEventIds.clear();
  }
}

export const socketClient = new TimeVaultSocketClient();
