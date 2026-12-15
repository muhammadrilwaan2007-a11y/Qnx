import React from 'react';
import type { ExecutionEvent, ExecutionInterval, Task, TaskState } from '../../types';

interface LinearTimelineProps {
  tasks: Task[];
  intervals: ExecutionInterval[];
  events: ExecutionEvent[];
  windowStartUs: number;
  windowEndUs: number;
  cursorUs: number;
  selectedEventId: string | null;
  onCursorChange: (us: number) => void;
  onSelectEvent: (eventId: string) => void;
  zoomLevel?: number;
}

const LANE_COLOR: Record<TaskState, string> = {
  running: 'bg-ivory',
  completed: 'bg-sage',
  waiting: 'bg-amber/80',
  blocked: 'bg-burnt',
  deadline_violation: 'bg-critical',
  idle: 'bg-hairline',
};

export const LinearTimeline: React.FC<LinearTimelineProps> = ({
  tasks,
  intervals,
  events,
  windowStartUs,
  windowEndUs,
  cursorUs,
  selectedEventId,
  onCursorChange,
  onSelectEvent,
  zoomLevel = 1,
}) => {
  const spanUs = Math.max(100, (windowEndUs - windowStartUs) / Math.max(1, zoomLevel));
  const viewEndUs = windowStartUs + spanUs;

  const toPct = (us: number) =>
    Math.max(0, Math.min(100, ((us - windowStartUs) / spanUs) * 100));

  const cursorPct = toPct(cursorUs);

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onCursorChange(Math.round(windowStartUs + ratio * spanUs));
  };

  return (
    <div className="border border-hairline bg-slatebase/80 p-3 space-y-2">
      <div className="flex items-center justify-between text-[10px] font-mono text-muted">
        <span>LINEAR EXECUTION TIMELINE (RECONSTRUCTED TRACE)</span>
        <span>
          {windowStartUs} µs → {Math.round(viewEndUs)} µs
        </span>
      </div>

      <div
        className="relative space-y-1.5 select-none cursor-crosshair"
        onClick={handleTrackClick}
      >
        {/* Playback cursor line */}
        <div
          className="absolute top-0 bottom-0 w-px bg-burnt z-20 pointer-events-none"
          style={{ left: `calc(112px + (100% - 112px) * ${cursorPct / 100})` }}
        />

        {tasks.map((task) => {
          const taskIntervals = intervals.filter(
            (iv) =>
              iv.taskId === task.id &&
              iv.endUs >= windowStartUs &&
              iv.startUs <= viewEndUs
          );
          const taskEvents = events.filter(
            (ev) =>
              ev.taskId === task.id &&
              ev.timestampUs >= windowStartUs &&
              ev.timestampUs <= viewEndUs
          );

          return (
            <div key={task.id} className="flex items-center gap-2 h-7">
              <div className="w-28 shrink-0 font-mono text-[10px] text-stone truncate pr-2">
                <span className="text-ivory">{task.id}</span> · P{task.priority}
              </div>

              <div className="relative flex-1 h-5 bg-obsidian border border-hairline/70 overflow-hidden">
                {taskIntervals.map((iv) => {
                  const left = toPct(Math.max(windowStartUs, iv.startUs));
                  const right = toPct(Math.min(viewEndUs, iv.endUs));
                  const width = Math.max(1, right - left);
                  const isSelected =
                    selectedEventId !== null && iv.eventIds.includes(selectedEventId);

                  return (
                    <button
                      key={iv.id}
                      type="button"
                      title={`${task.name}: ${iv.state} (${iv.startUs}–${iv.endUs} µs)`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCursorChange(iv.startUs);
                        if (iv.eventIds[0]) onSelectEvent(iv.eventIds[0]);
                      }}
                      className={`absolute top-0.5 bottom-0.5 ${LANE_COLOR[iv.state]} ${
                        isSelected ? 'ring-1 ring-ivory' : ''
                      } opacity-90 hover:opacity-100`}
                      style={{ left: `${left}%`, width: `${width}%` }}
                    />
                  );
                })}

                {taskEvents
                  .filter(
                    (ev) =>
                      ev.type === 'DEADLINE_VIOLATION' ||
                      ev.type === 'IPC_SEND' ||
                      ev.type === 'IPC_RECEIVE'
                  )
                  .map((ev) => {
                    const left = toPct(ev.timestampUs);
                    const isViolation = ev.type === 'DEADLINE_VIOLATION';
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        title={`${ev.type} @ ${ev.timestampUs} µs`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCursorChange(ev.timestampUs);
                          onSelectEvent(ev.id);
                        }}
                        className={`absolute top-0 bottom-0 w-1.5 z-10 ${
                          isViolation ? 'bg-critical' : 'bg-silver'
                        }`}
                        style={{ left: `${left}%` }}
                      />
                    );
                  })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
