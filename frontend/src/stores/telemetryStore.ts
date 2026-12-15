import { create } from 'zustand';
import type { Telemetry } from '../types';
import { sharedSimulationEngine } from '../simulation/engine';

interface TelemetryState {
  current: Telemetry;
  history: Telemetry[];
  pushTelemetry: (t: Telemetry) => void;
  resetTelemetry: (liveEmpty?: boolean) => void;
}

const initialTelemetry = sharedSimulationEngine.computeTelemetry(false);

export const LIVE_EMPTY_TELEMETRY: Telemetry = {
  timestamp: new Date().toISOString(),
  source: 'qnx',
  cpuUsage: null,
  memoryUsage: null,
  cpuAvailable: false,
  memoryAvailable: false,
  activeTasks: 0,
  completedJobs: 0,
  averageLatencyUs: 0,
  maximumLatencyUs: 0,
  ipcLatencyUs: 0,
  deadlineMisses: 0,
  bufferUsage: 0,
  droppedEvents: 0,
  targetConnected: false,
  lastHeartbeat: null,
};

export const useTelemetryStore = create<TelemetryState>((set) => ({
  current: initialTelemetry,
  history: [initialTelemetry],
  pushTelemetry: (t) =>
    set((state) => ({
      current: t,
      history: [...state.history.slice(-29), t],
    })),
  resetTelemetry: (liveEmpty = false) => {
    const fresh = liveEmpty
      ? { ...LIVE_EMPTY_TELEMETRY, timestamp: new Date().toISOString() }
      : sharedSimulationEngine.computeTelemetry(false);
    set({ current: fresh, history: [fresh] });
  },
}));
