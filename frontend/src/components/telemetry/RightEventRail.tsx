import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useExecutionStore } from '../../stores/executionStore';
import { usePlaybackStore } from '../../stores/playbackStore';
import type { EventType } from '../../types';

const EVENT_COLORS: Record<EventType, string> = {
  TASK_RELEASE: 'text-stone',
  TASK_START: 'text-ivory',
  TASK_COMPLETE: 'text-sage',
  TASK_BLOCKED: 'text-burnt',
  TASK_RESUMED: 'text-sage',
  IPC_SEND: 'text-silver',
  IPC_RECEIVE: 'text-silver',
  IPC_REPLY: 'text-silver',
  IPC_TIMEOUT: 'text-critical',
  MUTEX_WAIT: 'text-amber',
  MUTEX_ACQUIRE: 'text-amber',
  MUTEX_RELEASE: 'text-sage',
  DEADLINE_VIOLATION: 'text-critical',
  DEADLINE_MISS: 'text-critical',
  WATCHDOG_TIMEOUT: 'text-critical',
  FAULT_INJECTED: 'text-amber',
  INCIDENT_CAPTURED: 'text-burnt font-semibold',
  RECORDER_STARTED: 'text-sage',
  RECORDER_PAUSED: 'text-amber',
  RECORDER_STOPPED: 'text-stone',
  BUFFER_OVERFLOW: 'text-critical',
};

export const RightEventRail: React.FC = () => {
  const { events, tasks, selectedEventId, selectEvent, selectTask } =
    useExecutionStore();
  const { setCursorUs, setMode } = usePlaybackStore();

  const [autoScroll, setAutoScroll] = useState(true);
  const [taskFilter, setTaskFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const listRef = useRef<HTMLDivElement | null>(null);

  const filteredEvents = useMemo(() => {
    return events
      .filter((e) => (taskFilter === 'ALL' ? true : e.taskId === taskFilter))
      .filter((e) => (typeFilter === 'ALL' ? true : e.type === typeFilter))
      .slice(-80);
  }, [events, taskFilter, typeFilter]);

  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [filteredEvents, autoScroll]);

  return (
    <aside
      aria-label="Real-Time Event Stream"
      className="w-full lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-l border-hairline bg-slatebase/70 p-4 flex flex-col gap-3 shrink-0 max-h-[540px] lg:max-h-[calc(100vh-110px)]"
    >
      <div className="flex items-center justify-between border-b border-hairline pb-2">
        <span className="tv-label">EVENT STREAM ({filteredEvents.length})</span>
        <button
          type="button"
          onClick={() => setAutoScroll((s) => !s)}
          className="inline-flex items-center gap-1 px-2 py-0.5 border border-hairline bg-obsidian text-[10px] font-mono text-stone hover:text-ivory"
        >
          {autoScroll ? (
            <>
              <Pause className="w-2.5 h-2.5 text-burnt" />
              PAUSE SCROLL
            </>
          ) : (
            <>
              <Play className="w-2.5 h-2.5 text-sage" />
              AUTO SCROLL
            </>
          )}
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 gap-2">
        <select
          aria-label="Filter events by task"
          value={taskFilter}
          onChange={(e) => setTaskFilter(e.target.value)}
          className="bg-obsidian border border-hairline px-2 py-1 text-[11px] font-mono text-ivory focus:outline-none focus:border-burnt"
        >
          <option value="ALL">ALL TASKS</option>
          {tasks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.id}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter events by type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="bg-obsidian border border-hairline px-2 py-1 text-[11px] font-mono text-ivory focus:outline-none focus:border-burnt"
        >
          <option value="ALL">ALL EVENTS</option>
          <option value="TASK_START">TASK_START</option>
          <option value="TASK_COMPLETE">TASK_COMPLETE</option>
          <option value="IPC_SEND">IPC_SEND</option>
          <option value="IPC_RECEIVE">IPC_RECEIVE</option>
          <option value="MUTEX_ACQUIRE">MUTEX_ACQUIRE</option>
          <option value="MUTEX_RELEASE">MUTEX_RELEASE</option>
          <option value="TASK_BLOCKED">TASK_BLOCKED</option>
          <option value="DEADLINE_VIOLATION">DEADLINE_VIOLATION</option>
          <option value="INCIDENT_CAPTURED">INCIDENT_CAPTURED</option>
        </select>
      </div>

      {/* Event list */}
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto space-y-1 pr-1 font-mono text-[11px]"
      >
        {filteredEvents.length === 0 ? (
          <div className="py-10 text-center text-muted text-xs">
            No events match current filter.
          </div>
        ) : (
          filteredEvents.map((ev) => {
            const selected = selectedEventId === ev.id;
            const isCritical =
              ev.type === 'DEADLINE_VIOLATION' || ev.type === 'INCIDENT_CAPTURED';
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => {
                  selectEvent(ev.id);
                  selectTask(ev.taskId);
                  setMode('replay');
                  setCursorUs(ev.timestampUs);
                }}
                className={`w-full text-left px-2.5 py-1.5 border transition-colors ${
                  selected
                    ? 'border-burnt bg-burnt/15'
                    : isCritical
                      ? 'border-critical/40 bg-critical/5 hover:border-critical'
                      : 'border-hairline/60 bg-obsidian/50 hover:border-stone'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={EVENT_COLORS[ev.type]}>{ev.type}</span>
                  <span className="text-[10px] text-muted tabular-nums">
                    {ev.timestampUs} µs
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-stone mt-0.5">
                  <span>
                    {ev.taskId} · P{ev.priority}
                  </span>
                  {ev.durationUs !== undefined && (
                    <span className="text-ivory">{ev.durationUs} µs</span>
                  )}
                </div>
                {ev.detail && (
                  <div className="text-[10px] text-muted truncate mt-0.5">
                    {ev.detail}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
