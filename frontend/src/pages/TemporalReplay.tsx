import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertOctagon,
  ChevronLeft,
  ChevronRight,
  Flag,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  History,
} from 'lucide-react';
import { useIncidentStore } from '../stores/incidentStore';
import { useExecutionStore } from '../stores/executionStore';
import { usePlaybackStore } from '../stores/playbackStore';
import { useSettingsStore } from '../stores/settingsStore';
import { TimeCore } from '../components/visualization/TimeCore';
import { LinearTimeline } from '../components/playback/LinearTimeline';
import { EventInspector } from '../components/investigation/EventInspector';
import { EmptyState } from '../components/common/EmptyState';

const SPEEDS = [0.25, 0.5, 1, 2, 4];

export const TemporalReplay: React.FC = () => {
  const navigate = useNavigate();
  const { incidents, selectedIncidentId, selectIncident } = useIncidentStore();
  const { tasks } = useExecutionStore();
  const {
    isPlaying,
    cursorUs,
    speed,
    zoomLevel,
    setPlaying,
    setCursorUs,
    setSpeed,
    setZoomLevel,
  } = usePlaybackStore();
  const timeUnit = useSettingsStore((s) => s.timeUnit);

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const incident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0] ?? null,
    [incidents, selectedIncidentId]
  );

  const windowStartUs = useMemo(() => {
    if (!incident) return 0;
    return incident.windowStartUs ?? Math.max(0, (incident.events[0]?.timestampUs ?? 0) - 50);
  }, [incident]);

  const windowEndUs = useMemo(() => {
    if (!incident) return 1000;
    const lastTs = incident.events[incident.events.length - 1]?.timestampUs ?? windowStartUs + 1000;
    return incident.windowEndUs ?? Math.max(windowStartUs + 1000, lastTs + 60);
  }, [incident, windowStartUs]);

  // Initialize cursor at incident start when incident changes
  useEffect(() => {
    if (incident) {
      setCursorUs(windowStartUs);
      setPlaying(false);
      setSelectedEventId(incident.events[0]?.id ?? null);
    }
  }, [incident?.id, windowStartUs, setCursorUs, setPlaying]);

  // Smooth requestAnimationFrame replay
  const rafRef = useRef<number>(0);
  const lastFrameRef = useRef<number>(0);

  useEffect(() => {
    if (!isPlaying || !incident) return;

    lastFrameRef.current = performance.now();
    const span = Math.max(100, windowEndUs - windowStartUs);

    const step = (now: number) => {
      const dtSec = (now - lastFrameRef.current) / 1000;
      lastFrameRef.current = now;
      // Map 1000 µs recorded interval to ~6 seconds at 1x speed
      const advanceUs = (span / 6) * speed * dtSec;
      const current = usePlaybackStore.getState().cursorUs;
      const next = current + advanceUs;
      if (next >= windowEndUs) {
        setCursorUs(windowEndUs);
        setPlaying(false);
        return;
      }
      setCursorUs(Math.round(next));
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isPlaying, incident, speed, windowStartUs, windowEndUs, setCursorUs, setPlaying]);

  if (!incident) {
    return (
      <div className="p-6">
        <EmptyState
          icon={History}
          title="No Recorded Incident Selected"
          description="Capture an incident in the Fault Injection Lab or select one from the Memory Vault to reconstruct its execution timeline."
          actionLabel="Open Fault Lab"
          onAction={() => navigate('/laboratory')}
          secondaryLabel="Open Memory Vault"
          onSecondaryAction={() => navigate('/vault')}
        />
      </div>
    );
  }

  const sortedEvents = [...incident.events].sort((a, b) => a.timestampUs - b.timestampUs);
  const selectedEvent =
    sortedEvents.find((e) => e.id === selectedEventId) ??
    sortedEvents.find((e) => e.timestampUs >= cursorUs) ??
    sortedEvents[0] ??
    null;

  const jumpToEvent = (evId: string | undefined, ts: number | undefined) => {
    if (ts !== undefined) setCursorUs(ts);
    if (evId) setSelectedEventId(evId);
    setPlaying(false);
  };

  const stepEvent = (dir: -1 | 1) => {
    if (sortedEvents.length === 0) return;
    const idx = sortedEvents.findIndex((e) => e.id === selectedEvent?.id);
    const nextIdx = Math.max(0, Math.min(sortedEvents.length - 1, (idx === -1 ? 0 : idx) + dir));
    const target = sortedEvents[nextIdx];
    jumpToEvent(target.id, target.timestampUs);
  };

  const violationEvent = sortedEvents.find(
    (e) => e.type === 'DEADLINE_VIOLATION' || e.type === 'DEADLINE_MISS'
  );
  const nextAfterCursor = sortedEvents.find((e) => e.timestampUs > cursorUs);

  return (
    <div className={`p-4 md:p-6 space-y-4 max-w-[1600px] mx-auto ${fullscreen ? 'fixed inset-0 z-50 bg-obsidian overflow-y-auto' : ''}`}>
      {/* Compact incident header */}
      <div className="border border-hairline bg-slatebase/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <span className="tv-label">TEMPORAL REPLAY // EVENT RECONSTRUCTION</span>
            <h1 className="font-display text-base font-semibold text-ivory">
              Incident {incident.id} · {incident.faultType.replace('_', ' ').toUpperCase()}
            </h1>
          </div>
          <select
            aria-label="Select incident for replay"
            value={incident.id}
            onChange={(e) => selectIncident(e.target.value)}
            className="bg-obsidian border border-hairline px-2.5 py-1 text-xs font-mono text-ivory"
          >
            {incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.id} ({inc.affectedTaskId},{' '}
                {inc.overrunUs !== null ? `+${inc.overrunUs} µs` : 'TIMEOUT'})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono text-xs">
          <div>
            <span className="text-muted mr-1.5">EXPECTED</span>
            <span className="text-ivory">{incident.expectedDeadlineUs} µs</span>
          </div>
          <div>
            <span className="text-muted mr-1.5">ACTUAL</span>
            <span className="text-ivory">
              {incident.actualCompletionUs !== null ? `${incident.actualCompletionUs} µs` : 'UNFINISHED'}
            </span>
          </div>
          <div>
            <span className="text-muted mr-1.5">OVERRUN</span>
            <span className="text-critical font-semibold">
              {incident.overrunUs !== null ? `+${incident.overrunUs} µs` : 'TIMEOUT'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            aria-label={fullscreen ? 'Exit full screen' : 'Full screen replay'}
            className="p-1.5 border border-hairline bg-obsidian text-stone hover:text-ivory"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main grid: Time Core + Event Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 border border-hairline bg-slatebase/50 p-4 flex flex-col items-center">
          <TimeCore
            tasks={tasks}
            intervals={incident.intervals}
            events={incident.events}
            windowStartUs={windowStartUs}
            windowEndUs={windowEndUs}
            cursorUs={cursorUs}
            onCursorChange={(us) => {
              setPlaying(false);
              setCursorUs(us);
            }}
            selectedEventId={selectedEvent?.id ?? null}
            onSelectEvent={(id) => {
              setSelectedEventId(id);
              const found = sortedEvents.find((e) => e.id === id);
              if (found) setCursorUs(found.timestampUs);
            }}
            activeIncident={incident}
            recordingState="REPLAY"
            zoomLevel={zoomLevel}
            onZoomChange={setZoomLevel}
            onResetViewport={() => {
              setZoomLevel(1);
              setCursorUs(windowStartUs);
              setPlaying(false);
            }}
            timeUnit={timeUnit}
            label="RECONSTRUCTED TRACE"
          />

          {/* Playback transport controls */}
          <div className="w-full border-t border-hairline pt-3 mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPlaying(!isPlaying)}
                className="px-3 py-1.5 bg-burnt text-obsidian font-mono text-xs font-medium uppercase inline-flex items-center gap-1.5 hover:bg-burnt/90"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => jumpToEvent(sortedEvents[0]?.id, windowStartUs)}
                className="p-1.5 border border-hairline bg-obsidian text-stone hover:text-ivory"
                title="Restart Replay"
                aria-label="Restart Replay"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => stepEvent(-1)}
                className="p-1.5 border border-hairline bg-obsidian text-stone hover:text-ivory"
                title="Step Backward"
                aria-label="Step Backward"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => stepEvent(1)}
                className="p-1.5 border border-hairline bg-obsidian text-stone hover:text-ivory"
                title="Step Forward"
                aria-label="Step Forward"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  jumpToEvent(violationEvent?.id, violationEvent?.timestampUs ?? windowEndUs)
                }
                className="px-2.5 py-1.5 border border-hairline bg-obsidian text-[11px] font-mono text-amber hover:text-ivory inline-flex items-center gap-1"
              >
                <Flag className="w-3 h-3" />
                Deadline
              </button>
              <button
                type="button"
                onClick={() =>
                  jumpToEvent(violationEvent?.id, violationEvent?.timestampUs ?? windowEndUs)
                }
                className="px-2.5 py-1.5 border border-critical/40 bg-critical/10 text-[11px] font-mono text-critical hover:bg-critical/20 inline-flex items-center gap-1"
              >
                <AlertOctagon className="w-3 h-3" />
                Failure
              </button>
              <button
                type="button"
                onClick={() =>
                  nextAfterCursor && jumpToEvent(nextAfterCursor.id, nextAfterCursor.timestampUs)
                }
                className="px-2.5 py-1.5 border border-hairline bg-obsidian text-[11px] font-mono text-stone hover:text-ivory inline-flex items-center gap-1"
              >
                <SkipForward className="w-3 h-3" />
                Next Event
              </button>
            </div>

            <div className="flex items-center gap-1 font-mono text-[11px]">
              <span className="text-muted mr-1">SPEED</span>
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  className={`px-2 py-1 border ${
                    speed === s
                      ? 'border-burnt bg-burnt/15 text-ivory'
                      : 'border-hairline bg-obsidian text-stone hover:text-ivory'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>
          <div className="w-full text-[10px] font-mono text-muted mt-1.5 flex justify-between">
            <span>Note: Replay reconstructs recorded trace events; it does not perform QNX process-state rollback.</span>
            <span>Visual speed {speed}x ≠ recorded µs</span>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <EventInspector event={selectedEvent} tasks={tasks} />

          <div className="border border-hairline bg-slatebase/80 p-4 space-y-2">
            <span className="tv-label">RECORDED SEQUENCE ({sortedEvents.length})</span>
            <div className="max-h-64 overflow-y-auto space-y-1 font-mono text-[11px]">
              {sortedEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => jumpToEvent(ev.id, ev.timestampUs)}
                  className={`w-full px-2.5 py-1.5 border text-left flex items-center justify-between ${
                    selectedEvent?.id === ev.id
                      ? 'border-burnt bg-burnt/15 text-ivory'
                      : 'border-hairline/60 bg-obsidian/50 text-stone hover:text-ivory'
                  }`}
                >
                  <span className="truncate">
                    {ev.type} · {ev.taskId}
                  </span>
                  <span className="text-[10px] text-muted">{ev.timestampUs} µs</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Linear Timeline synchronized below */}
      <LinearTimeline
        tasks={tasks}
        intervals={incident.intervals}
        events={incident.events}
        windowStartUs={windowStartUs}
        windowEndUs={windowEndUs}
        cursorUs={cursorUs}
        selectedEventId={selectedEvent?.id ?? null}
        onCursorChange={(us) => {
          setPlaying(false);
          setCursorUs(us);
        }}
        onSelectEvent={(id) => {
          setSelectedEventId(id);
        }}
        zoomLevel={zoomLevel}
      />
    </div>
  );
};
