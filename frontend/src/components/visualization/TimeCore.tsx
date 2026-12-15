import React, { useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Radio, History } from 'lucide-react';
import type { ExecutionEvent, ExecutionInterval, Incident, Task, TaskState } from '../../types';
import { formatMicros, type TimeUnit } from '../../utils/formatters';

interface TimeCoreProps {
  tasks: Task[];
  intervals: ExecutionInterval[];
  events: ExecutionEvent[];
  windowStartUs: number;
  windowEndUs: number;
  cursorUs: number;
  onCursorChange?: (us: number) => void;
  selectedTaskId?: string | null;
  selectedEventId?: string | null;
  hiddenTaskIds?: string[];
  onSelectTask?: (taskId: string | null) => void;
  onSelectEvent?: (eventId: string | null) => void;
  recordingState?: string;
  activeIncident?: Incident | null;
  fractured?: boolean;
  zoomLevel?: number;
  onZoomChange?: (zoom: number) => void;
  onResetViewport?: () => void;
  mode?: 'live' | 'replay';
  onModeChange?: (mode: 'live' | 'replay') => void;
  timeUnit?: TimeUnit;
  accentOverride?: string;
  compact?: boolean;
  label?: string;
}

const STATE_COLOR: Record<TaskState, string> = {
  running: '#F0EDE5',
  completed: '#B6C8A7',
  waiting: '#D9A441',
  blocked: '#F56835',
  deadline_violation: '#FF493D',
  idle: '#292C2E',
};

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const clampedEnd = Math.min(startAngle + 359.5, Math.max(startAngle + 0.8, endAngle));
  const start = polarToCartesian(cx, cy, r, clampedEnd);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = clampedEnd - startAngle <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export const TimeCore: React.FC<TimeCoreProps> = ({
  tasks,
  intervals,
  events,
  windowStartUs,
  windowEndUs,
  cursorUs,
  onCursorChange,
  selectedTaskId = null,
  selectedEventId = null,
  hiddenTaskIds = [],
  onSelectTask,
  onSelectEvent,
  recordingState = 'recording',
  activeIncident = null,
  fractured = false,
  zoomLevel = 1,
  onZoomChange,
  onResetViewport,
  mode = 'live',
  onModeChange,
  timeUnit = 'us',
  accentOverride,
  compact = false,
  label,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hoveredArc, setHoveredArc] = useState<{
    interval: ExecutionInterval;
    task: Task;
    x: number;
    y: number;
  } | null>(null);

  const size = 560;
  const cx = size / 2;
  const cy = size / 2;
  const outerScaleRadius = 248;
  const innerCoreRadius = 78;

  const spanUs = Math.max(100, (windowEndUs - windowStartUs) / Math.max(1, zoomLevel));
  const viewStartUs = windowStartUs;
  const viewEndUs = windowStartUs + spanUs;

  const usToAngle = (us: number): number => {
    const ratio = (us - viewStartUs) / Math.max(1, viewEndUs - viewStartUs);
    return Math.max(0, Math.min(360, ratio * 360));
  };

  const visibleTasks = useMemo(
    () => tasks.filter((t) => !hiddenTaskIds.includes(t.id)),
    [tasks, hiddenTaskIds]
  );

  const ringRadii = useMemo(() => {
    const count = Math.max(1, visibleTasks.length);
    const available = outerScaleRadius - 28 - (innerCoreRadius + 16);
    const step = available / count;
    return new Map(
      visibleTasks.map((t, i) => [t.id, outerScaleRadius - 28 - i * step])
    );
  }, [visibleTasks]);

  const ticks = useMemo(() => {
    const items: Array<{ angle: number; major: boolean; label?: string }> = [];
    for (let i = 0; i < 72; i++) {
      const angle = i * 5;
      const major = i % 6 === 0;
      const tickUs = Math.round(viewStartUs + (angle / 360) * spanUs);
      items.push({
        angle,
        major,
        label: major ? `${tickUs}` : undefined,
      });
    }
    return items;
  }, [viewStartUs, spanUs]);

  const ipcChords = useMemo(() => {
    const sends = events.filter(
      (e) =>
        e.type === 'IPC_SEND' &&
        e.timestampUs >= viewStartUs &&
        e.timestampUs <= viewEndUs
    );
    const chords: Array<{
      id: string;
      d: string;
      isSelected: boolean;
    }> = [];

    for (const send of sends) {
      const recv = events.find(
        (e) =>
          e.type === 'IPC_RECEIVE' &&
          (e.relatedEventIds.includes(send.id) ||
            (e.channelId && e.channelId === send.channelId && e.timestampUs >= send.timestampUs))
      );
      if (!recv) continue;
      const r1 = ringRadii.get(send.taskId);
      const r2 = ringRadii.get(recv.taskId);
      if (!r1 || !r2) continue;
      const p1 = polarToCartesian(cx, cy, r1, usToAngle(send.timestampUs));
      const p2 = polarToCartesian(cx, cy, r2, usToAngle(recv.timestampUs));
      chords.push({
        id: `${send.id}-${recv.id}`,
        d: `M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`,
        isSelected: selectedEventId === send.id || selectedEventId === recv.id,
      });
    }
    return chords;
  }, [events, ringRadii, selectedEventId, viewStartUs, viewEndUs]);

  const handlePointerToCursor = (clientX: number, clientY: number) => {
    if (!svgRef.current || !onCursorChange) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * size - cx;
    const py = ((clientY - rect.top) / rect.height) * size - cy;
    let deg = (Math.atan2(py, px) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    const nextUs = Math.round(viewStartUs + (deg / 360) * spanUs);
    onCursorChange(nextUs);
  };

  const cursorAngle = usToAngle(cursorUs);
  const cursorOuter = polarToCartesian(cx, cy, outerScaleRadius + 6, cursorAngle);
  const cursorInner = polarToCartesian(cx, cy, innerCoreRadius + 4, cursorAngle);

  return (
    <div className="relative flex flex-col items-center justify-center w-full select-none">
      {/* Top micro-toolbar */}
      {!compact && (
        <div className="w-full max-w-[580px] flex flex-wrap items-center justify-between gap-2 mb-2 px-2">
          <div className="flex items-center gap-1.5">
            {onModeChange && (
              <div className="inline-flex border border-hairline bg-slatebase p-0.5 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => onModeChange('live')}
                  className={`px-2 py-0.5 flex items-center gap-1 uppercase transition-colors ${
                    mode === 'live'
                      ? 'bg-elevated text-ivory border border-hairline'
                      : 'text-stone hover:text-ivory'
                  }`}
                >
                  <Radio className="w-2.5 h-2.5 text-burnt" />
                  Live
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('replay')}
                  className={`px-2 py-0.5 flex items-center gap-1 uppercase transition-colors ${
                    mode === 'replay'
                      ? 'bg-elevated text-ivory border border-hairline'
                      : 'text-stone hover:text-ivory'
                  }`}
                >
                  <History className="w-2.5 h-2.5 text-amber" />
                  Replay
                </button>
              </div>
            )}
            {label && <span className="tv-label">{label}</span>}
          </div>

          <div className="flex items-center gap-1">
            {onZoomChange && (
              <>
                <button
                  type="button"
                  onClick={() => onZoomChange(Math.max(1, zoomLevel / 1.5))}
                  aria-label="Zoom out time window"
                  className="p-1 border border-hairline bg-slatebase text-stone hover:text-ivory transition-colors"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 font-mono text-[10px] text-stone">
                  {zoomLevel.toFixed(1)}x
                </span>
                <button
                  type="button"
                  onClick={() => onZoomChange(Math.min(8, zoomLevel * 1.5))}
                  aria-label="Zoom in time window"
                  className="p-1 border border-hairline bg-slatebase text-stone hover:text-ivory transition-colors"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {onResetViewport && (
              <button
                type="button"
                onClick={onResetViewport}
                aria-label="Reset viewport"
                className="p-1 border border-hairline bg-slatebase text-stone hover:text-ivory transition-colors"
                title="Reset Viewport"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main SVG Instrument */}
      <div className="relative w-full max-w-[560px] aspect-square flex items-center justify-center tv-core-radial">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${size} ${size}`}
          className="w-full h-full overflow-visible"
          role="img"
          aria-label="Time Core circular real-time task execution visualization"
          onPointerDown={(e) => {
            if (!onCursorChange) return;
            setDragging(true);
            handlePointerToCursor(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (dragging) {
              handlePointerToCursor(e.clientX, e.clientY);
            }
          }}
          onPointerUp={() => setDragging(false)}
          onPointerLeave={() => {
            setDragging(false);
            setHoveredArc(null);
          }}
        >
          {/* Outer measurement ring */}
          <circle
            cx={cx}
            cy={cy}
            r={outerScaleRadius}
            fill="none"
            stroke="#292C2E"
            strokeWidth="1"
          />

          {/* Scale ticks */}
          {ticks.map((t, idx) => {
            const p1 = polarToCartesian(cx, cy, outerScaleRadius, t.angle);
            const p2 = polarToCartesian(
              cx,
              cy,
              outerScaleRadius + (t.major ? 9 : 4),
              t.angle
            );
            const pLabel = polarToCartesian(cx, cy, outerScaleRadius + 20, t.angle);
            return (
              <g key={idx}>
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={t.major ? '#92948F' : '#292C2E'}
                  strokeWidth={t.major ? 1.2 : 0.8}
                />
                {t.major && t.label && !compact && (
                  <text
                    x={pLabel.x}
                    y={pLabel.y}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className="fill-muted font-mono text-[8.5px]"
                  >
                    {t.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* IPC relationship chords */}
          <g opacity={0.55}>
            {ipcChords.map((ch) => (
              <path
                key={ch.id}
                d={ch.d}
                fill="none"
                stroke={ch.isSelected ? '#F56835' : '#888B90'}
                strokeWidth={ch.isSelected ? 1.6 : 0.8}
                strokeDasharray={ch.isSelected ? undefined : '3 3'}
              />
            ))}
          </g>

          {/* Concentric task tracks & execution intervals */}
          {visibleTasks.map((task) => {
            const r = ringRadii.get(task.id) ?? 120;
            const isDimmed =
              (selectedTaskId && selectedTaskId !== task.id) ||
              (fractured && activeIncident && activeIncident.affectedTaskId !== task.id);

            const taskIntervals = intervals.filter(
              (iv) =>
                iv.taskId === task.id &&
                iv.endUs >= viewStartUs &&
                iv.startUs <= viewEndUs
            );

            return (
              <g
                key={task.id}
                opacity={isDimmed ? 0.25 : 1}
                className="transition-opacity duration-200"
              >
                {/* Track */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke="#1C1F22"
                  strokeWidth={compact ? 8 : 11}
                  onClick={() =>
                    onSelectTask?.(selectedTaskId === task.id ? null : task.id)
                  }
                  className="cursor-pointer"
                />

                {/* Task label at 0 deg */}
                {!compact && (
                  <text
                    x={cx + 6}
                    y={cy - r + 3}
                    className="fill-stone font-mono text-[8.5px] pointer-events-none"
                  >
                    {task.id} · P{task.priority}
                  </text>
                )}

                {/* Execution arcs */}
                {taskIntervals.map((iv) => {
                  const sAngle = usToAngle(Math.max(viewStartUs, iv.startUs));
                  const eAngle = usToAngle(Math.min(viewEndUs, iv.endUs));
                  const strokeColor =
                    accentOverride && iv.state === 'completed'
                      ? accentOverride
                      : STATE_COLOR[iv.state] || '#F0EDE5';
                  const isViolation = iv.state === 'deadline_violation';
                  const isSelected =
                    selectedEventId !== null && iv.eventIds.includes(selectedEventId);

                  return (
                    <path
                      key={iv.id}
                      d={describeArc(cx, cy, r, sAngle, eAngle)}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isSelected || isViolation ? (compact ? 10 : 13) : compact ? 8 : 11}
                      strokeDasharray={iv.state === 'waiting' ? '4 3' : undefined}
                      className="cursor-pointer transition-all duration-150"
                      onMouseEnter={(e) => {
                        setHoveredArc({
                          interval: iv,
                          task,
                          x: e.clientX,
                          y: e.clientY,
                        });
                      }}
                      onMouseLeave={() => setHoveredArc(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTask?.(task.id);
                        if (iv.eventIds[0]) {
                          onSelectEvent?.(iv.eventIds[0]);
                        }
                      }}
                    />
                  );
                })}
              </g>
            );
          })}

          {/* Incident / Deadline violation markers */}
          {events
            .filter(
              (e) =>
                (e.type === 'DEADLINE_VIOLATION' || e.type === 'INCIDENT_CAPTURED') &&
                e.timestampUs >= viewStartUs &&
                e.timestampUs <= viewEndUs
            )
            .map((ev) => {
              const r = ringRadii.get(ev.taskId) ?? outerScaleRadius - 28;
              const angle = usToAngle(ev.timestampUs);
              const pos = polarToCartesian(cx, cy, r, angle);
              return (
                <g
                  key={ev.id}
                  className="cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectEvent?.(ev.id);
                  }}
                >
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={6}
                    fill="#0B0C0E"
                    stroke={ev.type === 'DEADLINE_VIOLATION' ? '#FF493D' : '#F56835'}
                    strokeWidth={2}
                  />
                  <circle
                    cx={pos.x}
                    cy={pos.y}
                    r={2.2}
                    fill={ev.type === 'DEADLINE_VIOLATION' ? '#FF493D' : '#F56835'}
                  />
                </g>
              );
            })}

          {/* Radial playback cursor */}
          <g className="pointer-events-none">
            <line
              x1={cursorInner.x}
              y1={cursorInner.y}
              x2={cursorOuter.x}
              y2={cursorOuter.y}
              stroke="#F56835"
              strokeWidth={1.6}
            />
            <circle cx={cursorOuter.x} cy={cursorOuter.y} r={3.5} fill="#F56835" />
          </g>

          {/* Central Instrument Core */}
          <circle
            cx={cx}
            cy={cy}
            r={innerCoreRadius}
            fill="#101214"
            stroke={fractured ? '#FF493D' : '#292C2E'}
            strokeWidth={fractured ? 2 : 1.2}
          />
          <circle
            cx={cx}
            cy={cy}
            r={innerCoreRadius - 8}
            fill="none"
            stroke="#292C2E"
            strokeDasharray="2 4"
            strokeWidth={0.8}
          />

          <text
            x={cx}
            y={cy - 24}
            textAnchor="middle"
            className="fill-muted font-mono text-[9px] uppercase tracking-[0.18em]"
          >
            {activeIncident ? `INCIDENT ${activeIncident.id}` : recordingState.toUpperCase()}
          </text>
          <text
            x={cx}
            y={cy + 2}
            textAnchor="middle"
            className="fill-ivory font-mono text-[17px] font-semibold tabular-nums"
          >
            {formatMicros(cursorUs, timeUnit)}
          </text>
          <text
            x={cx}
            y={cy + 24}
            textAnchor="middle"
            className={`font-mono text-[10px] ${
              activeIncident ? 'fill-critical' : 'fill-sage'
            }`}
          >
            {activeIncident
              ? `+${activeIncident.overrunUs} µs OVERRUN`
              : selectedTaskId
                ? `FOCUS: ${selectedTaskId}`
                : 'NOMINAL EXECUTION'}
          </text>
        </svg>

        {/* Keyboard-accessible cursor slider */}
        {onCursorChange && !compact && (
          <div className="sr-only">
            <label htmlFor="timecore-cursor-slider">Playback cursor microseconds</label>
            <input
              id="timecore-cursor-slider"
              type="range"
              min={viewStartUs}
              max={viewEndUs}
              value={cursorUs}
              onChange={(e) => onCursorChange(Number(e.target.value))}
            />
          </div>
        )}
      </div>

      {/* Hover Tooltip */}
      {hoveredArc && (
        <div
          className="fixed z-50 pointer-events-none border border-hairline bg-elevated/95 p-2.5 text-[11px] font-mono shadow-2xl space-y-1 min-w-[220px]"
          style={{
            left: Math.min(window.innerWidth - 250, hoveredArc.x + 14),
            top: Math.min(window.innerHeight - 180, hoveredArc.y + 14),
          }}
        >
          <div className="flex items-center justify-between border-b border-hairline pb-1">
            <span className="text-ivory font-semibold">{hoveredArc.task.name}</span>
            <span className="text-burnt uppercase">{hoveredArc.interval.state}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px]">
            <span className="text-muted">START</span>
            <span className="text-ivory text-right">{hoveredArc.interval.startUs} µs</span>
            <span className="text-muted">END</span>
            <span className="text-ivory text-right">{hoveredArc.interval.endUs} µs</span>
            <span className="text-muted">DURATION</span>
            <span className="text-ivory text-right">
              {hoveredArc.interval.endUs - hoveredArc.interval.startUs} µs
            </span>
            <span className="text-muted">PRIORITY</span>
            <span className="text-ivory text-right">P{hoveredArc.task.priority}</span>
            <span className="text-muted">DEADLINE</span>
            <span className="text-ivory text-right">{hoveredArc.task.deadlineUs} µs</span>
          </div>
        </div>
      )}
    </div>
  );
};
