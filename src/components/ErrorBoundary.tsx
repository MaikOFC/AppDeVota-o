import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Erro inesperado na interface:', error, info);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="club-backdrop flex min-h-screen items-center justify-center px-4 text-[#F4EEFF]">
          <div className="w-full max-w-md rounded-2xl border border-[#3B2A5F] bg-[#120C1E] p-7 text-center">
            <h1 className="font-display text-2xl font-bold text-[#F4EEFF]">
              Algo deu errado
            </h1>
            <p className="mt-2 text-sm text-[#CFC2EA]">
              Recarregue a página para continuar no Clube dos Gaymers.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 min-h-[42px] rounded-xl bg-[#A855F7] px-5 py-2 text-sm font-semibold text-[#090510] transition-colors hover:bg-[#B96FFF]"
            >
              Recarregar página
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
