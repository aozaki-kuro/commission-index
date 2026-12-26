import { preloadAdminAnalytics, preloadAdminJson } from '../lib/adminApi'
import { createLazyComponentLoader } from '../lib/lazyComponent'
import { getAdminSectionForPath, normalizeAdminPath } from './sections'

export const overviewPageLoader = createLazyComponentLoader(() =>
  import('../pages/AdminOverviewPage').then(m => m.AdminOverviewPage),
)
export const editPageLoader = createLazyComponentLoader<{ onReady?: () => void }>(() =>
  import('../pages/AdminEditPage').then(m => m.AdminEditPage),
)
export const aliasesPageLoader = createLazyComponentLoader(() =>
  import('../pages/AdminAliasesPage').then(m => m.AdminAliasesPage),
)
export const suggestionPageLoader = createLazyComponentLoader(() =>
  import('../pages/AdminSuggestionPage').then(m => m.AdminSuggestionPage),
)

export const loadOverviewPage = () => overviewPageLoader.load().then(Component => ({ default: Component }))
export const loadEditPage = () => editPageLoader.load().then(Component => ({ default: Component }))
export const loadAliasesPage = () => aliasesPageLoader.load().then(Component => ({ default: Component }))
export const loadSuggestionPage = () => suggestionPageLoader.load().then(Component => ({ default: Component }))

const LEGACY_CREATE_PATH = '/create'
const MERGED_EDIT_PATH = '/edit'

function resolveTargetPath(pathname: string) {
  const normalized = normalizeAdminPath(pathname)
  return normalized === LEGACY_CREATE_PATH
    ? MERGED_EDIT_PATH
    : normalized
}

export function preloadAdminRouteChunk(pathname: string) {
  const section = getAdminSectionForPath(resolveTargetPath(pathname))
  switch (section?.key) {
    case 'overview':
      void overviewPageLoader.load().catch(() => {})
      break
    case 'edit':
      void editPageLoader.load().catch(() => {})
      break
    case 'aliases':
      void aliasesPageLoader.load().catch(() => {})
      break
    case 'suggestion':
      void suggestionPageLoader.load().catch(() => {})
      break
  }
}

export function preloadAdminRoute(pathname: string) {
  const section = getAdminSectionForPath(resolveTargetPath(pathname))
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
    case 'suggestion':
      preloadAdminJson('/api/admin/suggestion')
      break
  }
}
