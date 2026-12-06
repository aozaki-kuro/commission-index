import { preloadAdminAnalytics, preloadAdminJson } from '../lib/adminApi'
import { getAdminSectionForPath, normalizeAdminPath } from './sections'

export const loadOverviewPage = () => import('../pages/AdminOverviewPage').then(m => ({ default: m.AdminOverviewPage }))
export const loadEditPage = () => import('../pages/AdminEditPage').then(m => ({ default: m.AdminEditPage }))
export const loadAliasesPage = () => import('../pages/AdminAliasesPage').then(m => ({ default: m.AdminAliasesPage }))
export const loadSuggestionPage = () => import('../pages/AdminSuggestionPage').then(m => ({ default: m.AdminSuggestionPage }))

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
      void loadOverviewPage()
      break
    case 'edit':
      void loadEditPage()
      break
    case 'aliases':
      void loadAliasesPage()
      break
    case 'suggestion':
      void loadSuggestionPage()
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
