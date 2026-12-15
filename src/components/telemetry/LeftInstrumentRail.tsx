import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTelemetryStore } from '../../stores/telemetryStore';
import { useExecutionStore } from '../../stores/executionStore';
import { formatMicros } from '../../utils/formatters';
import { useSettingsStore } from '../../stores/settingsStore';

const Sparkline: React.FC<{ values: number[]; color: string }> = ({
  values,
  color,
}) => {
  if (values.length < 2) {
    return <div className="h-4 w-full border-b border-hairline/40" />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * 100;
      const y = 14 - ((v - min) / span) * 12;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 100 16" className="w-full h-4 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.2"
        points={pts}
      />
    </svg>
  );
};

export const LeftInstrumentRail: React.FC = () => {
  const { current, history } = useTelemetryStore();
  const {
    tasks,
    hiddenTaskIds,
    selectedTaskId,
    toggleTaskVisibility,
    selectTask,
  } = useExecutionStore();
  const timeUnit = useSettingsStore((s) => s.timeUnit);

  const cpuAvailable =
    current.cpuUsage !== null && current.cpuAvailable !== false;
  const memoryAvailable =
    current.memoryUsage !== null && current.memoryAvailable !== false;

  const metrics = [
    {
      label: 'CPU UTILIZATION',
      value: cpuAvailable && current.cpuUsage !== null ? `${current.cpuUsage}%` : 'N/A',
      pct: cpuAvailable && current.cpuUsage !== null ? current.cpuUsage : 0,
      color:
        !cpuAvailable || current.cpuUsage === null
          ? '#888B90'
          : current.cpuUsage > 85
            ? '#FF493D'
            : '#F0EDE5',
      spark: history
        .map((h) => h.cpuUsage)
        .filter((v): v is number => v !== null),
    },
    {
      label: 'MEMORY UTILIZATION',
      value: memoryAvailable && current.memoryUsage !== null ? `${current.memoryUsage}%` : 'N/A',
      pct: memoryAvailable && current.memoryUsage !== null ? current.memoryUsage : 0,
      color: memoryAvailable ? '#B6C8A7' : '#888B90',
      spark: history
        .map((h) => h.memoryUsage)
        .filter((v): v is number => v !== null),
    },
    {
      label: 'ACTIVE TASKS',
      value: `${current.activeTasks}`,
      pct: Math.min(100, current.activeTasks * 16),
      color: '#F0EDE5',
      spark: history.map((h) => h.activeTasks),
    },
    {
      label: 'AVG LATENCY',
      value: formatMicros(current.averageLatencyUs, timeUnit),
      pct: Math.min(100, (current.averageLatencyUs / 800) * 100),
      color: current.averageLatencyUs > 350 ? '#D9A441' : '#B6C8A7',
      spark: history.map((h) => h.averageLatencyUs),
    },
    {
      label: 'MAX LATENCY',
      value: formatMicros(current.maximumLatencyUs, timeUnit),
      pct: Math.min(100, (current.maximumLatencyUs / 1000) * 100),
      color: current.maximumLatencyUs > 600 ? '#F56835' : '#F0EDE5',
      spark: history.map((h) => h.maximumLatencyUs),
    },
    {
      label: 'IPC LATENCY',
      value: formatMicros(current.ipcLatencyUs, timeUnit),
      pct: Math.min(100, (current.ipcLatencyUs / 800) * 100),
      color: current.ipcLatencyUs > 400 ? '#F56835' : '#888B90',
      spark: history.map((h) => h.ipcLatencyUs),
    },
    {
      label: 'DEADLINE MISSES',
      value: `${current.deadlineMisses}`,
      pct: Math.min(100, current.deadlineMisses * 20),
      color: current.deadlineMisses > 0 ? '#FF493D' : '#B6C8A7',
      spark: history.map((h) => h.deadlineMisses),
    },
    {
      label: 'RECORDER BUFFER',
      value: `${current.bufferUsage}%`,
      pct: current.bufferUsage,
      color: '#888B90',
      spark: history.map((h) => h.bufferUsage),
    },
  ];

  return (
    <aside
      aria-label="System Telemetry and Task Legend"
      className="w-full lg:w-72 xl:w-80 border-b lg:border-b-0 lg:border-r border-hairline bg-slatebase/70 p-4 flex flex-col gap-5 shrink-0"
    >
      <div>
        <div className="flex items-center justify-between border-b border-hairline pb-2 mb-3">
          <span className="tv-label">TELEMETRY RAIL</span>
          <span className="font-mono text-[10px] text-muted">QNX 8.0</span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-1 gap-x-4 gap-y-3">
          {metrics.map((m) => (
            <div key={m.label} className="space-y-1">
              <div className="flex items-baseline justify-between">
                <span className="text-[10px] font-mono tracking-wider text-stone">
                  {m.label}
                </span>
                <span
                  className="font-mono text-sm font-semibold tabular-nums"
                  style={{ color: m.color }}
                >
                  {m.value}
                </span>
              </div>
              <div className="h-[2px] w-full bg-hairline overflow-hidden">
                <div
                  className="h-full transition-all duration-300"
                  style={{ width: `${m.pct}%`, backgroundColor: m.color }}
                />
              </div>
              <Sparkline values={m.spark} color={m.color} />
            </div>
          ))}
        </div>
      </div>

      {/* Task Legend */}
      <div className="border-t border-hairline pt-4">
        <div className="flex items-center justify-between mb-2.5">
          <span className="tv-label">TASK RINGS</span>
          {selectedTaskId && (
            <button
              type="button"
              onClick={() => selectTask(null)}
              className="text-[10px] font-mono text-burnt hover:underline"
            >
              CLEAR FOCUS
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          {tasks.map((task) => {
            const hidden = hiddenTaskIds.includes(task.id);
            const selected = selectedTaskId === task.id;
            return (
              <div
                key={task.id}
                className={`flex items-center justify-between px-2 py-1.5 border text-xs font-mono transition-colors ${
                  selected
                    ? 'border-burnt bg-burnt/10 text-ivory'
                    : 'border-hairline/70 bg-obsidian/50 text-stone hover:border-stone'
                } ${hidden ? 'opacity-45' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => selectTask(selected ? null : task.id)}
                  className="flex items-center gap-2 text-left min-w-0 flex-1"
                >
                  <span
                    className="w-2 h-2 shrink-0"
                    style={{ backgroundColor: task.color }}
                  />
                  <span className="truncate text-ivory">{task.name}</span>
                  <span className="text-[10px] text-muted shrink-0">
                    P{task.priority}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleTaskVisibility(task.id)}
                  aria-label={hidden ? `Show ${task.name}` : `Hide ${task.name}`}
                  className="p-1 text-muted hover:text-ivory"
                >
                  {hidden ? (
                    <EyeOff className="w-3 h-3" />
                  ) : (
                    <Eye className="w-3 h-3" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
