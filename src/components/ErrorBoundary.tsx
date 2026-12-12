"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

interface State {
  hasError: boolean;
}

/** Catches unexpected rendering errors so the user can recover without leaking session data. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Intentionally do not log user export payloads or send telemetry anywhere.
  }

  private reset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="shell">
          <main className="working" role="alert">
            <h1>Something went wrong in this tab.</h1>
            <p style={{ marginTop: 14 }}>
              AdSight hit an unexpected error while displaying your results. Your files were not uploaded or saved anywhere.
            </p>
            <div className="row" style={{ marginTop: 18 }}>
              <button className="btn cobalt" onClick={this.reset}>
                Erase and start over
              </button>
            </div>
          </main>
        </div>
      );
    }
    return this.props.children;
  }
}
