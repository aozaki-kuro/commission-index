export function prefersReducedMotion(win: Window = window): boolean {
  try {
    return win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  }
  catch {
    return false
  }
}
