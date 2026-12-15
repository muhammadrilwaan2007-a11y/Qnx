import { apiClient } from './api';
import {
  ExecutionEventSchema,
  ExecutionIntervalSchema,
  IncidentSchema,
  SystemStatusSchema,
  TaskSchema,
  TelemetrySchema,
} from '../types/schemas';
import type {
  ExecutionEvent,
  ExecutionInterval,
  FaultScenarioConfig,
  Incident,
  SystemMode,
  SystemStatus,
  Task,
  Telemetry,
} from '../types';
import { z } from 'zod';

export interface FaultInjectionResponse {
  source: string;
  authorizedApp?: string;
  violated?: boolean;
  incident?: Incident | null;
  telemetry?: Telemetry;
  events?: ExecutionEvent[];
  intervals?: ExecutionInterval[];
  windowStartUs?: number;
  windowEndUs?: number;
  accepted?: boolean;
  message?: string;
}

export const systemService = {
  async fetchHealth(): Promise<{ status: string; version: string }> {
    const res = await apiClient.get('/api/health');
    return res.data;
  },

  async fetchStatus(): Promise<SystemStatus> {
    const res = await apiClient.get('/api/system/status');
    return SystemStatusSchema.parse(res.data);
  },

  async setMode(mode: SystemMode): Promise<SystemStatus> {
    const res = await apiClient.post('/api/system/mode', { mode });
    return SystemStatusSchema.parse(res.data);
  },

  async fetchTelemetry(): Promise<Telemetry> {
    const res = await apiClient.get('/api/telemetry');
    return TelemetrySchema.parse(res.data);
  },

  async fetchTasks(): Promise<Task[]> {
    const res = await apiClient.get('/api/tasks');
    return z.array(TaskSchema).parse(res.data);
  },

  async fetchEvents(limit = 160): Promise<ExecutionEvent[]> {
    const res = await apiClient.get('/api/events', { params: { limit } });
    return z.array(ExecutionEventSchema).parse(res.data);
  },

  async startRecorder(): Promise<void> {
    await apiClient.post('/api/recorder/start');
  },

  async pauseRecorder(): Promise<void> {
    await apiClient.post('/api/recorder/pause');
  },

  async stopRecorder(): Promise<void> {
    await apiClient.post('/api/recorder/stop');
  },

  async resetRecorder(): Promise<void> {
    await apiClient.post('/api/recorder/reset');
  },

  async injectFault(
    config: FaultScenarioConfig,
    authorizedApp: string
  ): Promise<FaultInjectionResponse> {
    const res = await apiClient.post('/api/faults/inject', {
      config,
      authorizedApp,
      confirmed: true,
    });
    const raw = res.data || {};
    return {
      ...raw,
      incident: raw.incident ? IncidentSchema.parse(raw.incident) : null,
      telemetry: raw.telemetry ? TelemetrySchema.parse(raw.telemetry) : undefined,
      events: Array.isArray(raw.events)
        ? z.array(ExecutionEventSchema).parse(raw.events)
        : undefined,
      intervals: Array.isArray(raw.intervals)
        ? z.array(ExecutionIntervalSchema).parse(raw.intervals)
        : undefined,
    };
  },

  async resetFaults(): Promise<void> {
    await apiClient.post('/api/faults/reset');
  },
};
