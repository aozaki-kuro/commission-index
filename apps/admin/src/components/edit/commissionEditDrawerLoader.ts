import type { ComponentProps, ComponentType } from 'react'
import type { CommissionEditDrawer as CommissionEditDrawerComponent } from './CommissionEditDrawer'
import { createLazyComponentLoader } from '../../lib/lazyComponent'

export type CommissionEditDrawerType = ComponentType<ComponentProps<typeof CommissionEditDrawerComponent>>
export type CommissionEditDrawerLoader = () => Promise<{ CommissionEditDrawer: CommissionEditDrawerType }>

export const commissionEditDrawerLoader = createLazyComponentLoader(() =>
  import('./CommissionEditDrawer').then(module => module.CommissionEditDrawer),
)

export function resetCommissionEditDrawerLoaderForTest(importer?: CommissionEditDrawerLoader) {
  commissionEditDrawerLoader.resetForTest(
    importer
      ? () => importer().then(module => module.CommissionEditDrawer)
      : undefined,
  )
}
