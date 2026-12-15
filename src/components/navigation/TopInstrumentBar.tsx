import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  Command,
  Pause,
  Play,
  Radio,
  Settings,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { TimeVaultLogo } from '../branding/TimeVaultLogo';
import { useSystemStore } from '../../stores/systemStore';
import { useNotificationStore } from '../../stores/notificationStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { systemService } from '../../services/systemService';
import { toast } from 'sonner';

export const TopInstrumentBar: React.FC = () => {
  const navigate = useNavigate();
  const {
    connected,
    backendOnline,
    targetConnected,
    targetId,
    recordingState,
    mode,
    setRecordingState,
    setCommandPaletteOpen,
  } = useSystemStore();
  const settingsMode = useSettingsStore((s) => s.mode);
  const { items, markAllRead } = useNotificationStore();
  const [clock, setClock] = useState(() => new Date().toISOString().slice(11, 19));
  const [notifOpen, setNotifOpen] = useState(false);

  const activeMode = settingsMode || mode;
  const unreadCount = items.filter((n) => !n.read).length;

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(new Date().toISOString().slice(11, 19));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const handleToggleRecording = async () => {
    const next = recordingState === 'recording' ? 'paused' : 'recording';
    if (activeMode === 'live' || backendOnline) {
      try {
        if (next === 'recording') await systemService.startRecorder();
        else await systemService.pauseRecorder();
        setRecordingState(next);
      } catch (err) {
        if (activeMode === 'live') {
          toast.error(err instanceof Error ? err.message : 'Failed to update live QNX recorder state');
        } else {
          setRecordingState(next);
        }
      }
    } else {
      setRecordingState(next);
    }
  };

  const handleStopRecording = async () => {
    if (activeMode === 'live' || backendOnline) {
      try {
        await systemService.stopRecorder();
        setRecordingState('stopped');
      } catch (err) {
        if (activeMode === 'live') {
          toast.error(err instanceof Error ? err.message : 'Failed to stop live QNX recorder');
        } else {
          setRecordingState('stopped');
        }
      }
    } else {
      setRecordingState('stopped');
    }
  };

  return (
    <header className="no-print h-12 border-b border-hairline bg-obsidian/95 backdrop-blur-sm px-3 md:px-5 flex items-center justify-between gap-2 z-40 sticky top-0">
      {/* Left: Brand + Workspace */}
      <div className="flex items-center gap-3 min-w-0">
        <Link to="/" className="shrink-0 focus-visible:outline-burnt">
          <TimeVaultLogo variant="wordmark" size="sm" />
        </Link>
        <span className="hidden lg:inline-block h-4 w-px bg-hairline" />
        <span className="hidden lg:inline-block tv-label truncate">
          TEMPORAL OBSERVATORY // WS-01
        </span>
      </div>

      {/* Center: Target ID, Connection, Recording state */}
      <div className="flex items-center gap-2 md:gap-4 text-xs font-mono">
        <div className="hidden sm:flex items-center gap-1.5 px-2 py-0.5 border border-hairline bg-slatebase">
          <span className="text-muted">TARGET</span>
          <span className="text-ivory">{targetId}</span>
        </div>

        <div
          className="flex items-center gap-1.5 px-2 py-0.5 border border-hairline bg-slatebase"
          title={
            activeMode === 'demo'
              ? backendOnline
                ? 'Backend deterministic simulator active'
                : 'Offline local QNX simulation'
              : targetConnected
                ? 'Live QNX target connected over TCP'
                : backendOnline
                  ? 'Host backend online — awaiting QNX target connection'
                  : 'Host backend disconnected'
          }
        >
          {activeMode === 'demo' ? (
            <>
              <Radio className="w-3 h-3 text-amber" />
              <span className="text-amber text-[11px]">
                {backendOnline ? 'SIMULATED (API)' : 'SIMULATED'}
              </span>
            </>
          ) : targetConnected && connected ? (
            <>
              <Wifi className="w-3 h-3 text-sage" />
              <span className="text-sage text-[11px]">QNX LIVE</span>
            </>
          ) : backendOnline ? (
            <>
              <Wifi className="w-3 h-3 text-amber" />
              <span className="text-amber text-[11px]">AWAITING QNX</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3 h-3 text-critical" />
              <span className="text-critical text-[11px]">OFFLINE</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 border border-hairline bg-slatebase px-1.5 py-0.5">
          <span
            className={`w-2 h-2 rounded-full ${
              recordingState === 'recording'
                ? 'bg-burnt animate-pulse'
                : recordingState === 'frozen'
                  ? 'bg-critical'
                  : recordingState === 'paused'
                    ? 'bg-amber'
                    : 'bg-muted'
            }`}
          />
          <span className="text-[11px] uppercase text-ivory mr-1">
            {recordingState}
          </span>
          <button
            type="button"
            onClick={handleToggleRecording}
            aria-label={recordingState === 'recording' ? 'Pause recording' : 'Start recording'}
            className="p-0.5 text-stone hover:text-ivory transition-colors"
            title={recordingState === 'recording' ? 'Pause Recording' : 'Resume Recording'}
          >
            {recordingState === 'recording' ? (
              <Pause className="w-3 h-3" />
            ) : (
              <Play className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={handleStopRecording}
            aria-label="Stop recording"
            className="p-0.5 text-stone hover:text-critical transition-colors"
            title="Stop Recording"
          >
            <Square className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Right: Mode badge, Clock, Command Palette, Notifications, Settings */}
      <div className="flex items-center gap-1.5 md:gap-2.5">
        <span
          className={`hidden md:inline-flex items-center px-2 py-0.5 border font-mono text-[10px] tracking-wider uppercase ${
            activeMode === 'demo'
              ? 'border-amber/40 bg-amber/10 text-amber'
              : 'border-sage/40 bg-sage/10 text-sage'
          }`}
        >
          {activeMode === 'demo' ? 'DEMO MODE' : 'LIVE QNX'}
        </span>

        <span className="hidden xl:inline-block font-mono text-[11px] text-stone tabular-nums">
          {clock} UTC
        </span>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open command palette"
          className="inline-flex items-center gap-1.5 px-2 py-1 border border-hairline bg-slatebase hover:border-stone text-stone hover:text-ivory text-[11px] font-mono transition-colors"
          title="Command Palette (Ctrl+K)"
        >
          <Command className="w-3 h-3" />
          <span className="hidden sm:inline">K</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setNotifOpen((o) => !o);
              if (!notifOpen) markAllRead();
            }}
            aria-label="Notifications"
            className="relative p-1.5 border border-hairline bg-slatebase hover:border-stone text-stone hover:text-ivory transition-colors"
          >
            <Bell className="w-3.5 h-3.5" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-burnt" />
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 border border-hairline bg-elevated shadow-2xl z-50 p-3 space-y-2">
              <div className="flex items-center justify-between border-b border-hairline pb-2">
                <span className="tv-label">EVENT NOTIFICATIONS</span>
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className="text-[10px] font-mono text-stone hover:text-ivory"
                >
                  CLOSE
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto space-y-2">
                {items.length === 0 ? (
                  <p className="text-xs text-muted py-4 text-center">No notifications.</p>
                ) : (
                  items.map((n) => (
                    <div
                      key={n.id}
                      className="p-2 border border-hairline bg-slatebase text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`font-mono font-medium ${
                            n.severity === 'critical'
                              ? 'text-critical'
                              : n.severity === 'warning'
                                ? 'text-amber'
                                : 'text-ivory'
                          }`}
                        >
                          {n.title}
                        </span>
                        <span className="text-[10px] font-mono text-muted">
                          {n.timestamp.slice(11, 19)}
                        </span>
                      </div>
                      <p className="text-stone text-[11px]">{n.message}</p>
                      {n.incidentId && (
                        <button
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(`/vault/${n.incidentId}`);
                          }}
                          className="text-[10px] font-mono text-burnt hover:underline"
                        >
                          Inspect {n.incidentId} →
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => navigate('/settings')}
          aria-label="System settings"
          className="p-1.5 border border-hairline bg-slatebase hover:border-stone text-stone hover:text-ivory transition-colors"
          title="System Configuration"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
