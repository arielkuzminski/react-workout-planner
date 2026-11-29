import { Component, type ReactNode } from 'react';
import { AlertTriangle, Download, RefreshCw, RotateCcw } from 'lucide-react';
import { createEmergencyDump } from '../utils/backup';
import { downloadTextFile } from '../utils/download';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  handleDownloadData = () => {
    let content: string;
    try {
      content = JSON.stringify(createEmergencyDump(localStorage), null, 2);
    } catch {
      content = JSON.stringify({ kind: 'silka-emergency-dump', exportedAt: new Date().toISOString(), rawStorage: {} });
    }
    void downloadTextFile(`silka-kopia-awaryjna-${new Date().toISOString().slice(0, 10)}.json`, content, 'application/json');
  };

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center space-y-4">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-danger-soft flex items-center justify-center">
            <AlertTriangle className="w-7 h-7 text-danger" />
          </div>
          <h1 className="text-xl font-bold text-text-primary">Coś poszło nie tak</h1>
          <p className="text-sm text-text-secondary">
            Wystąpił nieoczekiwany błąd. Twoje dane treningowe nadal są w pamięci przeglądarki.
            Na wszelki wypadek pobierz ich kopię — możesz ją potem zaimportować w Konfiguracji.
          </p>
          <div className="flex flex-col items-center gap-2">
            <button
              onClick={this.handleDownloadData}
              className="inline-flex items-center gap-2 rounded-2xl bg-brand px-5 py-3 font-semibold text-text-inverted transition-colors hover:bg-brand-hover active:bg-brand-active"
            >
              <Download className="w-4 h-4" />
              Pobierz kopię danych
            </button>
            <div className="flex gap-2">
              <button
                onClick={this.handleReset}
                className="inline-flex items-center gap-2 rounded-2xl bg-surface-raised px-4 py-3 text-sm font-semibold text-text-primary transition-colors hover:bg-surface-inset"
              >
                <RotateCcw className="w-4 h-4" />
                Spróbuj ponownie
              </button>
              <button
                onClick={this.handleReload}
                className="inline-flex items-center gap-2 rounded-2xl bg-surface-raised px-4 py-3 text-sm font-semibold text-text-primary transition-colors hover:bg-surface-inset"
              >
                <RefreshCw className="w-4 h-4" />
                Przeładuj
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
