import { Component, type ReactNode } from "react";

/** Keeps the menu usable when one page cannot be drawn. Give it a key, so that another page starts afresh. */
export class ErrorBoundary extends Component<{ children: ReactNode; quiet?: boolean }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.quiet) return null;
    return (
      <div role="alert" className="min-h-[60vh] flex flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-extrabold text-fg">This page could not be shown</h1>
        <p className="max-w-md text-muted">Reload it, or choose another page from the menu.</p>
        <button type="button" onClick={() => window.location.reload()} className="btn-main px-6">Reload page</button>
      </div>
    );
  }
}
