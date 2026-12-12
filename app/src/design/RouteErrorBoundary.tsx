import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

type Props = {
  children: ReactNode
  /** When this changes, a prior crash UI clears so the next screen can open. */
  resetKey?: string
  /** Soft chrome (Zuzu / back) — fail quietly instead of blocking the page. */
  soft?: boolean
}

type State = {
  error: Error | null
}

/**
 * Never leave kids on a blank white page after a button press.
 * Catches render crashes and offers a way home.
 */
export class RouteErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Kanz] screen crashed', error, info.componentStack)
    try {
      ;(window as unknown as { __KANZ_LAST_CRASH?: string }).__KANZ_LAST_CRASH =
        `${error?.name || 'Error'}: ${error?.message || String(error)}\n${info.componentStack || ''}`
    } catch {
      /* ignore */
    }
  }

  componentDidUpdate(prevProps: Props): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null })
    }
  }

  private reset = () => {
    this.setState({ error: null })
    window.location.assign('/')
  }

  private retry = () => {
    this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    if (this.props.soft) return null
    const detail =
      typeof window !== 'undefined'
        ? (window as unknown as { __KANZ_LAST_CRASH?: string }).__KANZ_LAST_CRASH
        : ''
    const loop = /Maximum update depth/i.test(detail || this.state.error.message || '')
    return (
      <div className="route-error" role="alert">
        <h2>Oops — that screen hiccuped</h2>
        <p>
          {loop
            ? 'This page got stuck refreshing. Tap Try again — it should open cleanly now.'
            : 'Something went wrong while opening the next page. Let\u2019s go back home.'}
        </p>
        <button type="button" className="btn" onClick={this.retry}>
          Try again
        </button>
        <button type="button" className="btn ghost" onClick={this.reset}>
          Go home
        </button>
      </div>
    )
  }
}

/** Clears the crash UI whenever the route changes. */
export function RouteErrorBoundaryWithReset({ children }: { children: ReactNode }) {
  const location = useLocation()
  return <RouteErrorBoundary resetKey={location.pathname}>{children}</RouteErrorBoundary>
}
