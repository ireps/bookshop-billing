const TEXT_ENTRY = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable="true"]'

/**
 * iPad Safari can leave the page shifted after the on-screen keyboard closes: what is drawn and where a touch lands
 * drift apart (you have to tap above a button to press it) until the page is scrolled again. Once focus has left
 * every text box, and when the visible area changes size, this sets the scroll position again so they line up.
 * Returns a function that removes the listeners.
 */
export function installTouchViewportFix(win: Window = window): () => void {
  if (!win.matchMedia?.('(pointer: coarse)').matches) return () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  const realign = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      // Still typing in another box: the keyboard is up, leave the page alone.
      if (win.document.activeElement?.matches?.(TEXT_ENTRY)) return
      const max = Math.max(0, win.document.documentElement.scrollHeight - win.innerHeight)
      const y = Math.min(Math.max(0, win.scrollY), max)
      // Moving by a pixel and back makes Safari lay the page out again; the position ends where it was.
      win.scrollTo(0, y === 0 ? 1 : y - 1)
      win.scrollTo(0, y)
    }, 300)
  }
  win.document.addEventListener('focusout', realign)
  win.visualViewport?.addEventListener('resize', realign)
  return () => {
    clearTimeout(timer)
    win.document.removeEventListener('focusout', realign)
    win.visualViewport?.removeEventListener('resize', realign)
  }
}
