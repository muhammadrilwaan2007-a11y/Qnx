import { useEffect } from 'react';
import { useSettingsStore } from '../stores/settingsStore';
import { useSystemStore } from '../stores/systemStore';
import { useExecutionStore } from '../stores/executionStore';
import { useTelemetryStore } from '../stores/telemetryStore';
import { usePlaybackStore } from '../stores/playbackStore';
import { sharedSimulationEngine } from '../simulation/engine';
import { socketClient } from '../services/socket';
import { systemService } from '../services/systemService';
import { incidentService } from '../services/incidentService';
import { useIncidentStore } from '../stores/incidentStore';

export function useSimulationLoop(): void {
  const mode = useSettingsStore((s) => s.mode);
  const socketUrl = useSettingsStore((s) => s.socketUrl);
  const apiUrl = useSettingsStore((s) => s.apiUrl);
  const targetId = useSettingsStore((s) => s.targetId);
  const setSystemStatus = useSystemStore((s) => s.setSystemStatus);
  const setConnectionError = useSystemStore((s) => s.setConnectionError);
  const setExecutionData = useExecutionStore((s) => s.setExecutionData);
  const clearLiveData = useExecutionStore((s) => s.clearLiveData);
  const pushTelemetry = useTelemetryStore((s) => s.pushTelemetry);
  const resetTelemetry = useTelemetryStore((s) => s.resetTelemetry);
  const setCursorUs = usePlaybackStore((s) => s.setCursorUs);

  useEffect(() => {
    setSystemStatus({ mode, targetId });
  }, [mode, targetId, setSystemStatus]);

  useEffect(() => {
    let cancelled = false;
    let fallbackIntervalId: number | null = null;

    const hydrateFromBackend = async (expectedMode: 'live' | 'demo') => {
      // Inform backend of desired operating mode (best-effort)
      try {
        await systemService.setMode(expectedMode);
      } catch {
        // Proceed to status fetch so real reachability error is handled cleanly
      }

      const [status, telemetry, tasks, events, incidents] = await Promise.all([
        systemService.fetchStatus(),
        systemService.fetchTelemetry(),
        systemService.fetchTasks(),
        systemService.fetchEvents(),
        incidentService.listIncidents(),
      ]);

      if (cancelled) return;

      const targetConnected = Boolean(status.targetConnected);
      setSystemStatus({
        ...status,
        backendOnline: true,
        targetConnected,
        connected: expectedMode === 'live' ? targetConnected : true,
      });

      pushTelemetry(telemetry);
      useExecutionStore.getState().setTasks(tasks);

      if (events.length > 0) {
        const minUs = events[0].timestampUs;
        const maxUs = Math.max(minUs + 1000, events[events.length - 1].timestampUs);
        setExecutionData(events, [], minUs, maxUs);
      } else if (expectedMode === 'live') {
        clearLiveData();
      }

      useIncidentStore.getState().setIncidents(incidents);
      setConnectionError(null);
    };

    if (mode === 'live') {
      // Live QNX Mode: never fall back to local simulation or fake telemetry
      clearLiveData();
      resetTelemetry(true);
      socketClient.connect(socketUrl);

      hydrateFromBackend('live').catch(() => {
        if (cancelled) return;
        setSystemStatus({
          backendOnline: false,
          connected: false,
          targetConnected: false,
          mode: 'live',
        });
        setConnectionError(
          'Unable to reach TimeVault backend in Live QNX Mode. Start backend or switch to Demo Mode.'
        );
      });

      return () => {
        cancelled = true;
        socketClient.disconnect();
      };
    }

    // Demo Mode:
    // 1. Prefer backend-generated deterministic simulation (Socket.IO + REST) so one authoritative loop runs.
    // 2. If backend is unreachable, cleanly fall back to offline browser simulation.
    socketClient.connect(socketUrl);

    hydrateFromBackend('demo').catch(() => {
      if (cancelled) return;
      socketClient.disconnect();
      setSystemStatus({
        backendOnline: false,
        connected: false,
        targetConnected: false,
        mode: 'demo',
        osVersion: 'QNX 8.0 Offline Browser Simulation',
      });
      setConnectionError(null);

      // Run offline local simulation loop only when backend is unavailable
      fallbackIntervalId = window.setInterval(() => {
        if (useSystemStore.getState().recordingState !== 'recording') return;
        const step = sharedSimulationEngine.stepHealthyCycle();
        setExecutionData(
          step.events,
          step.intervals,
          step.window.startUs,
          step.window.endUs
        );
        pushTelemetry(step.telemetry);
        if (usePlaybackStore.getState().mode === 'live') {
          setCursorUs(step.window.endUs - 40);
        }
      }, 1200);
    });

    return () => {
      cancelled = true;
      socketClient.disconnect();
      if (fallbackIntervalId !== null) {
        window.clearInterval(fallbackIntervalId);
      }
    };
  }, [
    mode,
    socketUrl,
    apiUrl,
    setSystemStatus,
    setConnectionError,
    setExecutionData,
    clearLiveData,
    pushTelemetry,
    resetTelemetry,
    setCursorUs,
  ]);
}
