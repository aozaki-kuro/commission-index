import { Toggle as TogglePrimitive } from '@base-ui/react/toggle'
import { cva } from 'class-variance-authority'
import { createContext, use } from 'react'
import { focusOutlineClass, mergeClassName } from '../lib/cn'

export type ToggleVariant = 'segmented' | 'ghost' | 'outline' | 'unstyled'
export type ToggleSize = 'default' | 'sm' | 'xs' | 'none'

export interface ToggleGroupContextValue {
  size?: ToggleSize
  variant?: ToggleVariant
}

export const ToggleGroupContext = createContext<ToggleGroupContextValue | null>(null)

const toggleBaseClass = [
  'inline-flex shrink-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none',
  focusOutlineClass,
  'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
  '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
].join(' ')

export const toggleVariants = cva('', {
  variants: {
    variant: {
      segmented: `${toggleBaseClass} rounded-md text-gray-600 transition-[background-color,color,box-shadow] hover:text-gray-900 data-[pressed]:bg-white data-[pressed]:text-gray-950 data-[pressed]:shadow-xs aria-pressed:bg-white aria-pressed:text-gray-950 aria-pressed:shadow-xs dark:text-gray-400 dark:hover:text-gray-200 dark:data-[pressed]:bg-gray-900 dark:data-[pressed]:text-gray-100 dark:aria-pressed:bg-gray-900 dark:aria-pressed:text-gray-100`,
      ghost: `${toggleBaseClass} rounded-lg border border-transparent text-gray-700 hover:bg-gray-900/6 hover:text-gray-950 data-[pressed]:bg-gray-200/80 data-[pressed]:text-gray-950 aria-pressed:bg-gray-200/80 aria-pressed:text-gray-950 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white dark:data-[pressed]:bg-white/16 dark:data-[pressed]:text-white dark:aria-pressed:bg-white/16 dark:aria-pressed:text-white`,
      outline: `${toggleBaseClass} rounded-lg border border-gray-300/90 bg-white text-gray-800 hover:bg-gray-100/80 hover:text-gray-950 data-[pressed]:border-transparent data-[pressed]:bg-gray-900 data-[pressed]:text-white data-[pressed]:hover:bg-gray-800 dark:border-gray-700 dark:bg-gray-900/60 dark:text-gray-200 dark:hover:bg-white/10 dark:hover:text-white dark:data-[pressed]:border-transparent dark:data-[pressed]:bg-gray-100 dark:data-[pressed]:text-gray-950 dark:data-[pressed]:hover:bg-gray-200`,
      unstyled: '',
    },
    size: {
      default: '',
      sm: '',
      xs: '',
      none: '',
    },
  },
  compoundVariants: [
    {
      variant: 'ghost',
      size: 'default',
      className: 'h-9 px-3.5 text-sm pointer-coarse:min-h-11',
    },
    {
      variant: 'ghost',
      size: 'sm',
      className: 'h-8 px-3 text-caption pointer-coarse:min-h-11',
    },
    {
      variant: 'ghost',
      size: 'xs',
      className: 'h-7 rounded-md px-2.5 text-xs pointer-coarse:min-h-11',
    },
    {
      variant: 'outline',
      size: 'default',
      className: 'h-9 px-3.5 text-sm pointer-coarse:min-h-11',
    },
    {
      variant: 'outline',
      size: 'sm',
      className: 'h-8 px-3 text-caption pointer-coarse:min-h-11',
    },
    {
      variant: 'outline',
      size: 'xs',
      className: 'h-7 rounded-md px-2.5 text-xs pointer-coarse:min-h-11',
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
    {
      variant: 'segmented',
      size: 'xs',
      className: 'h-6 px-2 text-xs pointer-coarse:min-h-11',
    },
  ],
  defaultVariants: {
    variant: 'outline',
    size: 'default',
  },
})

export type ToggleProps<Value extends string = string> = TogglePrimitive.Props<Value> & {
  variant?: ToggleVariant
  size?: ToggleSize
}

export function Toggle<Value extends string = string>({
  className,
  variant,
  size,
  ...props
}: ToggleProps<Value>) {
  const context = use(ToggleGroupContext)
  const resolvedVariant: ToggleVariant = variant ?? context?.variant ?? 'outline'
  const resolvedSize: ToggleSize = size ?? context?.size ?? 'default'

  if (resolvedVariant === 'unstyled') {
    return (
      <TogglePrimitive
        data-slot="toggle"
        className={className}
        {...props}
      />
    )
  }

  return (
    <TogglePrimitive
      data-slot="toggle"
      className={mergeClassName(
        toggleVariants({ variant: resolvedVariant, size: resolvedSize }),
        className,
      )}
      {...props}
    />
  )
}
