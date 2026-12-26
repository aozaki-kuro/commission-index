import type { VariantProps } from 'class-variance-authority'
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { cva } from 'class-variance-authority'
import { createContext, use, useMemo } from 'react'
import { cn } from '../lib/cn'

function mergeClassName<State>(
  base: string,
  className: string | ((state: State) => string | undefined) | undefined,
): string | ((state: State) => string) {
  if (typeof className === 'function') {
    return (state: State) => cn(base, className(state))
  }
  return cn(base, className)
}

export type TabsVariant = 'line' | 'segmented'
export type TabsSize = 'default' | 'sm'

interface TabsContextValue {
  size: TabsSize
  variant: TabsVariant
}

const TabsContext = createContext<TabsContextValue>({
  size: 'default',
  variant: 'line',
})

export type TabsProps = TabsPrimitive.Root.Props

export function Tabs({ className, ...props }: TabsProps) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={mergeClassName('flex min-w-0 flex-col', className)}
      {...props}
    />
  )
}

export const tabsListVariants = cva(
  'relative inline-flex max-w-full items-center',
  {
    variants: {
      variant: {
        line: 'w-full items-end gap-0 border-b border-gray-300/80 dark:border-gray-700',
        segmented: 'w-fit gap-1 rounded-lg border border-gray-200/90 bg-gray-100/80 p-0.5 dark:border-gray-800 dark:bg-white/6',
      },
      size: {
        default: '',
        sm: '',
      },
    },
    defaultVariants: {
      variant: 'line',
      size: 'default',
    },
  },
)

export type TabsListProps = TabsPrimitive.List.Props
  & VariantProps<typeof tabsListVariants>

export function TabsList({
  className,
  size = 'default',
  variant = 'line',
  ...props
}: TabsListProps) {
  const resolvedVariant: TabsVariant = variant ?? 'line'
  const resolvedSize: TabsSize = size ?? 'default'
  const contextValue = useMemo<TabsContextValue>(() => ({
    size: resolvedSize,
    variant: resolvedVariant,
  }), [resolvedSize, resolvedVariant])

  return (
    <TabsContext value={contextValue}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={resolvedVariant}
        className={mergeClassName(
          tabsListVariants({ size: resolvedSize, variant: resolvedVariant }),
          className,
        )}
        {...props}
      />
    </TabsContext>
  )
}

export const tabsTriggerVariants = cva(
  [
    'group/tab relative inline-flex shrink-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400',
    'disabled:pointer-events-none disabled:opacity-50',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
  ],
  {
    variants: {
      variant: {
        line: [
          'text-gray-500 transition-[color,opacity] hover:text-gray-800 hover:opacity-80',
          'data-[active]:text-gray-900 dark:text-gray-400 dark:hover:text-gray-200 dark:data-[active]:text-gray-100',
        ],
        segmented: [
          'rounded-md text-gray-600 transition-[background-color,color,box-shadow] hover:text-gray-900',
          'data-[active]:bg-white data-[active]:text-gray-950 data-[active]:shadow-xs',
          'dark:text-gray-400 dark:hover:text-gray-200 dark:data-[active]:bg-gray-900 dark:data-[active]:text-gray-100',
        ],
      },
      size: {
        default: '',
        sm: '',
      },
    },
    compoundVariants: [
      {
        variant: 'line',
        size: 'default',
        className: 'h-9 px-2.5 text-sm/5 pointer-coarse:min-h-11',
      },
      {
        variant: 'line',
        size: 'sm',
        className: 'h-8 px-2 text-caption/5 pointer-coarse:min-h-11',
      },
      {
        variant: 'segmented',
        size: 'default',
        className: 'h-8 px-3 text-sm pointer-coarse:min-h-11',
      },
      {
        variant: 'segmented',
        size: 'sm',
        className: 'h-7 px-2.5 text-caption pointer-coarse:min-h-11',
      },
    ],
    defaultVariants: {
      variant: 'line',
      size: 'default',
    },
  },
)

export interface TabsTriggerProps extends TabsPrimitive.Tab.Props {
  size?: TabsSize
  variant?: TabsVariant
}

export function TabsTrigger({
  children,
  className,
  size,
  variant,
  ...props
}: TabsTriggerProps) {
  const context = use(TabsContext)
  const resolvedVariant = variant ?? context.variant
  const resolvedSize = size ?? context.size

  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      data-variant={resolvedVariant}
      className={mergeClassName(
        tabsTriggerVariants({ size: resolvedSize, variant: resolvedVariant }),
        className,
      )}
      {...props}
    >
      {children}
      {resolvedVariant === 'line' && (
        <span
          data-slot="tabs-line-indicator"
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-px h-px origin-left scale-x-0 rounded-full bg-current opacity-0 transition-[scale,opacity] duration-200 group-data-[active]/tab:scale-x-100 group-data-[active]/tab:opacity-100 motion-reduce:transition-none"
        />
      )}
    </TabsPrimitive.Tab>
  )
}

export type TabsIndicatorProps = TabsPrimitive.Indicator.Props

export function TabsIndicator({ className, ...props }: TabsIndicatorProps) {
  return (
    <TabsPrimitive.Indicator
      data-slot="tabs-indicator"
      className={mergeClassName(
        'pointer-events-none absolute -bottom-px left-[var(--active-tab-left)] h-px w-[var(--active-tab-width)] origin-left rounded-full bg-gray-900 transition-[left,width,scale,opacity] duration-200 motion-reduce:transition-none dark:bg-gray-100',
        className,
      )}
      {...props}
    />
  )
}

export type TabsContentProps = TabsPrimitive.Panel.Props

export function TabsContent({ className, ...props }: TabsContentProps) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={mergeClassName(
        'min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400',
        className,
      )}
      {...props}
    />
  )
}
