import type { VariantProps } from 'class-variance-authority'
import { Switch as SwitchPrimitive } from '@base-ui/react/switch'
import { cva } from 'class-variance-authority'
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

export const switchTrackVariants = cva(
  [
    'flex shrink-0 items-center rounded-full bg-gray-300 p-0.5 transition-[background-color]',
    'group-hover/switch:bg-gray-400/80',
    'group-data-[checked]/switch:bg-gray-900 group-hover/switch:group-data-[checked]/switch:bg-gray-800',
    'dark:bg-gray-700 dark:group-hover/switch:bg-gray-600',
    'dark:group-data-[checked]/switch:bg-gray-100 dark:group-hover/switch:group-data-[checked]/switch:bg-gray-200',
  ],
  {
    variants: {
      size: {
        default: 'h-5 w-9',
        sm: 'h-4 w-7',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
)

export const switchThumbVariants = cva(
  [
    'block rounded-full bg-white shadow-xs transition-[translate,background-color] duration-150 ease-[var(--ease-enter)] motion-reduce:transition-none',
    'dark:bg-gray-200 dark:data-[checked]:bg-gray-950',
  ],
  {
    variants: {
      size: {
        default: 'size-4 data-[checked]:translate-x-4',
        sm: 'size-3 data-[checked]:translate-x-3',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
)

export type SwitchProps = SwitchPrimitive.Root.Props
  & VariantProps<typeof switchTrackVariants>

export function Switch({
  className,
  size = 'default',
  ...props
}: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={mergeClassName(
        [
          'group/switch inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full select-none',
          'pointer-coarse:min-h-11 pointer-coarse:min-w-11',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
          'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
          'dark:focus-visible:outline-gray-400',
        ].join(' '),
        className,
      )}
      {...props}
    >
      <span
        data-slot="switch-track"
        className={switchTrackVariants({ size })}
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className={switchThumbVariants({ size })}
        />
      </span>
    </SwitchPrimitive.Root>
  )
}
