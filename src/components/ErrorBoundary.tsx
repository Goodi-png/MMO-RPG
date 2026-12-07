import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Непередбачена помилка інтерфейсу',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Application ErrorBoundary caught:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0f17] p-6 text-[#f3efe6]">
          <div className="w-full max-w-md rounded-xl border border-amber-500/30 bg-[#121826] p-6 shadow-2xl">
            <h1 className="font-display text-2xl font-bold text-amber-300">
              Світ Етерії тимчасово зупинився
            </h1>
            <p className="mt-2 text-sm text-slate-300 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
            >
              Перезавантажити світ
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
