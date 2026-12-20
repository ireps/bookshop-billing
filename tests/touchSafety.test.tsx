// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installTouchViewportFix } from '../src/lib/touchViewport'
import ErrorBoundary from '../src/components/ErrorBoundary'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('Taps stay on target after the iPad keyboard closes', () => {
  const setup = (coarse: boolean) => {
    vi.useFakeTimers()
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({ matches: coarse && query.includes('coarse'), media: query } as MediaQueryList))
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const remove = installTouchViewportFix()
    return { scrollTo, remove }
  }

  it('re-sets the scroll position once focus leaves a text box and no other box takes it', () => {
    const { scrollTo, remove } = setup(true)
    const input = document.createElement('input'); document.body.append(input); input.focus()
    input.blur(); document.dispatchEvent(new FocusEvent('focusout'))
    vi.advanceTimersByTime(400)
    expect(scrollTo).toHaveBeenCalled()
    remove(); input.remove()
  })

  it('does nothing while the keyboard is still up (focus moved to another box)', () => {
    const { scrollTo, remove } = setup(true)
    const a = document.createElement('input'), b = document.createElement('input'); document.body.append(a, b)
    a.focus(); b.focus(); document.dispatchEvent(new FocusEvent('focusout'))
    vi.advanceTimersByTime(400)
    expect(scrollTo).not.toHaveBeenCalled()
    remove(); a.remove(); b.remove()
  })

  it('is not installed on devices without touch', () => {
    const { scrollTo, remove } = setup(false)
    document.dispatchEvent(new FocusEvent('focusout'))
    vi.advanceTimersByTime(400)
    expect(scrollTo).not.toHaveBeenCalled()
    remove()
  })
})

describe('A screen that fails shows a way out instead of a dead page', () => {
  function Boom(): never { throw new Error('Kaboom') }

  it('shows what went wrong, with Reload and Home', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const onHome = vi.fn()
    render(<ErrorBoundary onHome={onHome}><Boom /></ErrorBoundary>)
    expect(screen.getByRole('alert').textContent).toMatch(/Kaboom/)
    expect(screen.getByRole('button', { name: 'Reload app' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Go to Home' }))
    expect(onHome).toHaveBeenCalled()
  })

  it('a screen that failed to load after an update reloads the app once by itself', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    sessionStorage.clear()
    const reload = vi.fn()
    function Stale(): never { throw new TypeError('Importing a module script failed.') }
    render(<ErrorBoundary onHome={() => {}} reload={reload}><Stale /></ErrorBoundary>)
    expect(reload).toHaveBeenCalledTimes(1)
    cleanup()
    render(<ErrorBoundary onHome={() => {}} reload={reload}><Stale /></ErrorBoundary>)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
