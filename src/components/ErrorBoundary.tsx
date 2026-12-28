import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Ocurrió un error inesperado en la aplicación.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-linen flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-linen-card border border-linen-border rounded-xl p-8 space-y-4">
            <h1 className="text-xl font-semibold text-ink">
              No pudimos completar esta operación
            </h1>
            <p className="text-sm text-ink-secondary leading-relaxed">
              Se produjo un problema de permisos o conexión con la base de datos. Verifica tu sesión e intenta nuevamente.
            </p>
            <p className="text-xs font-mono text-ink-muted bg-linen border border-linen-border rounded-lg p-3 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 text-sm font-semibold text-linen-card bg-sage hover:bg-sage-hover rounded-lg transition-colors"
            >
              Recargar plataforma
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
