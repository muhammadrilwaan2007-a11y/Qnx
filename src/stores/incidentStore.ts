import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isLiveQnxSource, type Incident, type InvestigationStatus } from '../types';
import { sharedSimulationEngine } from '../simulation/engine';

interface IncidentState {
  incidents: Incident[];
  selectedIncidentId: string | null;
  fractureIncidentId: string | null;
  addIncident: (incident: Incident) => void;
  upsertIncident: (incident: Incident) => void;
  selectIncident: (id: string | null) => void;
  triggerFracture: (id: string) => void;
  dismissFracture: () => void;
  updateIncidentNotes: (id: string, notes: string) => void;
  updateInvestigationStatus: (id: string, status: InvestigationStatus) => void;
  deleteDemoIncident: (id: string) => void;
  clearDemoIncidents: () => void;
  setIncidents: (incidents: Incident[]) => void;
}

const seedIncident = sharedSimulationEngine.createSeedIncident();

export const useIncidentStore = create<IncidentState>()(
  persist(
    (set) => ({
      incidents: [seedIncident],
      selectedIncidentId: seedIncident.id,
      fractureIncidentId: null,
      addIncident: (incident) =>
        set((state) => ({
          incidents: [incident, ...state.incidents.filter((i) => i.id !== incident.id)],
          selectedIncidentId: incident.id,
        })),
      upsertIncident: (incident) =>
        set((state) => ({
          incidents: state.incidents.some((i) => i.id === incident.id)
            ? state.incidents.map((i) => (i.id === incident.id ? incident : i))
            : [incident, ...state.incidents],
        })),
      selectIncident: (selectedIncidentId) => set({ selectedIncidentId }),
      triggerFracture: (fractureIncidentId) => set({ fractureIncidentId }),
      dismissFracture: () => set({ fractureIncidentId: null }),
      updateIncidentNotes: (id, notes) =>
        set((state) => ({
          incidents: state.incidents.map((inc) =>
            inc.id === id ? { ...inc, notes } : inc
          ),
        })),
      updateInvestigationStatus: (id, investigationStatus) =>
        set((state) => ({
          incidents: state.incidents.map((inc) =>
            inc.id === id ? { ...inc, investigationStatus } : inc
          ),
        })),
      deleteDemoIncident: (id) =>
        set((state) => {
          const target = state.incidents.find((i) => i.id === id);
          if (!target || isLiveQnxSource(target.source)) return state;
          const remaining = state.incidents.filter((i) => i.id !== id);
          return {
            incidents: remaining,
            selectedIncidentId:
              state.selectedIncidentId === id
                ? remaining[0]?.id ?? null
                : state.selectedIncidentId,
          };
        }),
      clearDemoIncidents: () =>
        set((state) => {
          const nonDemo = state.incidents.filter((i) => isLiveQnxSource(i.source));
          return {
            incidents: nonDemo,
            selectedIncidentId: nonDemo[0]?.id ?? null,
            fractureIncidentId: null,
          };
        }),
      setIncidents: (incidents) =>
        set((state) => ({
          incidents,
          selectedIncidentId:
            incidents.some((i) => i.id === state.selectedIncidentId)
              ? state.selectedIncidentId
              : incidents[0]?.id ?? null,
        })),
    }),
    {
      name: 'timevault-rt-incidents',
      partialize: (state) => ({
        incidents: state.incidents.filter((i) => !isLiveQnxSource(i.source)),
        selectedIncidentId: state.selectedIncidentId,
      }),
    }
  )
);
