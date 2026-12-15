import React from 'react';
import { motion } from 'framer-motion';
import type { ExecutionEvent, Incident } from '../../types';

interface FailureDNAProps {
  incident: Incident;
  selectedEventId: string | null;
  cursorUs?: number;
  onSelectEvent: (eventId: string) => void;
}

export const FailureDNA: React.FC<FailureDNAProps> = ({
  incident,
  selectedEventId,
  cursorUs,
  onSelectEvent,
}) => {
  const events = incident.events;
  const rowHeight = 56;
  const height = Math.max(240, events.length * rowHeight + 48);
  const width = 460;
  const leftX = 120;
  const rightX = 340;

  const isResourceOrIpc = (e: ExecutionEvent) =>
    e.type === 'MUTEX_ACQUIRE' ||
    e.type === 'MUTEX_RELEASE' ||
    e.type === 'IPC_SEND' ||
    e.type === 'IPC_RECEIVE' ||
    e.type === 'TASK_BLOCKED';

  const primaryPoints: string[] = [];
  const secondaryPoints: string[] = [];

  events.forEach((_ev, idx) => {
    const y = 36 + idx * rowHeight;
    const wave = Math.sin(idx * 0.75) * 18;
    const x1 = leftX + wave;
    const x2 = rightX - wave;
    primaryPoints.push(`${x1},${y}`);
    secondaryPoints.push(`${x2},${y}`);
  });

  return (
    <div className="border border-hairline bg-slatebase/80 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
        <div>
          <span className="tv-label">FAILURE DNA // INCIDENT {incident.id}</span>
          <p className="text-[11px] text-stone mt-0.5">
            Chronological execution strand &amp; resource/IPC dependency helix
          </p>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono text-stone">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-px bg-ivory inline-block" /> Observed Link
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t border-dashed border-amber inline-block" /> Inferred Dependency
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[360px] h-auto"
          role="img"
          aria-label={`Failure DNA sequence for incident ${incident.id}`}
        >
          {/* Primary and Secondary DNA Strands */}
          {primaryPoints.length > 1 && (
            <>
              <motion.polyline
                fill="none"
                stroke="#F0EDE5"
                strokeOpacity={0.35}
                strokeWidth={1.5}
                points={primaryPoints.join(' ')}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.6, ease: 'easeOut' }}
              />
              <motion.polyline
                fill="none"
                stroke="#888B90"
                strokeOpacity={0.35}
                strokeWidth={1.5}
                points={secondaryPoints.join(' ')}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.6, delay: 0.1, ease: 'easeOut' }}
              />
            </>
          )}

          {/* Cross-connections & event nodes */}
          {events.map((ev, idx) => {
            const y = 36 + idx * rowHeight;
            const wave = Math.sin(idx * 0.75) * 18;
            const x1 = leftX + wave;
            const x2 = rightX - wave;
            const onSecondary = isResourceOrIpc(ev);
            const nodeX = onSecondary ? x2 : x1;
            const isDirectEvidence = ev.relatedEventIds.length > 0;
            const isViolation = ev.type === 'DEADLINE_VIOLATION';
            const isCapture = ev.type === 'INCIDENT_CAPTURED';
            const isSelected = selectedEventId === ev.id;
            const isReached = cursorUs === undefined || ev.timestampUs <= cursorUs;

            const nodeColor = isViolation
              ? '#FF493D'
              : isCapture
                ? '#F56835'
                : ev.type === 'TASK_BLOCKED'
                  ? '#F56835'
                  : ev.type === 'MUTEX_ACQUIRE'
                    ? '#D9A441'
                    : '#B6C8A7';

            return (
              <g
                key={ev.id}
                opacity={isReached ? 1 : 0.35}
                className="cursor-pointer"
                onClick={() => onSelectEvent(ev.id)}
              >
                {/* Rung connection */}
                <line
                  x1={x1}
                  y1={y}
                  x2={x2}
                  y2={y}
                  stroke={isViolation ? '#FF493D' : isDirectEvidence ? '#92948F' : '#D9A441'}
                  strokeWidth={isSelected ? 1.8 : 1}
                  strokeDasharray={isDirectEvidence ? undefined : '4 3'}
                />

                {/* Timestamp */}
                <text
                  x={12}
                  y={y + 3}
                  className="fill-muted font-mono text-[9.5px]"
                >
                  {ev.timestampUs} µs
                </text>

                {/* Node */}
                <circle
                  cx={nodeX}
                  cy={y}
                  r={isSelected ? 7.5 : isViolation ? 6.5 : 5}
                  fill="#0B0C0E"
                  stroke={nodeColor}
                  strokeWidth={isSelected || isViolation ? 2.2 : 1.6}
                />

                {/* Event label */}
                <text
                  x={onSecondary ? x2 + 14 : x1 - 12}
                  y={y - 2}
                  textAnchor={onSecondary ? 'start' : 'end'}
                  className={`font-mono text-[9.5px] ${
                    isViolation ? 'fill-critical' : 'fill-ivory'
                  }`}
                >
                  {ev.type}
                </text>
                <text
                  x={onSecondary ? x2 + 14 : x1 - 12}
                  y={y + 10}
                  textAnchor={onSecondary ? 'start' : 'end'}
                  className="fill-stone font-mono text-[8.5px]"
                >
                  {ev.taskId}
                  {ev.resourceId ? ` · ${ev.resourceId}` : ''}
                  {ev.channelId ? ` · ${ev.channelId}` : ''}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
