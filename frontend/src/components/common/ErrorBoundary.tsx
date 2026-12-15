import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-obsidian text-ivory flex items-center justify-center p-6">
          <div className="max-w-lg w-full border border-hairline bg-slatebase p-6 space-y-4">
            <div className="flex items-center gap-3 text-critical">
              <AlertTriangle className="w-5 h-5" />
              <span className="tv-label text-critical">INSTRUMENT FAULT BOUNDARY</span>
            </div>
            <h1 className="font-display text-xl font-semibold text-ivory">
              Unexpected Rendering Exception
            </h1>
            <p className="text-sm text-stone font-mono break-words">
              {this.state.error?.message || 'An unhandled error occurred inside TimeVault RT.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-elevated border border-hairline hover:border-burnt text-xs font-mono uppercase tracking-wider text-ivory transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reinitialize Observatory
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
