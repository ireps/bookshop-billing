// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import RowMenu, { MenuItem } from '../src/components/RowMenu'
import { Dialog } from '../src/components/Dialog'

describe('RowMenu', () => {
  it('opens under its button, moves focus into the list and closes on Escape back to the button', () => {
    const onDelete = vi.fn()
    render(<RowMenu label="bill A · 1"><MenuItem onClick={onDelete}>Void</MenuItem><MenuItem onClick={onDelete}>Delete</MenuItem></RowMenu>)
    const trigger = screen.getByRole('button', { name: 'More actions for bill A · 1' })
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const voidItem = screen.getByRole('button', { name: 'Void' })
    expect(voidItem.parentElement?.className).toContain('fixed')
    expect(document.activeElement).toBe(voidItem)
    fireEvent.keyDown(voidItem, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })
})

describe('Dialog', () => {
  it('keeps Tab inside the dialog', () => {
    render(<Dialog title="Delete bill" onClose={() => {}} footer={<><button>Cancel</button><button>Delete for good</button></>}>Body</Dialog>)
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    const erase = screen.getByRole('button', { name: 'Delete for good' })
    erase.focus()
    fireEvent.keyDown(erase, { key: 'Tab' })
    expect(document.activeElement).toBe(cancel)
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(erase)
  })
})
