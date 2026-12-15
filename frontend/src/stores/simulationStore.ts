import { create } from 'zustand';
import type { FaultCategory, FaultScenarioConfig } from '../types';
import { DEFAULT_SCENARIO_CONFIG } from '../simulation/scenarios';

interface SimulationState {
  config: FaultScenarioConfig;
  lastInjectedAt: string | null;
  lastGeneratedEventCount: number;
  setCategory: (category: FaultCategory) => void;
  updateConfig: <K extends Exclude<keyof FaultScenarioConfig, 'category'>>(
    section: K,
    patch: Partial<FaultScenarioConfig[K]>
  ) => void;
  resetScenario: (category: FaultCategory) => void;
  resetAll: () => void;
  markInjected: (eventCount: number) => void;
}

export const useSimulationStore = create<SimulationState>((set) => ({
  config: structuredClone(DEFAULT_SCENARIO_CONFIG),
  lastInjectedAt: null,
  lastGeneratedEventCount: 0,
  setCategory: (category) =>
    set((state) => ({ config: { ...state.config, category } })),
  updateConfig: (section, patch) =>
    set((state) => ({
      config: {
        ...state.config,
        [section]: {
          ...state.config[section],
          ...patch,
        },
      },
    })),
  resetScenario: (category) =>
    set((state) => {
      const next = structuredClone(state.config);
      if (category === 'priority_inversion') {
        next.priorityInversion = structuredClone(DEFAULT_SCENARIO_CONFIG.priorityInversion);
      } else if (category === 'cpu_overload') {
        next.cpuOverload = structuredClone(DEFAULT_SCENARIO_CONFIG.cpuOverload);
      } else if (category === 'ipc_timeout') {
        next.ipcTimeout = structuredClone(DEFAULT_SCENARIO_CONFIG.ipcTimeout);
      } else if (category === 'execution_delay') {
        next.executionDelay = structuredClone(DEFAULT_SCENARIO_CONFIG.executionDelay);
      }
      return { config: next };
    }),
  resetAll: () =>
    set({
      config: structuredClone(DEFAULT_SCENARIO_CONFIG),
      lastInjectedAt: null,
      lastGeneratedEventCount: 0,
    }),
  markInjected: (lastGeneratedEventCount) =>
    set({ lastInjectedAt: new Date().toISOString(), lastGeneratedEventCount }),
}));
