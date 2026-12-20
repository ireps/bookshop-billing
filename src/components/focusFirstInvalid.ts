type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

function isInvalid(element: Element) {
  if (element.getAttribute('aria-invalid') === 'true') return true
  const field = element as Field
  return field.willValidate === true && field.validity?.valid === false
}

/** Scrolls to and focuses the first invalid form field, so an error message points somewhere visible. Returns whether one was found. */
export function focusFirstInvalid(root: ParentNode = document): boolean {
  const field = [...root.querySelectorAll<HTMLElement>('input, select, textarea, [aria-invalid="true"]')].find(isInvalid)
  if (!field) return false
  field.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  field.focus({ preventScroll: true })
  return true
}
