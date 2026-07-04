import { Component, type ErrorInfo, type ReactNode } from 'react'

interface SurfaceErrorBoundaryProps {
  readonly children: ReactNode
  readonly onExit: () => void
  readonly surface: string
}

interface SurfaceErrorBoundaryState {
  readonly failed: boolean
}

export class SurfaceErrorBoundary extends Component<SurfaceErrorBoundaryProps, SurfaceErrorBoundaryState> {
  state: SurfaceErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): SurfaceErrorBoundaryState {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`${this.props.surface} surface failed to render`, error, info)
  }

  render() {
    if (!this.state.failed) return this.props.children

    return (
      <div className="surface-error" role="alert">
        <p className="surface-error-kicker">{this.props.surface}</p>
        <h1 className="surface-error-title">Content could not load.</h1>
        <p className="surface-error-copy">Return to free sail while the course content is corrected.</p>
        <button type="button" className="surface-error-action" onClick={this.props.onExit}>
          Free sail
        </button>
      </div>
    )
  }
}
