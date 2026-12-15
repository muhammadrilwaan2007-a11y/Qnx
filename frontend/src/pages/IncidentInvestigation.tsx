import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, FileText, History, RefreshCw, SplitSquareHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useIncidentStore } from '../stores/incidentStore';
import { useExecutionStore } from '../stores/executionStore';
import { useSystemStore } from '../stores/systemStore';
import { incidentService } from '../services/incidentService';
import { FailureDNA } from '../components/visualization/FailureDNA';
import { TimeCore } from '../components/visualization/TimeCore';
import { CausalityGraph } from '../components/visualization/CausalityGraph';
import { EventInspector } from '../components/investigation/EventInspector';
import { EmptyState } from '../components/common/EmptyState';
import { formatIsoTimestamp } from '../utils/formatters';
import type { InvestigationStatus } from '../types';

export const IncidentInvestigation: React.FC = () => {
  const { incidentId } = useParams<{ incidentId: string }>();
  const navigate = useNavigate();
  const {
    incidents,
    selectIncident,
    updateIncidentNotes,
    updateInvestigationStatus,
    upsertIncident,
  } = useIncidentStore();
  const { tasks } = useExecutionStore();
  const backendOnline = useSystemStore((s) => s.backendOnline);

  const incident = useMemo(
    () => incidents.find((i) => i.id === incidentId) ?? null,
    [incidents, incidentId]
  );

  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    incident?.events[0]?.id ?? null
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState(incident?.notes ?? '');
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    setNotesDraft(incident?.notes ?? '');
    setSelectedEventId(incident?.events[0]?.id ?? null);
  }, [incident?.id]);

  if (!incident) {
    return (
      <div className="p-6">
        <EmptyState
          icon={Archive}
          title="Incident Not Found"
          description={`Incident ${incidentId ?? ''} could not be located in the Memory Vault.`}
          actionLabel="Return to Memory Vault"
          onAction={() => navigate('/vault')}
        />
      </div>
    );
  }

  const selectedEvent =
    incident.events.find((e) => e.id === selectedEventId) ??
    incident.events[0] ??
    null;

  const windowStartUs =
    incident.windowStartUs ?? Math.max(0, (incident.events[0]?.timestampUs ?? 0) - 50);
  const windowEndUs =
    incident.windowEndUs ??
    Math.max(
      windowStartUs + 1000,
      (incident.events[incident.events.length - 1]?.timestampUs ?? windowStartUs + 1000) + 50
    );

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="border border-hairline bg-slatebase/80 p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="tv-label">INCIDENT INVESTIGATION // {incident.id}</span>
            <span className="px-1.5 py-0.5 border border-critical/50 bg-critical/10 text-critical font-mono text-[10px] uppercase">
              {incident.severity}
            </span>
            <span className="px-1.5 py-0.5 border border-hairline bg-obsidian text-stone font-mono text-[10px] uppercase">
              {incident.source}
            </span>
          </div>
          <h1 className="font-display text-xl font-semibold text-ivory mt-1">
            {incident.faultType.replace('_', ' ').toUpperCase()} — {incident.affectedTaskId}
          </h1>
          <p className="font-mono text-[11px] text-muted mt-0.5">
            Captured {formatIsoTimestamp(incident.capturedAt)} · {incident.events.length} events recorded
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {backendOnline && (
            <button
              type="button"
              disabled={analyzing}
              onClick={async () => {
                setAnalyzing(true);
                try {
                  const updated = await incidentService.analyzeIncident(incident.id);
                  upsertIncident(updated);
                  toast.success('Rule-based analysis refreshed');
                } catch (err) {
                  toast.error(
                    err instanceof Error ? err.message : 'Failed to re-analyze incident'
                  );
                } finally {
                  setAnalyzing(false);
                }
              }}
              className="px-3 py-1.5 border border-hairline bg-obsidian text-ivory font-mono text-xs inline-flex items-center gap-1.5 hover:border-stone disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} />
              Re-analyze
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              selectIncident(incident.id);
              navigate('/replay');
            }}
            className="px-3 py-1.5 border border-hairline bg-obsidian text-ivory font-mono text-xs inline-flex items-center gap-1.5 hover:border-stone"
          >
            <History className="w-3.5 h-3.5" />
            Replay
          </button>
          <button
            type="button"
            onClick={() => {
              selectIncident(incident.id);
              navigate('/compare');
            }}
            className="px-3 py-1.5 border border-hairline bg-obsidian text-ivory font-mono text-xs inline-flex items-center gap-1.5 hover:border-stone"
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5" />
            Compare
          </button>
          <button
            type="button"
            onClick={() => navigate(`/reports/${incident.id}`)}
            className="px-3 py-1.5 bg-burnt text-obsidian font-mono text-xs font-medium inline-flex items-center gap-1.5 hover:bg-burnt/90"
          >
            <FileText className="w-3.5 h-3.5" />
            Evidence Report
          </button>
        </div>
      </div>

      {/* Key Timing Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono">
        <div className="border border-hairline bg-slatebase/80 p-3">
          <span className="tv-label">AFFECTED TASK</span>
          <div className="text-lg font-semibold text-ivory mt-1">
            {incident.affectedTaskId}
          </div>
        </div>
        <div className="border border-hairline bg-slatebase/80 p-3">
          <span className="tv-label">EXPECTED DEADLINE</span>
          <div className="text-lg font-semibold text-ivory mt-1">
            {incident.expectedDeadlineUs} µs
          </div>
        </div>
        <div className="border border-hairline bg-slatebase/80 p-3">
          <span className="tv-label">ACTUAL COMPLETION</span>
          <div className="text-lg font-semibold text-ivory mt-1">
            {incident.actualCompletionUs !== null ? `${incident.actualCompletionUs} µs` : 'UNFINISHED'}
          </div>
        </div>
        <div className="border border-critical/40 bg-critical/5 p-3">
          <span className="tv-label text-critical">DEADLINE OVERRUN</span>
          <div className="text-lg font-semibold text-critical mt-1">
            {incident.overrunUs !== null ? `+${incident.overrunUs} µs` : 'TIMEOUT'}
          </div>
        </div>
      </div>

      {/* Investigation Summary: Facts vs Suspected Cause */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="border border-hairline bg-slatebase/80 p-4 space-y-2">
          <span className="tv-label text-sage">OBSERVED FACTS (RECORDED)</span>
          <ul className="space-y-1.5 text-xs text-ivory list-disc pl-4">
            {(incident.observedFacts ?? []).map((fact, idx) => (
              <li key={idx}>{fact}</li>
            ))}
          </ul>
          <div className="pt-2">
            <span className="tv-label">SUPPORTING EVIDENCE IDS</span>
            <div className="flex flex-wrap gap-1 mt-1 font-mono text-[10px]">
              {incident.supportingEventIds.map((eid) => (
                <button
                  key={eid}
                  type="button"
                  onClick={() => setSelectedEventId(eid)}
                  className="px-1.5 py-0.5 border border-hairline bg-obsidian text-ivory hover:border-burnt"
                >
                  {eid}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="border border-hairline bg-slatebase/80 p-4 space-y-2">
          <span className="tv-label text-amber">SUSPECTED CAUSE (INFERRED)</span>
          <p className="text-xs text-stone leading-relaxed">{incident.suspectedCause}</p>
          <div className="border-t border-hairline pt-2">
            <span className="tv-label">RECOMMENDED DEBUGGING STEPS</span>
            <ul className="space-y-1 text-xs text-stone list-decimal pl-4 mt-1.5">
              {(incident.recommendedSteps ?? []).map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="border border-hairline bg-slatebase/80 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="tv-label">ENGINEER NOTES</span>
            <select
              aria-label="Investigation status"
              value={incident.investigationStatus}
              onChange={async (e) => {
                const statusVal = e.target.value as InvestigationStatus;
                updateInvestigationStatus(incident.id, statusVal);
                if (backendOnline) {
                  try {
                    const updated = await incidentService.updateIncident(incident.id, {
                      investigationStatus: statusVal,
                    });
                    upsertIncident(updated);
                  } catch {
                    toast.error('Failed to sync investigation status with backend');
                    return;
                  }
                }
                toast.success('Investigation status updated');
              }}
              className="bg-obsidian border border-hairline px-2 py-0.5 text-[10px] font-mono text-ivory uppercase"
            >
              <option value="open">OPEN</option>
              <option value="investigating">INVESTIGATING</option>
              <option value="reviewed">REVIEWED</option>
              <option value="resolved">RESOLVED</option>
            </select>
          </div>
          <textarea
            rows={5}
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            placeholder="Record forensic findings, kernel trace observations, or remediation commits..."
            className="w-full bg-obsidian border border-hairline p-2.5 text-xs font-mono text-ivory placeholder:text-muted focus:outline-none focus:border-burnt"
          />
          <button
            type="button"
            onClick={async () => {
              updateIncidentNotes(incident.id, notesDraft);
              if (backendOnline) {
                try {
                  const updated = await incidentService.updateIncident(incident.id, {
                    notes: notesDraft,
                  });
                  upsertIncident(updated);
                } catch {
                  toast.error('Failed to save notes to backend');
                  return;
                }
              }
              toast.success('Investigation notes saved');
            }}
            className="px-3 py-1.5 bg-elevated border border-hairline hover:border-burnt text-[11px] font-mono uppercase text-ivory"
          >
            Save Notes
          </button>
        </div>
      </div>

      {/* Failure DNA + Time Core + Event Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-5">
          <FailureDNA
            incident={incident}
            selectedEventId={selectedEvent?.id ?? null}
            onSelectEvent={(eid) => setSelectedEventId(eid)}
          />
        </div>

        <div className="lg:col-span-7 space-y-4">
          <div className="border border-hairline bg-slatebase/50 p-4">
            <TimeCore
              tasks={tasks}
              intervals={incident.intervals}
              events={incident.events}
              windowStartUs={windowStartUs}
              windowEndUs={windowEndUs}
              cursorUs={selectedEvent?.timestampUs ?? windowStartUs}
              selectedEventId={selectedEvent?.id ?? null}
              onSelectEvent={(eid) => setSelectedEventId(eid)}
              activeIncident={incident}
              recordingState="SNAPSHOT"
              compact
            />
          </div>
          <EventInspector event={selectedEvent} tasks={tasks} />
        </div>
      </div>

      {/* Causality Map */}
      <CausalityGraph
        incident={incident}
        tasks={tasks}
        selectedNodeId={selectedNodeId}
        onSelectNode={(n) => setSelectedNodeId(n?.id ?? null)}
      />
    </div>
  );
};
