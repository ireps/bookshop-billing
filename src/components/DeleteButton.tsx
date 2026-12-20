import { useId, useState } from 'react'
import { repository } from '../db/localRepository'
import { DeletionService, type DeletableType, type DeletePlan } from '../services/deletion'

const service = new DeletionService(repository)

interface DeleteButtonProps {
  type: DeletableType
  id: string
  /** Called after the record was erased or made inactive, with a message for the Toast. Reload the screen's data here. */
  onDone: (message: string) => void
  onError: (message: string) => void
  /** Short name for the button's accessible label, e.g. "bill A · 11". */
  name?: string
}

/**
 * A Delete button. It shows what will be erased with the record and asks to confirm. Erasing is complete: nothing is
 * kept. When the record cannot be erased it says why, and offers Inactive for partners, books and price lines.
 */
export default function DeleteButton({ type, id, onDone, onError, name }: DeleteButtonProps) {
  const [plan, setPlan] = useState<DeletePlan>()
  const [busy, setBusy] = useState(false)
  const titleId = useId()

  async function open() {
    try { setPlan(await service.plan(type, id)) } catch (caught) { onError(caught instanceof Error ? caught.message : 'Could not check this record') }
  }

  async function run(action: () => Promise<void>, message: string) {
    setBusy(true)
    try {
      await action()
      setPlan(undefined)
      onDone(message)
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : 'Nothing was erased')
    } finally {
      setBusy(false)
    }
  }

  const close = () => setPlan(undefined)
  return <>
    <button type="button" className="secondary danger" aria-label={name ? `Delete ${name}` : undefined} onClick={() => void open()}>Delete</button>
    {plan && <div className="dialog-backdrop" onKeyDown={(event) => { if (event.key === 'Escape') close() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>Delete {plan.label}</h2>
        {plan.blocked ? <p className="error">{plan.blocked}</p> : <>
          {plan.alsoErases.length > 0 && <>
            <p>This also erases:</p>
            <ul>{plan.alsoErases.map((item) => <li key={item}>{item}</li>)}</ul>
          </>}
          <p><strong>This cannot be undone.</strong> Nothing about it is kept, so totals, stock and partner balances change as if it never happened.</p>
        </>}
        <div className="dialog-actions">
          <button type="button" className="secondary" autoFocus onClick={close}>Cancel</button>
          {plan.blocked && plan.canDeactivate && (type === 'Partner' || type === 'Book' || type === 'BookSupply') && <button type="button" className="primary" disabled={busy}
            onClick={() => void run(() => service.deactivate(type, id), `${plan.label} is now inactive.`)}>Mark inactive instead</button>}
          {!plan.blocked && <button type="button" className="primary danger" disabled={busy}
            onClick={() => void run(() => service.erase(type, id), `${plan.label} was deleted.`)}>Delete for good</button>}
        </div>
      </div>
    </div>}
  </>
}
