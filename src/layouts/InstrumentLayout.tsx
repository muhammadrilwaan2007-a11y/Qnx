import React, { Suspense, lazy, useEffect } from 'react';
import { TopInstrumentBar } from '../components/navigation/TopInstrumentBar';
import { FloatingDock } from '../components/navigation/FloatingDock';
import { useSettingsStore } from '../stores/settingsStore';
import { useSystemStore } from '../stores/systemStore';
import { AlertTriangle } from 'lucide-react';

const CommandPalette = lazy(() =>
  import('../components/navigation/CommandPalette').then((m) => ({
    default: m.CommandPalette,
  }))
);

export const InstrumentLayout: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const mode = useSettingsStore((s) => s.mode);
  const reducedMotion = useSettingsStore((s) => s.reducedMotion);
  const {
    backendOnline,
    targetConnected,
    connectionError,
    commandPaletteOpen,
    setCommandPaletteOpen,
    setMode: setSystemMode,
  } = useSystemStore();
  const setSettingsMode = useSettingsStore((s) => s.setMode);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useSystemStore.getState().commandPaletteOpen);
      } else if (e.key === 'Escape' && useSystemStore.getState().commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen]);

  return (
    <div
      className={`min-h-screen bg-obsidian text-ivory flex flex-col relative ${
        reducedMotion ? 'reduced-motion' : ''
      }`}
    >
      {/* Background engineering grid & subtle grain */}
      <div className="fixed inset-0 tv-engineering-grid pointer-events-none opacity-60" />
      <div className="fixed inset-0 tv-grain-overlay pointer-events-none" />

      <TopInstrumentBar />

      {/* Mode / Connectivity status bar */}
      {mode === 'demo' ? (
        <div className="no-print relative z-20 border-b border-hairline bg-amber/10 px-4 py-1 flex items-center justify-between text-[10px] font-mono tracking-[0.14em] text-amber">
          <span>
            DEMO MODE — SIMULATED EXECUTION DATA (
            {backendOnline ? 'HOST BACKEND SIMULATOR' : 'OFFLINE BROWSER FALLBACK'})
          </span>
          <span className="hidden sm:inline text-stone">
            NOT LIVE QNX HARDWARE TELEMETRY
          </span>
        </div>
      ) : (
        (!backendOnline || !targetConnected) && (
          <div className="no-print relative z-20 border-b border-critical/40 bg-critical/10 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-ivory">
            <span className="flex items-center gap-2 text-critical">
              <AlertTriangle className="w-3.5 h-3.5" />
              {!backendOnline
                ? connectionError || 'LIVE QNX BACKEND DISCONNECTED'
                : 'HOST BACKEND ONLINE — QNX NATIVE TARGET DISCONNECTED (AWAITING TCP :7000)'}
            </span>
            <button
              type="button"
              onClick={() => {
                setSettingsMode('demo');
                setSystemMode('demo');
              }}
              className="px-2.5 py-0.5 border border-burnt bg-burnt/20 text-ivory hover:bg-burnt/30 text-[10px] uppercase tracking-wider transition-colors"
            >
              Switch to Demo Mode
            </button>
          </div>
        )
      )}

      <main className="relative z-10 flex-1 pb-20">{children}</main>

      <FloatingDock />
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}
    </div>
  );
};
