import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Cpu,
  Clock,
  FlaskConical,
  Lock,
  Radio,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSimulationStore } from '../stores/simulationStore';
import { useExecutionStore } from '../stores/executionStore';
import { useTelemetryStore } from '../stores/telemetryStore';
import { useIncidentStore } from '../stores/incidentStore';
import { usePlaybackStore } from '../stores/playbackStore';
import { useNotificationStore } from '../stores/notificationStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useSystemStore } from '../stores/systemStore';
import { sharedSimulationEngine } from '../simulation/engine';
import { systemService } from '../services/systemService';
import { PrecisionDial } from '../components/laboratory/PrecisionDial';
import type { ExecutionEvent, FaultCategory } from '../types';

const SCENARIOS: Array<{
  id: FaultCategory;
  title: string;
  subtitle: string;
  expected: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'priority_inversion',
    title: 'Priority Inversion',
    subtitle: 'Mutex contention across P60 / P35 / P15 tasks',
    expected:
      'Low-priority task acquires MTX-CALIB, medium-priority task preempts it, and high-priority Control Loop misses its deadline.',
    icon: Lock,
  },
  {
    id: 'cpu_overload',
    title: 'CPU Overload',
    subtitle: 'Ready-queue saturation from competing bursts',
    expected:
      'Multiple competing tasks saturate CPU bandwidth, starving Control Loop dispatch beyond its deadline.',
    icon: Cpu,
  },
  {
    id: 'ipc_timeout',
    title: 'IPC Timeout',
    subtitle: 'Synchronous MsgSend / MsgReply delay',
    expected:
      'Sender blocks in REPLY state on CH-QNX-SYNC while receiver response delay exceeds the timeout threshold.',
    icon: Radio,
  },
  {
    id: 'execution_delay',
    title: 'Task Execution Delay',
    subtitle: 'WCET budget overrun on target task',
    expected:
      'Target task consumes CPU time exceeding its expected execution duration and violates its deadline.',
    icon: Clock,
  },
];

export const FaultLaboratory: React.FC = () => {
  const navigate = useNavigate();
  const { config, setCategory, updateConfig, resetScenario, resetAll, markInjected } =
    useSimulationStore();
  const { tasks, setExecutionData } = useExecutionStore();
  const pushTelemetry = useTelemetryStore((s) => s.pushTelemetry);
  const { addIncident, triggerFracture, incidents } = useIncidentStore();
  const { setCursorUs, setMode: setPlaybackMode } = usePlaybackStore();
  const pushNotification = useNotificationStore((s) => s.push);
  const mode = useSettingsStore((s) => s.mode);
  const backendOnline = useSystemStore((s) => s.backendOnline);

  const [generatedEvents, setGeneratedEvents] = useState<ExecutionEvent[]>([]);
  const [latestIncidentId, setLatestIncidentId] = useState<string | null>(
    incidents[0]?.id ?? null
  );
  const [liveConfirm, setLiveConfirm] = useState(false);
  const [authorizedApp, setAuthorizedApp] = useState('qnx-rt-test-harness');

  const activeScenario = SCENARIOS.find((s) => s.id === config.category)!;

  const handleInjectFault = async () => {
    if (mode === 'live') {
      if (!liveConfirm) {
        toast.warning('Confirm Live QNX fault injection authorization first.');
        return;
      }
      try {
        await systemService.injectFault(config, authorizedApp);
        toast.success(`Live fault injection dispatched to ${authorizedApp}`);
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : 'Live QNX backend rejected or failed fault injection.'
        );
      }
      return;
    }

    if (backendOnline) {
      try {
        const res = await systemService.injectFault(config, authorizedApp);
        const evs = res.events ?? [];
        const ints = res.intervals ?? [];
        const winStart = res.windowStartUs ?? evs[0]?.timestampUs ?? 0;
        const winEnd =
          res.windowEndUs ??
          Math.max(winStart + 1000, evs[evs.length - 1]?.timestampUs ?? winStart + 1000);

        setExecutionData(evs, ints, winStart, winEnd);
        if (res.telemetry) pushTelemetry(res.telemetry);
        setPlaybackMode('replay');
        setCursorUs(Math.max(winStart, winEnd - 20));
        setGeneratedEvents(evs);
        markInjected(evs.length);

        if (res.incident) {
          addIncident(res.incident);
          triggerFracture(res.incident.id);
          setLatestIncidentId(res.incident.id);
          pushNotification({
            title: `Incident ${res.incident.id} Captured`,
            message: `${activeScenario.title}: ${
              res.incident.overrunUs !== null
                ? `+${res.incident.overrunUs} µs overrun`
                : 'deadline violation'
            } on ${res.incident.affectedTaskId}`,
            severity: 'critical',
            incidentId: res.incident.id,
          });
          toast.error(
            `Temporal Anomaly ${res.incident.id}: +${res.incident.overrunUs ?? 0} µs overrun`
          );
        } else {
          toast.success('Fault injected — execution remained within configured deadline.');
        }
        return;
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : 'Host backend failed to inject fault.'
        );
        return;
      }
    }

    // Offline browser fallback when backend is unreachable in demo mode
    const result = sharedSimulationEngine.injectFault(config);
    setExecutionData(
      result.events,
      result.intervals,
      result.scenario.windowStartUs,
      result.scenario.windowEndUs
    );
    pushTelemetry(result.telemetry);
    setPlaybackMode('replay');
    setCursorUs(result.scenario.windowEndUs - 20);
    setGeneratedEvents(result.scenario.events);
    markInjected(result.scenario.events.length);

    if (result.incident) {
      addIncident(result.incident);
      triggerFracture(result.incident.id);
      setLatestIncidentId(result.incident.id);
      pushNotification({
        title: `Incident ${result.incident.id} Captured`,
        message: `${activeScenario.title}: +${result.incident.overrunUs} µs overrun on ${result.incident.affectedTaskId}`,
        severity: 'critical',
        incidentId: result.incident.id,
      });
      toast.error(
        `Temporal Anomaly ${result.incident.id}: +${result.incident.overrunUs} µs overrun`
      );
    } else {
      toast.success('Fault injected — execution remained within configured deadline.');
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-[1500px] mx-auto">
      <div className="border border-hairline bg-slatebase/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="tv-label">FAULT INJECTION LAB // CONTROL SURFACE</span>
          <h1 className="font-display text-lg font-semibold text-ivory">
            Deterministic Real-Time Fault Synthesizer
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => resetScenario(config.category)}
            className="px-3 py-1.5 border border-hairline bg-obsidian text-[11px] font-mono text-stone hover:text-ivory inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Scenario
          </button>
          <button
            type="button"
            onClick={async () => {
              resetAll();
              if (backendOnline) {
                try {
                  await systemService.resetFaults();
                  const events = await systemService.fetchEvents();
                  const winStart = events[0]?.timestampUs ?? 0;
                  const winEnd = Math.max(
                    winStart + 1000,
                    events[events.length - 1]?.timestampUs ?? winStart + 1000
                  );
                  setExecutionData(events, [], winStart, winEnd);
                  setGeneratedEvents([]);
                  toast.info('Backend simulation/target fault state reset.');
                  return;
                } catch (err) {
                  toast.error(
                    err instanceof Error ? err.message : 'Failed to reset faults on backend'
                  );
                  return;
                }
              }
              sharedSimulationEngine.seedInitialHealthyWindow();
              const win = sharedSimulationEngine.getCurrentWindow();
              setExecutionData(
                sharedSimulationEngine.eventBuffer.toArray(),
                sharedSimulationEngine.intervalBuffer.toArray(),
                win.startUs,
                win.endUs
              );
              setGeneratedEvents([]);
              toast.info('Simulation reset to healthy baseline.');
            }}
            className="px-3 py-1.5 border border-hairline bg-obsidian text-[11px] font-mono text-stone hover:text-ivory"
          >
            Reset Simulation
          </button>
        </div>
      </div>

      {/* 4 Scenario Selector Modules */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {SCENARIOS.map((sc) => {
          const Icon = sc.icon;
          const active = config.category === sc.id;
          return (
            <button
              key={sc.id}
              type="button"
              onClick={() => setCategory(sc.id)}
              className={`text-left p-4 border transition-colors space-y-2 ${
                active
                  ? 'border-burnt bg-burnt/10'
                  : 'border-hairline bg-slatebase/70 hover:border-stone'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`w-4 h-4 ${active ? 'text-burnt' : 'text-stone'}`} />
                <span className="font-mono text-[10px] uppercase text-muted">
                  {active ? 'ARMED' : 'STANDBY'}
                </span>
              </div>
              <div className="font-display text-sm font-semibold text-ivory">
                {sc.title}
              </div>
              <div className="text-[11px] text-stone">{sc.subtitle}</div>
            </button>
          );
        })}
      </div>

      {/* Main Control Surface */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 border border-hairline bg-slatebase/80 p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-hairline pb-2">
            <span className="tv-label">
              PARAMETERS // {activeScenario.title.toUpperCase()}
            </span>
            <FlaskConical className="w-4 h-4 text-burnt" />
          </div>

          {config.category === 'priority_inversion' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <PrecisionDial
                id="pi-high"
                label="High Task Priority"
                value={config.priorityInversion.highPriority}
                min={45}
                max={63}
                onChange={(v) => updateConfig('priorityInversion', { highPriority: v })}
              />
              <PrecisionDial
                id="pi-med"
                label="Medium Task Priority"
                value={config.priorityInversion.mediumPriority}
                min={20}
                max={44}
                onChange={(v) => updateConfig('priorityInversion', { mediumPriority: v })}
              />
              <PrecisionDial
                id="pi-low"
                label="Low Task Priority"
                value={config.priorityInversion.lowPriority}
                min={1}
                max={19}
                onChange={(v) => updateConfig('priorityInversion', { lowPriority: v })}
              />
              <PrecisionDial
                id="pi-hold"
                label="Resource Hold Duration"
                value={config.priorityInversion.resourceHoldUs}
                min={100}
                max={900}
                step={20}
                unit="µs"
                onChange={(v) => updateConfig('priorityInversion', { resourceHoldUs: v })}
              />
              <PrecisionDial
                id="pi-deadline"
                label="Task Deadline"
                value={config.priorityInversion.deadlineUs}
                min={300}
                max={1200}
                step={25}
                unit="µs"
                onChange={(v) => updateConfig('priorityInversion', { deadlineUs: v })}
              />
            </div>
          )}

          {config.category === 'cpu_overload' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <PrecisionDial
                id="cpu-tasks"
                label="Competing Tasks"
                value={config.cpuOverload.competingTasks}
                min={2}
                max={10}
                onChange={(v) => updateConfig('cpuOverload', { competingTasks: v })}
              />
              <PrecisionDial
                id="cpu-util"
                label="Simulated CPU Load"
                value={config.cpuOverload.cpuUtilizationPct}
                min={50}
                max={100}
                unit="%"
                onChange={(v) => updateConfig('cpuOverload', { cpuUtilizationPct: v })}
              />
              <PrecisionDial
                id="cpu-dur"
                label="Workload Duration"
                value={config.cpuOverload.workloadDurationUs}
                min={300}
                max={1400}
                step={20}
                unit="µs"
                onChange={(v) => updateConfig('cpuOverload', { workloadDurationUs: v })}
              />
              <PrecisionDial
                id="cpu-deadline"
                label="Target Task Deadline"
                value={config.cpuOverload.targetDeadlineUs}
                min={300}
                max={1200}
                step={25}
                unit="µs"
                onChange={(v) => updateConfig('cpuOverload', { targetDeadlineUs: v })}
              />
            </div>
          )}

          {config.category === 'ipc_timeout' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="border border-hairline bg-obsidian/70 p-3 space-y-1.5">
                <label htmlFor="ipc-sender" className="tv-label">
                  Sender Task
                </label>
                <select
                  id="ipc-sender"
                  value={config.ipcTimeout.senderTaskId}
                  onChange={(e) =>
                    updateConfig('ipcTimeout', { senderTaskId: e.target.value })
                  }
                  className="w-full bg-slatebase border border-hairline px-2 py-1.5 text-xs font-mono text-ivory"
                >
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.id})
                    </option>
                  ))}
                </select>
              </div>
              <div className="border border-hairline bg-obsidian/70 p-3 space-y-1.5">
                <label htmlFor="ipc-recv" className="tv-label">
                  Receiver Task
                </label>
                <select
                  id="ipc-recv"
                  value={config.ipcTimeout.receiverTaskId}
                  onChange={(e) =>
                    updateConfig('ipcTimeout', { receiverTaskId: e.target.value })
                  }
                  className="w-full bg-slatebase border border-hairline px-2 py-1.5 text-xs font-mono text-ivory"
                >
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.id})
                    </option>
                  ))}
                </select>
              </div>
              <PrecisionDial
                id="ipc-exp"
                label="Expected Response"
                value={config.ipcTimeout.expectedResponseUs}
                min={50}
                max={500}
                step={10}
                unit="µs"
                onChange={(v) => updateConfig('ipcTimeout', { expectedResponseUs: v })}
              />
              <PrecisionDial
                id="ipc-delay"
                label="Simulated Response Delay"
                value={config.ipcTimeout.simulatedDelayUs}
                min={100}
                max={1400}
                step={20}
                unit="µs"
                onChange={(v) => updateConfig('ipcTimeout', { simulatedDelayUs: v })}
              />
              <PrecisionDial
                id="ipc-thresh"
                label="Timeout Threshold"
                value={config.ipcTimeout.timeoutThresholdUs}
                min={200}
                max={1200}
                step={25}
                unit="µs"
                onChange={(v) => updateConfig('ipcTimeout', { timeoutThresholdUs: v })}
              />
            </div>
          )}

          {config.category === 'execution_delay' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="border border-hairline bg-obsidian/70 p-3 space-y-1.5 sm:col-span-2">
                <label htmlFor="del-target" className="tv-label">
                  Target Task
                </label>
                <select
                  id="del-target"
                  value={config.executionDelay.targetTaskId}
                  onChange={(e) =>
                    updateConfig('executionDelay', { targetTaskId: e.target.value })
                  }
                  className="w-full bg-slatebase border border-hairline px-2 py-1.5 text-xs font-mono text-ivory"
                >
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.id})
                    </option>
                  ))}
                </select>
              </div>
              <PrecisionDial
                id="del-exp"
                label="Expected Execution"
                value={config.executionDelay.expectedDurationUs}
                min={80}
                max={600}
                step={10}
                unit="µs"
                onChange={(v) => updateConfig('executionDelay', { expectedDurationUs: v })}
              />
              <PrecisionDial
                id="del-add"
                label="Additional Delay"
                value={config.executionDelay.additionalDelayUs}
                min={50}
                max={900}
                step={10}
                unit="µs"
                onChange={(v) => updateConfig('executionDelay', { additionalDelayUs: v })}
              />
              <PrecisionDial
                id="del-dead"
                label="Deadline"
                value={config.executionDelay.deadlineUs}
                min={250}
                max={1200}
                step={25}
                unit="µs"
                onChange={(v) => updateConfig('executionDelay', { deadlineUs: v })}
              />
            </div>
          )}
        </div>

        {/* Execution Trigger & Preview */}
        <div className="lg:col-span-4 border border-hairline bg-slatebase/80 p-4 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="border-b border-hairline pb-2">
              <span className="tv-label">EXPECTED BEHAVIOR</span>
            </div>
            <p className="text-xs text-stone leading-relaxed">
              {activeScenario.expected}
            </p>

            {mode === 'live' && (
              <div className="p-3 border border-critical/50 bg-critical/10 space-y-2 text-xs font-mono">
                <div className="flex items-center gap-1.5 text-critical">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>LIVE QNX TARGET AUTHORIZATION</span>
                </div>
                <input
                  type="text"
                  value={authorizedApp}
                  onChange={(e) => setAuthorizedApp(e.target.value)}
                  aria-label="Authorized test application"
                  className="w-full bg-obsidian border border-hairline px-2 py-1 text-ivory"
                />
                <label className="flex items-center gap-2 text-[11px] text-ivory cursor-pointer">
                  <input
                    type="checkbox"
                    checked={liveConfirm}
                    onChange={(e) => setLiveConfirm(e.target.checked)}
                    className="accent-[#FF493D]"
                  />
                  Confirm fault injection on authorized test app
                </label>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleInjectFault}
              className="w-full py-3 px-4 bg-burnt hover:bg-burnt/90 text-obsidian font-display font-semibold text-sm uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Zap className="w-4 h-4" />
              Inject Fault
            </button>

            {latestIncidentId && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="py-2 px-3 border border-hairline bg-obsidian text-[11px] font-mono text-ivory hover:border-stone transition-colors"
                >
                  Open Observatory
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/vault/${latestIncidentId}`)}
                  className="py-2 px-3 border border-burnt/60 bg-burnt/10 text-[11px] font-mono text-ivory hover:bg-burnt/20 inline-flex items-center justify-center gap-1 transition-colors"
                >
                  Investigate {latestIncidentId}
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Generated Events Preview */}
      {generatedEvents.length > 0 && (
        <div className="border border-hairline bg-slatebase/80 p-4 space-y-2">
          <div className="flex items-center justify-between border-b border-hairline pb-2">
            <span className="tv-label">
              GENERATED SCENARIO EVENTS ({generatedEvents.length})
            </span>
            <button
              type="button"
              onClick={() => navigate('/replay')}
              className="text-[11px] font-mono text-burnt hover:underline"
            >
              Open in Temporal Replay →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 font-mono text-[11px]">
            {generatedEvents.map((ev) => (
              <div
                key={ev.id}
                className={`p-2 border ${
                  ev.type === 'DEADLINE_VIOLATION'
                    ? 'border-critical/60 bg-critical/10'
                    : 'border-hairline bg-obsidian/60'
                }`}
              >
                <div className="flex justify-between">
                  <span className="text-ivory">{ev.type}</span>
                  <span className="text-muted">{ev.timestampUs} µs</span>
                </div>
                <div className="text-[10px] text-stone mt-0.5">
                  {ev.taskId} · P{ev.priority}
                  {ev.resourceId ? ` · ${ev.resourceId}` : ''}
                  {ev.channelId ? ` · ${ev.channelId}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
