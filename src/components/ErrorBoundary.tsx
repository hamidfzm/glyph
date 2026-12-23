import { Component, type ErrorInfo, type ReactNode } from "react";
import { captureException } from "@/lib/telemetry";

interface ErrorBoundaryProps {
  fallback: ReactNode;
  /** What the children render from. After an error, a change in any of these tries them again. */
  resetKeys?: readonly unknown[];
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  resetKeys: readonly unknown[];
}

const NO_KEYS: readonly unknown[] = [];

// Render-error boundary: around the whole app in main.tsx, and around each
// piece of content that must fail alone. Reports through the telemetry facade
// instead of Sentry's own boundary component so the SDK stays out of the
// startup bundle (it loads only after the production opt-in).
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, resetKeys: NO_KEYS };

  static getDerivedStateFromProps(
    { resetKeys = NO_KEYS }: ErrorBoundaryProps,
    state: ErrorBoundaryState,
  ): ErrorBoundaryState | null {
    const isSame =
      resetKeys.length === state.resetKeys.length &&
      resetKeys.every((key, i) => Object.is(key, state.resetKeys[i]));
    return isSame ? null : { hasError: false, resetKeys };
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    // Keep the component trail Sentry.ErrorBoundary used to attach.
    captureException(error, {
      contexts: { react: { componentStack: errorInfo.componentStack } },
    });
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}
