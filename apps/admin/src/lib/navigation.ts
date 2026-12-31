import type { MouseEvent } from 'react'
import { createContext, use } from 'react'

export type AdminNavigateFn = (path: string) => void

function fallbackAdminNavigate(path: string) {
  if (typeof window === 'undefined') {
    return
  }
  window.history.pushState(null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export const AdminNavigationContext = createContext<AdminNavigateFn>(fallbackAdminNavigate)

export function useAdminNavigate(): AdminNavigateFn {
  return use(AdminNavigationContext)
}

export function shouldHandleInternalNavigation(event: MouseEvent<HTMLAnchorElement>) {
  return !event.defaultPrevented
    && event.button === 0
    && !event.metaKey
    && !event.ctrlKey
    && !event.shiftKey
    && !event.altKey
}

export function getWindowScrollTop() {
  return Math.max(window.scrollY, 0)
}
