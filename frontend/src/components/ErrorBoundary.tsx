/**
 * Route-level error boundary. Without one, a render error in any leaf
 * component unmounts the whole tree and the app white-screens.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { BackLink } from "./DetailPage";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function ErrorFallback({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="min-w-0 space-y-5">
      <BackLink fallback="/artists" />
      <section className="surface min-w-0 p-5 sm:p-6" role="alert">
        <h1 className="section-heading">Couldn’t open this page</h1>
        <p className="quiet-text mt-2 break-words text-sm">{message(error)}</p>
        <button type="button" className="control mt-4" onClick={retry}>Retry</button>
      </section>
    </div>
  );
}

interface InnerProps {
  /** Changing this clears a caught error, so navigating away un-sticks it. */
  resetKey: string;
  children: ReactNode;
}

interface State {
  error: unknown;
  resetKey: string;
}

class ErrorBoundaryInner extends Component<InnerProps, State> {
  state: State = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error };
  }

  // Reset on navigation rather than remounting via `key`, so a route that
  // renders fine keeps its state across path changes (e.g. the tab switches
  // under the "*" route).
  static getDerivedStateFromProps(
    props: InnerProps,
    state: State,
  ): Partial<State> | null {
    if (props.resetKey !== state.resetKey) {
      return { error: null, resetKey: props.resetKey };
    }
    return null;
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("Render error:", error, info.componentStack);
  }

  render() {
    if (this.state.error !== null) {
      return <ErrorFallback error={this.state.error} retry={() => this.setState({ error: null })} />;
    }
    return this.props.children;
  }
}

export function ErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  return (
    <ErrorBoundaryInner resetKey={pathname + search}>{children}</ErrorBoundaryInner>
  );
}
