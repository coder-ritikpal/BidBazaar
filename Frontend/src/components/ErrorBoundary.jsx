import React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  handleGoHome = () => {
    window.location.assign('/');
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen flex items-center justify-center p-4 bg-gray-50 text-gray-900 dark:bg-[#050510] dark:text-gray-100 transition-colors duration-300"
        >
          <div className="w-full max-w-md rounded-2xl border border-purple-200 bg-white/90 p-8 text-center shadow-[0_8px_32px_rgba(168,85,247,0.15)] backdrop-blur-xl dark:border-purple-500/20 dark:bg-[#0f0c29]/80">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
              <AlertTriangle className="h-7 w-7" />
            </div>

            <h1 className="mb-2 text-2xl font-extrabold text-gray-900 dark:text-white">
              Something went wrong
            </h1>
            <p className="mb-6 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
              An unexpected error occurred while rendering this page. You can try again or return to the home page.
            </p>

            {import.meta.env.DEV && this.state.error?.message && (
              <p className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-left font-mono text-xs text-rose-700 break-words dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                {this.state.error.message}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                onClick={this.handleRetry}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-purple-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md transition-colors hover:bg-purple-700"
              >
                <RefreshCw className="h-4 w-4" />
                Try Again
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-5 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-purple-500/30 dark:bg-[#050510]/60 dark:text-gray-200 dark:hover:bg-purple-900/40"
              >
                <Home className="h-4 w-4" />
                Go to Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
