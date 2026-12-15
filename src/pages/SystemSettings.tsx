import React, { useState } from 'react';
import { CheckCircle2, RotateCcw, Trash2, Wifi, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { useSettingsStore } from '../stores/settingsStore';
import { useIncidentStore } from '../stores/incidentStore';
import { useSystemStore } from '../stores/systemStore';
import { systemService } from '../services/systemService';
import type { TimeUnit } from '../utils/formatters';

export const SystemSettings: React.FC = () => {
  const settings = useSettingsStore();
  const clearDemoIncidents = useIncidentStore((s) => s.clearDemoIncidents);
  const { setMode: setSystemMode, controlToken, setControlToken, backendOnline } = useSystemStore();

  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<'idle' | 'ok' | 'fail'>('idle');

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnResult('idle');
    try {
      await systemService.fetchStatus();
      setConnResult('ok');
      toast.success('Backend responded with valid QNX system status.');
    } catch {
      setConnResult('fail');
      toast.error('Connection test failed: no valid response from backend.');
    } finally {
      setTestingConn(false);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-5">
      <div className="border border-hairline bg-slatebase/80 px-4 py-3 flex items-center justify-between">
        <div>
          <span className="tv-label">SYSTEM CONFIGURATION</span>
          <h1 className="font-display text-lg font-semibold text-ivory">
            Observatory &amp; Target Preferences
          </h1>
        </div>
        <button
          type="button"
          onClick={() => {
            settings.resetDefaults();
            toast.info('Restored default settings.');
          }}
          className="px-3 py-1.5 border border-hairline bg-obsidian text-xs font-mono text-stone hover:text-ivory inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore Defaults
        </button>
      </div>

      {/* Mode & Backend Connectivity */}
      <section className="border border-hairline bg-slatebase/80 p-5 space-y-4">
        <div className="border-b border-hairline pb-2">
          <span className="tv-label">EXECUTION DATA SOURCE</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              settings.setMode('demo');
              setSystemMode('demo');
              toast.info('Switched to Demo Mode (Simulated Execution Data)');
            }}
            className={`p-3 border text-left transition-colors ${
              settings.mode === 'demo'
                ? 'border-amber bg-amber/10'
                : 'border-hairline bg-obsidian/60 hover:border-stone'
            }`}
          >
            <div className="font-mono text-xs font-semibold text-ivory">
              DEMO MODE (SIMULATED)
            </div>
            <div className="text-[11px] text-stone mt-1">
              Runs deterministic QNX 8.0 task scheduling simulation locally in browser.
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              settings.setMode('live');
              setSystemMode('live');
              toast.info('Switched to Live QNX Mode');
            }}
            className={`p-3 border text-left transition-colors ${
              settings.mode === 'live'
                ? 'border-sage bg-sage/10'
                : 'border-hairline bg-obsidian/60 hover:border-stone'
            }`}
          >
            <div className="font-mono text-xs font-semibold text-ivory">
              LIVE QNX MODE (BACKEND)
            </div>
            <div className="text-[11px] text-stone mt-1">
              Streams events from Node.js + QNX C/C++ flight recorder over HTTP &amp; Socket.IO.
            </div>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
          <label className="space-y-1 block">
            <span className="tv-label">Backend API URL</span>
            <input
              type="url"
              value={settings.apiUrl}
              onChange={(e) => settings.updateSettings({ apiUrl: e.target.value })}
              className="w-full bg-obsidian border border-hairline px-2.5 py-1.5 text-ivory focus:outline-none focus:border-burnt"
            />
          </label>
          <label className="space-y-1 block">
            <span className="tv-label">Socket.IO Server URL</span>
            <input
              type="url"
              value={settings.socketUrl}
              onChange={(e) => settings.updateSettings({ socketUrl: e.target.value })}
              className="w-full bg-obsidian border border-hairline px-2.5 py-1.5 text-ivory focus:outline-none focus:border-burnt"
            />
          </label>
          <label className="space-y-1 block">
            <span className="tv-label">Target Identifier</span>
            <input
              type="text"
              value={settings.targetId}
              onChange={(e) => settings.updateSettings({ targetId: e.target.value })}
              className="w-full bg-obsidian border border-hairline px-2.5 py-1.5 text-ivory focus:outline-none focus:border-burnt"
            />
          </label>
          <label className="space-y-1 block">
            <span className="tv-label">Control API Token (Session Memory Only)</span>
            <input
              type="password"
              value={controlToken}
              onChange={(e) => setControlToken(e.target.value)}
              placeholder={backendOnline ? 'Optional if CONTROL_API_TOKEN set' : 'Optional live control token'}
              className="w-full bg-obsidian border border-hairline px-2.5 py-1.5 text-ivory placeholder:text-muted focus:outline-none focus:border-burnt"
            />
          </label>
          <div className="flex items-end gap-2 sm:col-span-2">
            <button
              type="button"
              disabled={testingConn}
              onClick={handleTestConnection}
              className="px-3.5 py-1.5 border border-hairline bg-elevated hover:border-burnt text-ivory uppercase inline-flex items-center gap-1.5"
            >
              {testingConn ? 'Testing...' : 'Test Backend Connection'}
            </button>
            {connResult === 'ok' && (
              <span className="inline-flex items-center gap-1 text-sage text-[11px]">
                <Wifi className="w-3.5 h-3.5" /> Verified
              </span>
            )}
            {connResult === 'fail' && (
              <span className="inline-flex items-center gap-1 text-critical text-[11px]">
                <WifiOff className="w-3.5 h-3.5" /> Unreachable
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Display & Accessibility Preferences */}
      <section className="border border-hairline bg-slatebase/80 p-5 space-y-4">
        <div className="border-b border-hairline pb-2">
          <span className="tv-label">INSTRUMENT DISPLAY &amp; ACCESSIBILITY</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 font-mono text-xs">
          <label className="space-y-1 block">
            <span className="tv-label">Display Time Unit</span>
            <select
              value={settings.timeUnit}
              onChange={(e) =>
                settings.updateSettings({ timeUnit: e.target.value as TimeUnit })
              }
              className="w-full bg-obsidian border border-hairline px-2.5 py-1.5 text-ivory"
            >
              <option value="us">Microseconds (µs)</option>
              <option value="ms">Milliseconds (ms)</option>
              <option value="s">Seconds (s)</option>
            </select>
          </label>

          <label className="space-y-1 block">
            <span className="tv-label">Default Playback Speed</span>
            <select
              value={settings.defaultPlaybackSpeed}
              onChange={(e) =>
                settings.updateSettings({
                  defaultPlaybackSpeed: Number(e.target.value),
                })
              }
              className="w-full bg-obsidian border border-hairline px-2.5 py-1.5 text-ivory"
            >
              <option value={0.25}>0.25x</option>
              <option value={0.5}>0.5x</option>
              <option value={1}>1x</option>
              <option value={2}>2x</option>
              <option value={4}>4x</option>
            </select>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) =>
                settings.updateSettings({ reducedMotion: e.target.checked })
              }
              className="accent-[#F56835]"
            />
            <span className="text-ivory">Enable Reduced Motion</span>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.notificationsEnabled}
              onChange={(e) =>
                settings.updateSettings({ notificationsEnabled: e.target.checked })
              }
              className="accent-[#F56835]"
            />
            <span className="text-ivory">Enable Toast Notifications</span>
          </label>
        </div>
      </section>

      {/* Local Demo Storage */}
      <section className="border border-hairline bg-slatebase/80 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="tv-label">LOCAL DEMO STORAGE</div>
          <p className="text-xs text-stone mt-1">
            Clears locally persisted demo incidents and notes. Live QNX backend records are never modified.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            clearDemoIncidents();
            toast.success('Cleared local demo incident history.');
          }}
          className="px-3.5 py-1.5 border border-critical/50 bg-critical/10 text-critical hover:bg-critical/20 font-mono text-xs inline-flex items-center gap-1.5"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear Demo Data
        </button>
      </section>

      <div className="flex items-center gap-2 text-[11px] font-mono text-muted">
        <CheckCircle2 className="w-3.5 h-3.5 text-sage" />
        <span>All non-sensitive preferences are persisted locally in browser storage.</span>
      </div>
    </div>
  );
};
