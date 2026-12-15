import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SystemMode } from '../types';
import type { TimeUnit } from '../utils/formatters';

interface SettingsState {
  mode: SystemMode;
  apiUrl: string;
  socketUrl: string;
  targetId: string;
  timeUnit: TimeUnit;
  reducedMotion: boolean;
  notificationsEnabled: boolean;
  defaultPlaybackSpeed: number;
  autoScrollEvents: boolean;
  setMode: (mode: SystemMode) => void;
  updateSettings: (patch: Partial<Omit<SettingsState, 'setMode' | 'updateSettings' | 'resetDefaults'>>) => void;
  resetDefaults: () => void;
}

const DEFAULT_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const DEFAULT_SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';
const DEFAULT_MODE: SystemMode =
  import.meta.env.VITE_DEFAULT_MODE === 'live' ? 'live' : 'demo';

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      mode: DEFAULT_MODE,
      apiUrl: DEFAULT_API_URL,
      socketUrl: DEFAULT_SOCKET_URL,
      targetId: 'QNX-800-NODE-01',
      timeUnit: 'us',
      reducedMotion: false,
      notificationsEnabled: true,
      defaultPlaybackSpeed: 1,
      autoScrollEvents: true,
      setMode: (mode) => set({ mode }),
      updateSettings: (patch) => set((state) => ({ ...state, ...patch })),
      resetDefaults: () =>
        set({
          mode: DEFAULT_MODE,
          apiUrl: DEFAULT_API_URL,
          socketUrl: DEFAULT_SOCKET_URL,
          targetId: 'QNX-800-NODE-01',
          timeUnit: 'us',
          reducedMotion: false,
          notificationsEnabled: true,
          defaultPlaybackSpeed: 1,
          autoScrollEvents: true,
        }),
    }),
    {
      name: 'timevault-rt-settings',
    }
  )
);
