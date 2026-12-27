export type AdminSectionKey = 'overview' | 'edit' | 'aliases' | 'suggestion'

interface AdminSectionDefinition {
  key: AdminSectionKey
  label: string
  path: string
  title: string
  description: string
}

export const adminSections: AdminSectionDefinition[] = [
  {
    key: 'overview',
    label: 'Overview',
    path: '/',
    title: 'Admin Overview',
    description: 'Create, maintain, and publish your collection.',
  },
  {
    key: 'edit',
    label: 'Create & Edit',
    path: '/edit',
    title: 'Create & Edit',
    description: 'Add, search, reorder, and maintain characters and commission records.',
  },
  {
    key: 'aliases',
    label: 'Aliases',
    path: '/aliases',
    title: 'Aliases',
    description: 'Connect alternate names and keywords for search.',
  },
  {
    key: 'suggestion',
    label: 'Suggestion',
    path: '/suggestion',
    title: 'Suggestion',
    description: 'Choose the keywords visitors see first on the home page.',
  },
]

const LEGACY_CREATE_PATH = '/create'
const MERGED_EDIT_PATH = '/edit'

const sectionByPath = new Map(adminSections.map(section => [section.path, section]))

export function normalizeAdminPath(pathname: string) {
  if (!pathname || pathname === '/') {
    return '/'
  }

  return pathname.endsWith('/')
    ? pathname.slice(0, -1)
    : pathname
}

export function resolveAdminRoutePath(pathname: string, syncHistory = false) {
  const normalized = normalizeAdminPath(pathname)
  if (normalized === LEGACY_CREATE_PATH) {
    if (syncHistory) {
      window.history.replaceState(null, '', MERGED_EDIT_PATH)
    }
    return MERGED_EDIT_PATH
  }
  return normalized
}

export function getAdminSectionForPath(pathname: string) {
  return sectionByPath.get(normalizeAdminPath(pathname)) ?? null
}
