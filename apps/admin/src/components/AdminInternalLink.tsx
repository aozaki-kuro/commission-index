import type { ReactNode } from 'react'
import { preloadAdminRoute, preloadAdminRouteChunk } from '../app/routePreload'
import { shouldHandleInternalNavigation } from '../lib/navigation'

interface AdminInternalLinkProps {
  href: string
  onNavigate: (path: string) => void
  className?: string
  children: ReactNode
}

export function AdminInternalLink({
  href,
  onNavigate,
  className,
  children,
}: AdminInternalLinkProps) {
  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!shouldHandleInternalNavigation(event)) {
      return
    }

    event.preventDefault()
    onNavigate(href)
  }

  return (
    <a
      href={href}
      className={className}
      onMouseEnter={() => preloadAdminRouteChunk(href)}
      onFocus={() => preloadAdminRouteChunk(href)}
      onPointerDown={(event) => {
        if (event.button === 0) {
          preloadAdminRoute(href)
        }
      }}
      onClick={handleClick}
    >
      {children}
    </a>
  )
}
