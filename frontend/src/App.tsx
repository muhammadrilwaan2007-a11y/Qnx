import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { InstrumentLayout } from './layouts/InstrumentLayout';
import { TimeVaultLogo } from './components/branding/TimeVaultLogo';
import { useSimulationLoop } from './hooks/useSimulationLoop';
import { useSettingsStore } from './stores/settingsStore';

const OpeningSequence = lazy(() =>
  import('./components/branding/OpeningSequence').then((m) => ({
    default: m.OpeningSequence,
  }))
);

const Observatory = lazy(() =>
  import('./pages/Observatory').then((m) => ({ default: m.Observatory }))
);
const TemporalReplay = lazy(() =>
  import('./pages/TemporalReplay').then((m) => ({ default: m.TemporalReplay }))
);
const CausalityMap = lazy(() =>
  import('./pages/CausalityMap').then((m) => ({ default: m.CausalityMap }))
);
const ParallelReality = lazy(() =>
  import('./pages/ParallelReality').then((m) => ({ default: m.ParallelReality }))
);
const FaultLaboratory = lazy(() =>
  import('./pages/FaultLaboratory').then((m) => ({ default: m.FaultLaboratory }))
);
const MemoryVault = lazy(() =>
  import('./pages/MemoryVault').then((m) => ({ default: m.MemoryVault }))
);
const IncidentInvestigation = lazy(() =>
  import('./pages/IncidentInvestigation').then((m) => ({
    default: m.IncidentInvestigation,
  }))
);
const EvidenceReport = lazy(() =>
  import('./pages/EvidenceReport').then((m) => ({ default: m.EvidenceReport }))
);
const SystemSettings = lazy(() =>
  import('./pages/SystemSettings').then((m) => ({ default: m.SystemSettings }))
);

const RouteFallback: React.FC = () => (
  <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
    <TimeVaultLogo variant="loading" size="md" />
    <span className="tv-label">LOADING INSTRUMENT MODULE</span>
  </div>
);

const AppShell: React.FC = () => {
  useSimulationLoop();
  const notificationsEnabled = useSettingsStore((s) => s.notificationsEnabled);

  const [showIntro, setShowIntro] = useState(() => {
    try {
      return sessionStorage.getItem('timevault-intro-seen') !== '1';
    } catch {
      return false;
    }
  });

  const handleIntroComplete = () => {
    try {
      sessionStorage.setItem('timevault-intro-seen', '1');
    } catch {
      // ignore storage errors
    }
    setShowIntro(false);
  };

  return (
    <>
      {showIntro && (
        <Suspense fallback={null}>
          <OpeningSequence onComplete={handleIntroComplete} />
        </Suspense>
      )}
      <InstrumentLayout>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<Observatory />} />
            <Route path="/replay" element={<TemporalReplay />} />
            <Route path="/causality" element={<CausalityMap />} />
            <Route path="/compare" element={<ParallelReality />} />
            <Route path="/laboratory" element={<FaultLaboratory />} />
            <Route path="/vault" element={<MemoryVault />} />
            <Route path="/vault/:incidentId" element={<IncidentInvestigation />} />
            <Route path="/reports/:incidentId" element={<EvidenceReport />} />
            <Route path="/settings" element={<SystemSettings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </InstrumentLayout>
      {notificationsEnabled && (
        <Toaster
          position="top-right"
          theme="dark"
          toastOptions={{
            style: {
              background: '#17191C',
              border: '1px solid #292C2E',
              color: '#F0EDE5',
              fontFamily: 'IBM Plex Mono, monospace',
              fontSize: '12px',
              borderRadius: '2px',
            },
          }}
        />
      )}
    </>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
