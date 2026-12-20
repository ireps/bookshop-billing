import { useUpdateStore } from '../services/appUpdate'
import { Alert } from './ui/alert'
import { Button } from './ui/button'

/** Shown when a new app version has downloaded. The app only reloads when the user says so, never in the middle of a bill. */
export default function UpdatePrompt() {
  const { ready, apply, dismiss } = useUpdateStore()
  if (!ready) return null
  return <Alert role="status" className="no-print fixed right-4 bottom-20 left-4 z-50 side:bottom-4 flex max-w-md flex-wrap items-center gap-3 shadow-md sm:left-auto">
    <span className="flex-1">A new version of the app is ready.</span>
    <Button size="sm" variant="outline" onClick={dismiss}>Later</Button>
    <Button size="sm" onClick={apply}>Reload now</Button>
  </Alert>
}
