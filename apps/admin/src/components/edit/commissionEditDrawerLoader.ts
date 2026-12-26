import type { ComponentProps, ComponentType } from 'react'
import type { LazyComponentLoader } from '../../lib/lazyComponent'
import type { CommissionEditDrawer as CommissionEditDrawerComponent } from './CommissionEditDrawer'

export type CommissionEditDrawerType = ComponentType<ComponentProps<typeof CommissionEditDrawerComponent>>
export type CommissionEditDrawerLoader = () => Promise<{ CommissionEditDrawer: CommissionEditDrawerType }>

const defaultImportEditDrawer: CommissionEditDrawerLoader = () =>
  import('./CommissionEditDrawer')

let editDrawerImporter: CommissionEditDrawerLoader = defaultImportEditDrawer
let editDrawerModule: Promise<CommissionEditDrawerType> | null = null
const editDrawerListeners = new Set<() => void>()

function notifyEditDrawerListeners() {
  for (const listener of editDrawerListeners) {
    listener()
  }
}

export function subscribeCommissionEditDrawer(listener: () => void) {
  editDrawerListeners.add(listener)
  return () => {
    editDrawerListeners.delete(listener)
  }
}

// Kept as a module-level property read (not React state or a render-time getter call)
// so react-hooks/static-components does not treat the loaded component as created during render.
export const commissionEditDrawerCache: { Component: CommissionEditDrawerType | null } = {
  Component: null,
}

// Cache success only: a failed chunk fetch must stay retryable on the next click, not poison the session.
export function loadCommissionEditDrawer(): Promise<CommissionEditDrawerType> {
  if (commissionEditDrawerCache.Component) {
    return Promise.resolve(commissionEditDrawerCache.Component)
  }
  if (!editDrawerModule) {
    const pending = editDrawerImporter().then(
      (module) => {
        if (editDrawerModule === pending) {
          commissionEditDrawerCache.Component = module.CommissionEditDrawer
          notifyEditDrawerListeners()
        }
        return module.CommissionEditDrawer
      },
      (error: unknown) => {
        if (editDrawerModule === pending) {
          editDrawerModule = null
        }
        throw error
      },
    )
    editDrawerModule = pending
  }
  return editDrawerModule
}

export function resetCommissionEditDrawerLoaderForTest(
  importer: CommissionEditDrawerLoader = defaultImportEditDrawer,
) {
  editDrawerImporter = importer
  editDrawerModule = null
  commissionEditDrawerCache.Component = null
  notifyEditDrawerListeners()
}

export const commissionEditDrawerLoader: LazyComponentLoader<ComponentProps<typeof CommissionEditDrawerComponent>> = {
  cache: commissionEditDrawerCache,
  load: loadCommissionEditDrawer,
  subscribe: subscribeCommissionEditDrawer,
}
