import { useUpdateStore } from '../services/appUpdate'

/** Shown when a new app version has downloaded. The app only reloads when the user says so, never in the middle of a bill. */
export default function UpdatePrompt() {
  const { ready, apply, dismiss } = useUpdateStore()
  if (!ready) return null
  return <div className="update-prompt no-print" role="status">
    <span>A new version of the app is ready.</span>
    <button className="primary" onClick={apply}>Reload now</button>
    <button className="secondary" onClick={dismiss}>Later</button>
  </div>
}
