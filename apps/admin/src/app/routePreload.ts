import type { LazyComponentLoader } from '../lib/lazyComponent'
import type { AdminSectionKey } from './sections'
import { preloadAdminAnalytics, preloadAdminJson } from '../lib/adminApi'
import { createLazyComponentLoader } from '../lib/lazyComponent'
import { getAdminSectionForPath, resolveAdminRoutePath } from './sections'

export interface AdminPageProps {
  onReady?: () => void
}

export const overviewPageLoader = createLazyComponentLoader<AdminPageProps>(() =>
  import('../pages/AdminOverviewPage').then(m => m.AdminOverviewPage),
)
export const editPageLoader = createLazyComponentLoader<AdminPageProps>(() =>
  import('../pages/AdminEditPage').then(m => m.AdminEditPage),
)
export const aliasesPageLoader = createLazyComponentLoader<AdminPageProps>(() =>
  import('../pages/AdminAliasesPage').then(m => m.AdminAliasesPage),
)
export const featuredPageLoader = createLazyComponentLoader<AdminPageProps>(() =>
  import('../pages/AdminFeaturedPage').then(m => m.AdminFeaturedPage),
)

export const pageLoadersBySection: Record<AdminSectionKey, LazyComponentLoader<AdminPageProps>> = {
  overview: overviewPageLoader,
  edit: editPageLoader,
  aliases: aliasesPageLoader,
  featured: featuredPageLoader,
}

export function preloadAdminRouteChunk(pathname: string) {
  const section = getAdminSectionForPath(resolveAdminRoutePath(pathname))
  if (section) {
    void pageLoadersBySection[section.key].load().catch(() => {})
  }
}

export function preloadAdminRoute(pathname: string) {
  const section = getAdminSectionForPath(resolveAdminRoutePath(pathname))
  preloadAdminRouteChunk(pathname)
  switch (section?.key) {
    case 'overview':
      preloadAdminJson('/api/admin/health')
      preloadAdminJson('/api/admin/bootstrap')
      preloadAdminJson('/api/admin/aliases/bootstrap')
      preloadAdminJson('/api/admin/suggestion')
      preloadAdminAnalytics('/api/admin/interest')
      preloadAdminAnalytics('/api/admin/link-clicks')
      break
    case 'edit':
      preloadAdminJson('/api/admin/bootstrap')
      break
    case 'aliases':
      preloadAdminJson('/api/admin/aliases/bootstrap')
      break
    case 'featured':
      preloadAdminJson('/api/admin/bootstrap')
      preloadAdminJson('/api/admin/suggestion')
      break
  }
}
