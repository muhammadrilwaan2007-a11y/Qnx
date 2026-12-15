import { create } from 'zustand';
import type { ExecutionEvent, ExecutionInterval, Task } from '../types';
import { sharedSimulationEngine } from '../simulation/engine';

interface ExecutionState {
  tasks: Task[];
  events: ExecutionEvent[];
  intervals: ExecutionInterval[];
  hiddenTaskIds: string[];
  selectedTaskId: string | null;
  selectedEventId: string | null;
  windowStartUs: number;
  windowEndUs: number;
  setExecutionData: (
    events: ExecutionEvent[],
    intervals: ExecutionInterval[],
    windowStartUs: number,
    windowEndUs: number
  ) => void;
  appendLiveEvent: (event: ExecutionEvent) => void;
  setTasks: (tasks: Task[]) => void;
  toggleTaskVisibility: (taskId: string) => void;
  selectTask: (taskId: string | null) => void;
  selectEvent: (eventId: string | null) => void;
  clearLiveData: () => void;
}

const initialWindow = sharedSimulationEngine.getCurrentWindow();

export const useExecutionStore = create<ExecutionState>((set) => ({
  tasks: sharedSimulationEngine.getTasks(),
  events: sharedSimulationEngine.eventBuffer.toArray(),
  intervals: sharedSimulationEngine.intervalBuffer.toArray(),
  hiddenTaskIds: [],
  selectedTaskId: null,
  selectedEventId: null,
  windowStartUs: initialWindow.startUs,
  windowEndUs: initialWindow.endUs,
  setExecutionData: (events, intervals, windowStartUs, windowEndUs) =>
    set({ events, intervals, windowStartUs, windowEndUs }),
  appendLiveEvent: (event) =>
    set((state) => {
      if (state.events.some((e) => e.id === event.id)) return state;
      const next = [...state.events, event].slice(-320);
      const minUs = next[0]?.timestampUs ?? state.windowStartUs;
      const maxUs = Math.max(minUs + 1000, next[next.length - 1]?.timestampUs ?? state.windowEndUs);
      return { events: next, windowStartUs: minUs, windowEndUs: maxUs };
    }),
  setTasks: (tasks) => set({ tasks }),
  toggleTaskVisibility: (taskId) =>
    set((state) => ({
      hiddenTaskIds: state.hiddenTaskIds.includes(taskId)
        ? state.hiddenTaskIds.filter((id) => id !== taskId)
        : [...state.hiddenTaskIds, taskId],
    })),
  selectTask: (selectedTaskId) => set({ selectedTaskId }),
  selectEvent: (selectedEventId) => set({ selectedEventId }),
  clearLiveData: () =>
    set({
      events: [],
      intervals: [],
      selectedEventId: null,
      windowStartUs: 0,
      windowEndUs: 1000,
    }),
}));
