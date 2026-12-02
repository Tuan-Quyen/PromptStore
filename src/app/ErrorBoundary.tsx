import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

type Props = { children: ReactNode }
type State = { failed: boolean }

/** Last resort for a render crash: a plain message and a reload, never the stack or any token. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled render error', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="flex min-h-svh items-center justify-center bg-sidebar p-6">
        <div role="alert" className="space-y-4 text-center">
          <h1 className="text-xl font-semibold">Something went wrong</h1>
          <p className="text-sm text-muted-foreground">Reload the page. If it keeps happening, restart the app.</p>
          <Button onClick={() => window.location.reload()}>Reload page</Button>
        </div>
      </main>
    )
  }
}
