import type { ToggleGroupContextValue, ToggleSize, ToggleVariant } from './toggle'
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group'
import { cva } from 'class-variance-authority'
import { useMemo } from 'react'
import { mergeClassName } from '../lib/cn'
import { ToggleGroupContext } from './toggle'

export type ToggleGroupVariant = 'segmented' | 'plain'

export const toggleGroupVariants = cva('', {
  variants: {
    variant: {
      segmented:
        'relative inline-flex w-fit max-w-full items-center gap-1 rounded-lg border border-gray-200/90 bg-gray-200/70 p-0.5 dark:border-gray-800 dark:bg-white/6',
      plain: 'flex flex-wrap items-center gap-2',
    },
  },
  defaultVariants: {
    variant: 'segmented',
  },
})

export type ToggleGroupProps<Value extends string = string> = ToggleGroupPrimitive.Props<Value> & {
  variant?: ToggleGroupVariant
  size?: ToggleSize
}

export function ToggleGroup<Value extends string = string>({
  className,
  variant = 'segmented',
  size,
  ...props
}: ToggleGroupProps<Value>) {
  const toggleVariant: ToggleVariant | undefined = variant === 'segmented'
    ? 'segmented'
    : undefined
  const contextValue = useMemo<ToggleGroupContextValue>(() => ({
    size,
    variant: toggleVariant,
  }), [size, toggleVariant])

  return (
    <ToggleGroupContext value={contextValue}>
      <ToggleGroupPrimitive
        data-slot="toggle-group"
        data-variant={variant}
        className={mergeClassName(toggleGroupVariants({ variant }), className)}
        {...props}
      />
    </ToggleGroupContext>
  )
}
