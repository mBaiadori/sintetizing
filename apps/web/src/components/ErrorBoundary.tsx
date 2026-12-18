import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly message: string;
}

/**
 * Fronteira global de erro da interface para evitar tela branca em falhas inesperadas de renderização.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Erro inesperado ao renderizar a interface.',
    };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[sintetize-ui] Erro capturado pelo ErrorBoundary:', error, info.componentStack);
  }

  private readonly handleReload = (): void => {
    window.location.reload();
  };

  private readonly handleRecover = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main
        role="alert"
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          background: 'var(--bg-canvas, #f8fafc)',
          color: 'var(--text-primary, #0f172a)',
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        <section
          style={{
            maxWidth: '460px',
            width: '100%',
            padding: '24px',
            borderRadius: '14px',
            border: '1px solid var(--border-subtle, #cbd5e1)',
            background: 'var(--bg-surface, #ffffff)',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
          }}
        >
          <h1 style={{ margin: '0 0 8px', fontSize: '1.15rem' }}>Algo deu errado nesta tela</h1>
          <p style={{ margin: '0 0 16px', fontSize: '0.92rem', opacity: 0.85, lineHeight: 1.45 }}>
            Seus dados locais continuam salvos com segurança neste dispositivo. Você pode tentar
            continuar ou recarregar o aplicativo.
          </p>
          {this.state.message && (
            <pre
              style={{
                margin: '0 0 16px',
                padding: '10px',
                borderRadius: '8px',
                background: 'rgba(15, 23, 42, 0.05)',
                fontSize: '0.78rem',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {this.state.message}
            </pre>
          )}
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={this.handleRecover}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: 'transparent',
                cursor: 'pointer',
              }}
            >
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: 'none',
                background: '#0f172a',
                color: '#ffffff',
                cursor: 'pointer',
              }}
            >
              Recarregar app
            </button>
          </div>
        </section>
      </main>
    );
  }
}
