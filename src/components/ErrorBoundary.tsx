import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected application error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendlyNote = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendlyNote = `Cloud Vault (${parsed.operationType ?? 'sync'} @ ${parsed.path ?? 'vault'}): ${parsed.error}`;
        }
      } catch {
        // Keep original message
      }

      return (
        <div className="min-h-screen bg-[#0E1310] text-[#E8ECE9] flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl border border-white/15 bg-[#151C18] p-6 space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-amber-400">
              JARVIS Mark-LVI Recovery Guard
            </div>
            <h1 className="text-lg font-semibold">Application Recovery Triggered</h1>
            <p className="text-xs font-mono text-[#CBD3CE] break-words">{friendlyNote}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#5DBE8A] text-[#0E1310] text-xs font-semibold cursor-pointer"
            >
              Reload Command Center
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
