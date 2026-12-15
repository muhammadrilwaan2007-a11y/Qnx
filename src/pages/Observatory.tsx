import React from 'react';
import { LeftInstrumentRail } from '../components/telemetry/LeftInstrumentRail';
import { RightEventRail } from '../components/telemetry/RightEventRail';
import { TimeCore } from '../components/visualization/TimeCore';
import { SystemFractureOverlay } from '../components/visualization/SystemFractureOverlay';
import { useExecutionStore } from '../stores/executionStore';
import { usePlaybackStore } from '../stores/playbackStore';
import { useSystemStore } from '../stores/systemStore';
import { useIncidentStore } from '../stores/incidentStore';
import { useSettingsStore } from '../stores/settingsStore';

export const Observatory: React.FC = () => {
  const {
    tasks,
    events,
    intervals,
    hiddenTaskIds,
    selectedTaskId,
    selectedEventId,
    windowStartUs,
    windowEndUs,
    selectTask,
    selectEvent,
  } = useExecutionStore();

  const {
    cursorUs,
    zoomLevel,
    mode,
    setCursorUs,
    setZoomLevel,
    setMode,
    resetViewport,
  } = usePlaybackStore();

  const recordingState = useSystemStore((s) => s.recordingState);
  const timeUnit = useSettingsStore((s) => s.timeUnit);
  const { incidents, fractureIncidentId, dismissFracture } = useIncidentStore();

  const fractureIncident =
    incidents.find((i) => i.id === fractureIncidentId) ?? null;

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-84px)]">
      <LeftInstrumentRail />

      {/* Center Dominant Time Core */}
      <section
        aria-label="Time Core Primary Visualization"
        className="flex-1 flex flex-col items-center justify-center p-4 md:p-6 relative min-w-0"
      >
        <div className="w-full max-w-[580px] flex items-center justify-between mb-1 px-2">
          <div>
            <h1 className="font-display text-sm font-semibold tracking-[0.12em] uppercase text-ivory">
              Temporal Observatory
            </h1>
            <p className="text-[11px] font-mono text-muted">
              Window {windowStartUs} – {windowEndUs} µs
            </p>
          </div>
          <div className="hidden sm:flex items-center gap-3 text-[10px] font-mono text-stone">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 bg-sage" /> Completed
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 bg-amber" /> Waiting
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 bg-burnt" /> Blocked
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 bg-critical" /> Violation
            </span>
          </div>
        </div>

        <TimeCore
          tasks={tasks}
          intervals={intervals}
          events={events}
          windowStartUs={windowStartUs}
          windowEndUs={windowEndUs}
          cursorUs={cursorUs}
          onCursorChange={(us) => {
            setMode('replay');
            setCursorUs(us);
          }}
          selectedTaskId={selectedTaskId}
          selectedEventId={selectedEventId}
          hiddenTaskIds={hiddenTaskIds}
          onSelectTask={selectTask}
          onSelectEvent={selectEvent}
          recordingState={recordingState}
          activeIncident={fractureIncident}
          fractured={Boolean(fractureIncident)}
          zoomLevel={zoomLevel}
          onZoomChange={setZoomLevel}
          onResetViewport={() => {
            resetViewport(windowStartUs);
            setMode('live');
          }}
          mode={mode}
          onModeChange={setMode}
          timeUnit={timeUnit}
        />
      </section>

      <RightEventRail />

      <SystemFractureOverlay
        incident={fractureIncident}
        onDismiss={dismissFracture}
      />
    </div>
  );
};
