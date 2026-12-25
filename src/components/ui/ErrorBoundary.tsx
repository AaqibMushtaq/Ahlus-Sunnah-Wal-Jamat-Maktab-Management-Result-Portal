import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected application error.' };
  }

  componentDidCatch(error: Error) {
    console.error('Portal ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-cream-100 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-red-200 shadow-lg overflow-hidden">
            <div className="bg-navy-900 px-6 py-5 text-white border-b-4 border-gold-500 flex items-center gap-3">
              <AlertTriangle className="h-6 w-6 text-gold-400 shrink-0" />
              <div>
                <h1 className="text-base font-extrabold">Something went wrong</h1>
                <p className="text-xs text-cream-200/80">Ihya-ul-Makatib Khrew Portal</p>
              </div>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs font-mono bg-red-50 border border-red-200 rounded-xl p-3 text-red-800 break-words">
                {this.state.message}
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="btn-primary w-full py-2.5"
              >
                <RefreshCw className="h-4 w-4" /> Reload Portal
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
