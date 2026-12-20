import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from './ui/button'
import { Alert } from './ui/alert'

interface Props {
  children: ReactNode
  onHome: () => void
  /** Reloads the page; replaced in tests. */
  reload?: () => void
}

const RELOADED = 'onlycartoons.reloadedForUpdate'
// After an update, a screen's file from the old version may be gone: Safari and Chrome word it differently.
const isStaleFile = (error: Error) => /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Loading chunk/i.test(error.message)

/** Catches a screen that fails, so the app shows what happened and a way out instead of going blank. */
export default class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen failed', error, info.componentStack)
    // Reload once to pick up the new version's files; if it fails again, show the message instead of looping.
    if (isStaleFile(error) && sessionStorage.getItem(RELOADED) !== '1') {
      sessionStorage.setItem(RELOADED, '1')
      this.reload()
    }
  }

  private reload = () => (this.props.reload ?? (() => window.location.reload()))()

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return <Alert variant="destructive" role="alert" className="grid gap-3">
      <div className="grid gap-1">
        <strong className="font-medium">This screen stopped working.</strong>
        <span className="text-sm">Your saved bills and records are safe. Reload the app to carry on. If it happens again, tell us this message: {error.message}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={this.reload}>Reload app</Button>
        <Button variant="outline" onClick={() => { this.setState({ error: null }); this.props.onHome() }}>Go to Home</Button>
      </div>
    </Alert>
  }
}
