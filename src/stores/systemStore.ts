import { create } from 'zustand';
import type { RecordingState, SystemMode, SystemStatus } from '../types';

export type DataPathMode = 'offline_demo' | 'backend_demo' | 'live_qnx';

interface SystemState extends SystemStatus {
  backendOnline: boolean;
  targetConnected: boolean;
  connectionError: string | null;
  commandPaletteOpen: boolean;
  /** Optional in-memory control API token for guarded live QNX endpoints (never persisted to storage) */
  controlToken: string;
  setSystemStatus: (patch: Partial<SystemStatus>) => void;
  setRecordingState: (state: RecordingState) => void;
  setMode: (mode: SystemMode) => void;
  setConnectionError: (err: string | null) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setControlToken: (token: string) => void;
}

export const useSystemStore = create<SystemState>((set) => ({
  connected: false,
  backendOnline: false,
  targetConnected: false,
  targetId: 'QNX-800-NODE-01',
  osVersion: 'QNX Neutrino 8.0.0 (x86_64)',
  recordingState: 'recording',
  mode: import.meta.env.VITE_DEFAULT_MODE === 'live' ? 'live' : 'demo',
  lastHeartbeat: null,
  connectionError: null,
  commandPaletteOpen: false,
  controlToken: '',
  setSystemStatus: (patch) =>
    set((state) => ({
      ...state,
      ...patch,
      backendOnline:
        patch.backendOnline !== undefined ? patch.backendOnline : state.backendOnline,
      targetConnected:
        patch.targetConnected !== undefined ? patch.targetConnected : state.targetConnected,
    })),
  setRecordingState: (recordingState) => set({ recordingState }),
  setMode: (mode) =>
    set({
      mode,
      connected: false,
      targetConnected: false,
      connectionError: null,
    }),
  setConnectionError: (connectionError) => set({ connectionError }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setControlToken: (controlToken) => set({ controlToken }),
}));
