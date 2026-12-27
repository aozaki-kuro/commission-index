/**
 * Injects a Vite `?inline` CSS string into `document.head` at most once per document.
 * Keeps closed-modal and off-viewport island CSS out of SSR `<head>` while avoiding any
 * extra network RTT or async FOUC when the lazy island module evaluates on the client.
 */
export function injectLazyStyleOnce(id: string, css: string, doc: Document | undefined = typeof document !== 'undefined'
  ? document
  : undefined): void {
  if (!doc || !css)
    return
  const selector = `style[data-lazy-css="${id}"]`
  if (doc.head?.querySelector(selector))
    return
  const style = doc.createElement('style')
  style.dataset.lazyCss = id
  style.textContent = css
  doc.head?.appendChild(style)
}
