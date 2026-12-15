import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ExecutionEvent, Task } from '../../types';

interface EventInspectorProps {
  event: ExecutionEvent | null;
  tasks: Task[];
}

export const EventInspector: React.FC<EventInspectorProps> = ({ event, tasks }) => {
  const [showRaw, setShowRaw] = useState(false);

  if (!event) {
    return (
      <div className="border border-hairline bg-slatebase/80 p-4 text-xs font-mono text-muted">
        Select an execution arc, DNA node, or timeline marker to inspect recorded event telemetry.
      </div>
    );
  }

  const task = tasks.find((t) => t.id === event.taskId);

  const rows: Array<[string, string]> = [
    ['EVENT ID', event.id],
    ['TASK ID', event.taskId],
    ['TASK NAME', task?.name ?? 'Unknown'],
    ['TIMESTAMP', `${event.timestampUs} µs`],
    ['PRIORITY', `P${event.priority}`],
    ['DURATION', event.durationUs !== undefined ? `${event.durationUs} µs` : '—'],
    ['EVENT TYPE', event.type],
    ['RESOURCE ID', event.resourceId ?? '—'],
    ['IPC CHANNEL', event.channelId ?? '—'],
    ['INCIDENT', event.incidentId ?? '—'],
    ['DATA SOURCE', event.source.toUpperCase()],
  ];

  return (
    <div className="border border-hairline bg-slatebase/80 p-4 space-y-3">
      <div className="flex items-center justify-between border-b border-hairline pb-2">
        <span className="tv-label">EVENT INSPECTOR</span>
        <span className="font-mono text-[10px] text-burnt">{event.id}</span>
      </div>

      <div className="space-y-1.5 font-mono text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-muted">{k}</span>
            <span className="text-ivory text-right truncate">{v}</span>
          </div>
        ))}
      </div>

      {event.detail && (
        <div className="p-2 border border-hairline bg-obsidian text-[11px] font-mono text-stone">
          {event.detail}
        </div>
      )}

      <div className="border-t border-hairline pt-2">
        <button
          type="button"
          onClick={() => setShowRaw((s) => !s)}
          className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-stone hover:text-ivory"
        >
          {showRaw ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
          Raw Event Payload (JSON)
        </button>
        {showRaw && (
          <pre className="mt-2 p-2.5 bg-obsidian border border-hairline text-[10px] font-mono text-stone overflow-x-auto max-h-48">
            {JSON.stringify(event, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
};
