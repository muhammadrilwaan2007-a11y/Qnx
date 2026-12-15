import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pause, Play, RotateCcw, SplitSquareHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useIncidentStore } from '../stores/incidentStore';
import { useExecutionStore } from '../stores/executionStore';
import { useSystemStore } from '../stores/systemStore';
import { incidentService } from '../services/incidentService';
import { generateHealthyCycle } from '../simulation/scenarios';
import { TimeCore } from '../components/visualization/TimeCore';
import { LinearTimeline } from '../components/playback/LinearTimeline';
import { EmptyState } from '../components/common/EmptyState';
import { isLiveQnxSource, type TraceComparisonResult } from '../types';

export const ParallelReality: React.FC = () => {
  const navigate = useNavigate();
  const { incidents, selectedIncidentId, selectIncident } = useIncidentStore();
  const { tasks } = useExecutionStore();
  const backendOnline = useSystemStore((s) => s.backendOnline);

  const incident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0] ?? null,
    [incidents, selectedIncidentId]
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [relativeOffsetUs, setRelativeOffsetUs] = useState(0);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [backendComparison, setBackendComparison] =
    useState<TraceComparisonResult | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);

  const shouldUseBackend = Boolean(
    incident && (backendOnline || isLiveQnxSource(incident.source))
  );

  const loadComparison = async (incId: string) => {
    setComparisonLoading(true);
    try {
      const data = await incidentService.compareIncident(incId);
      setBackendComparison(data);
    } catch {
      setBackendComparison(null);
    } finally {
      setComparisonLoading(false);
    }
  };

  useEffect(() => {
    if (!incident || !shouldUseBackend) {
      setBackendComparison(null);
      return;
    }
    loadComparison(incident.id);
  }, [incident?.id, shouldUseBackend]);

  const offlineReferenceTrace = useMemo(() => {
    if (!incident || shouldUseBackend) return null;
    const base = incident.windowStartUs ?? 0;
    return generateHealthyCycle(base, 1);
  }, [incident, shouldUseBackend]);

  const spanUs = useMemo(() => {
    if (!incident) return 1000;
    const start = incident.windowStartUs ?? 0;
    const end =
      incident.windowEndUs ??
      Math.max(
        start + 1000,
        (incident.events[incident.events.length - 1]?.timestampUs ?? start + 1000) + 50
      );
    return Math.max(1000, end - start);
  }, [incident]);

  const rafRef = useRef<number>(0);
  const lastRef = useRef<number>(0);

  useEffect(() => {
    if (!isPlaying) return;
    lastRef.current = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastRef.current) / 1000;
      lastRef.current = now;
      setRelativeOffsetUs((prev) => {
        const next = prev + (spanUs / 5) * dt;
        if (next >= spanUs) {
          setIsPlaying(false);
          return spanUs;
        }
        return Math.round(next);
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isPlaying, spanUs]);

  if (!incident) {
    return (
      <div className="p-6">
        <EmptyState
          icon={SplitSquareHorizontal}
          title="No Compatible Reference & Incident Pair"
          description="Parallel Reality requires a recorded incident trace to compare against a compatible healthy baseline execution."
          actionLabel="Open Fault Lab"
          onAction={() => navigate('/laboratory')}
        />
      </div>
    );
  }

  if (shouldUseBackend && !comparisonLoading && backendComparison && !backendComparison.available) {
    return (
      <div className="p-6">
        <EmptyState
          icon={SplitSquareHorizontal}
          title="No Compatible Reference Trace Available"
          description={
            backendComparison.reason ||
            'A compatible healthy reference trace must be captured from the same source before comparison can run.'
          }
          actionLabel="Capture Healthy Reference"
          onAction={async () => {
            try {
              await incidentService.captureReferenceTrace('healthy_baseline');
              toast.success('Captured compatible healthy reference trace');
              await loadComparison(incident.id);
            } catch (err) {
              toast.error(
                err instanceof Error
                  ? err.message
                  : 'Unable to capture healthy reference trace'
              );
            }
          }}
          secondaryLabel="Open Memory Vault"
          onSecondaryAction={() => navigate('/vault')}
        />
      </div>
    );
  }

  const refTrace = shouldUseBackend
    ? backendComparison?.referenceTrace ?? null
    : offlineReferenceTrace;

  if (!refTrace) {
    return (
      <div className="p-6">
        <EmptyState
          icon={SplitSquareHorizontal}
          title={
            comparisonLoading
              ? 'Loading Reference Comparison...'
              : 'No Compatible Reference & Incident Pair'
          }
          description="Parallel Reality never fabricates a healthy QNX trace when a compatible baseline has not been recorded."
          actionLabel="Open Fault Lab"
          onAction={() => navigate('/laboratory')}
        />
      </div>
    );
  }

  const baseStart = incident.windowStartUs ?? 0;
  const refStart = refTrace.windowStartUs ?? 0;
  const cursorUs = baseStart + relativeOffsetUs;
  const refCursorUs = refStart + relativeOffsetUs;

  const firstDivergence =
    backendComparison?.divergenceEvent ??
    incident.events.find(
      (e) =>
        e.type === 'TASK_BLOCKED' ||
        e.type === 'DEADLINE_VIOLATION' ||
        e.type === 'DEADLINE_MISS' ||
        e.type === 'IPC_TIMEOUT'
    );
  const divergenceDelta = firstDivergence
    ? firstDivergence.timestampUs - baseStart
    : null;
  const refDurationUs = refTrace.actualCompletionUs ?? null;
  const incDurationUs = incident.actualCompletionUs ?? null;
  const latencyDelta =
    refDurationUs !== null && incDurationUs !== null
      ? incDurationUs - refDurationUs
      : null;

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-[1600px] mx-auto">
      <div className="border border-hairline bg-slatebase/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="tv-label">PARALLEL REALITY // TRACE COMPARISON</span>
          <h1 className="font-display text-base font-semibold text-ivory">
            Healthy Reference vs Incident {incident.id}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select incident to compare"
            value={incident.id}
            onChange={(e) => {
              selectIncident(e.target.value);
              setRelativeOffsetUs(0);
              setIsPlaying(false);
            }}
            className="bg-obsidian border border-hairline px-2.5 py-1 text-xs font-mono text-ivory"
          >
            {incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.id} · {inc.affectedTaskId} (
                {inc.overrunUs !== null ? `+${inc.overrunUs} µs` : 'TIMEOUT'})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="px-3 py-1 bg-burnt text-obsidian font-mono text-xs font-medium uppercase inline-flex items-center gap-1"
          >
            {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {isPlaying ? 'Pause' : 'Sync Play'}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setRelativeOffsetUs(0);
            }}
            aria-label="Reset comparison cursor"
            className="p-1.5 border border-hairline bg-obsidian text-stone hover:text-ivory"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Comparison Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono text-xs">
        <div className="border border-hairline bg-slatebase/80 p-3">
          <div className="text-[10px] text-muted uppercase">Reference Duration</div>
          <div className="text-sage text-lg font-semibold mt-0.5">
            {refDurationUs !== null ? `${refDurationUs} µs` : '—'}
          </div>
        </div>
        <div className="border border-hairline bg-slatebase/80 p-3">
          <div className="text-[10px] text-muted uppercase">Incident Duration</div>
          <div className="text-critical text-lg font-semibold mt-0.5">
            {incDurationUs !== null ? `${incDurationUs} µs` : 'UNFINISHED'}
          </div>
        </div>
        <div className="border border-hairline bg-slatebase/80 p-3">
          <div className="text-[10px] text-muted uppercase">Latency Delta</div>
          <div className="text-burnt text-lg font-semibold mt-0.5">
            {latencyDelta !== null
              ? `${latencyDelta >= 0 ? `+${latencyDelta}` : latencyDelta} µs`
              : '—'}
          </div>
        </div>
        <div className="border border-hairline bg-slatebase/80 p-3">
          <div className="text-[10px] text-muted uppercase">First Divergence</div>
          <div className="text-amber text-lg font-semibold mt-0.5">
            {divergenceDelta !== null ? `+${divergenceDelta} µs` : '—'}
          </div>
        </div>
      </div>

      {/* Split-screen dual Time Cores */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-sage/30 bg-slatebase/50 p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="tv-label text-sage">REFERENCE EXECUTION (HEALTHY)</span>
            <span className="font-mono text-[10px] text-sage">0 µs OVERRUN</span>
          </div>
          <TimeCore
            tasks={tasks}
            intervals={refTrace.intervals ?? []}
            events={refTrace.events ?? []}
            windowStartUs={refStart}
            windowEndUs={refStart + spanUs}
            cursorUs={refCursorUs}
            onCursorChange={(us) => {
              setIsPlaying(false);
              setRelativeOffsetUs(Math.max(0, us - refStart));
            }}
            selectedTaskId={selectedTaskId}
            onSelectTask={setSelectedTaskId}
            recordingState="REFERENCE"
            accentOverride="#B6C8A7"
            compact
          />
        </div>

        <div className="border border-burnt/40 bg-slatebase/50 p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="tv-label text-burnt">INCIDENT EXECUTION ({incident.id})</span>
            <span className="font-mono text-[10px] text-critical">
              {incident.overrunUs !== null ? `+${incident.overrunUs} µs OVERRUN` : 'TIMEOUT'}
            </span>
          </div>
          <TimeCore
            tasks={tasks}
            intervals={incident.intervals}
            events={incident.events}
            windowStartUs={baseStart}
            windowEndUs={baseStart + spanUs}
            cursorUs={cursorUs}
            onCursorChange={(us) => {
              setIsPlaying(false);
              setRelativeOffsetUs(Math.max(0, us - baseStart));
            }}
            selectedTaskId={selectedTaskId}
            onSelectTask={setSelectedTaskId}
            activeIncident={incident}
            recordingState="INCIDENT"
            compact
          />
        </div>
      </div>

      {/* Linear Timeline Fallback */}
      <LinearTimeline
        tasks={tasks}
        intervals={incident.intervals}
        events={incident.events}
        windowStartUs={baseStart}
        windowEndUs={baseStart + spanUs}
        cursorUs={cursorUs}
        selectedEventId={firstDivergence?.id ?? null}
        onCursorChange={(us) => {
          setIsPlaying(false);
          setRelativeOffsetUs(Math.max(0, us - baseStart));
        }}
        onSelectEvent={() => {}}
      />
    </div>
  );
};
