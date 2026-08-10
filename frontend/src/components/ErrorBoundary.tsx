/**
 * Route-level error boundary. Without one, a render error in any leaf
 * component unmounts the whole tree and the app white-screens.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button, Card, Text, Title } from "@tremor/react";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function ErrorFallback({ error }: { error: unknown }) {
  const navigate = useNavigate();

  return (
    <main className="mx-auto max-w-4xl p-6">
      <button
        onClick={() => navigate(-1)}
        className="mb-4 text-sm text-tremor-content hover:text-tremor-content-strong dark:text-dark-tremor-content dark:hover:text-dark-tremor-content-strong"
      >
        ← Back
      </button>

      <Card>
        <Title>Something went wrong</Title>
        <Text className="mt-1 text-tremor-content dark:text-dark-tremor-content">
          This page failed to render. Go back to keep browsing, or reload — if
          the dashboard was deployed recently, a reload picks up the version
          that matches the API.
        </Text>
        <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-tremor-small border border-tremor-border bg-tremor-background-subtle p-2 text-xs text-tremor-content dark:border-dark-tremor-border dark:bg-dark-tremor-background-subtle dark:text-dark-tremor-content">
          {message(error)}
        </pre>
        <Button
          size="xs"
          variant="secondary"
          className="mt-4"
          onClick={() => window.location.reload()}
        >
          Reload page
        </Button>
      </Card>
    </main>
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
      return <ErrorFallback error={this.state.error} />;
    }
    return this.props.children;
  }
}

export function ErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundaryInner resetKey={pathname}>{children}</ErrorBoundaryInner>
  );
}
