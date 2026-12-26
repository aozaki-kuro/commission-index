// WebKit/Safari fires `compositionend` before the confirming `keydown` (with `isComposing: false`
// and `keyCode: 229`), so checking `isComposing` alone misses Safari IME commits.
export function isImeComposingKeyEvent(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229
}
