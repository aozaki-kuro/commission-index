import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { IconCheck, IconMinus } from '@tabler/icons-react'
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

export type CheckboxProps = CheckboxPrimitive.Root.Props

export function Checkbox({
  className,
  ...props
}: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={mergeClassName(
        [
          'group/checkbox inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] transition-colors select-none',
          'pointer-coarse:size-11 pointer-coarse:rounded-lg',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
          'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
          'dark:focus-visible:outline-gray-400',
        ].join(' '),
        className,
      )}
      {...props}
    >
      <span
        data-slot="checkbox-box"
        className={[
          'flex size-4 items-center justify-center rounded-[4px] border border-gray-400/90 bg-white text-white transition-[background-color,border-color,color]',
          'group-hover/checkbox:border-gray-500',
          'group-data-[checked]/checkbox:border-gray-900 group-data-[checked]/checkbox:bg-gray-900 group-data-[checked]/checkbox:text-white',
          'group-data-[indeterminate]/checkbox:border-gray-900 group-data-[indeterminate]/checkbox:bg-gray-900 group-data-[indeterminate]/checkbox:text-white',
          'group-aria-invalid/checkbox:border-red-500 group-data-[invalid]/checkbox:border-red-500',
          'dark:border-gray-600 dark:bg-gray-900/70 dark:group-hover/checkbox:border-gray-500',
          'dark:group-data-[checked]/checkbox:border-gray-100 dark:group-data-[checked]/checkbox:bg-gray-100 dark:group-data-[checked]/checkbox:text-gray-950',
          'dark:group-data-[indeterminate]/checkbox:border-gray-100 dark:group-data-[indeterminate]/checkbox:bg-gray-100 dark:group-data-[indeterminate]/checkbox:text-gray-950',
          'dark:group-aria-invalid/checkbox:border-red-400 dark:group-data-[invalid]/checkbox:border-red-400',
        ].join(' ')}
      >
        <CheckboxPrimitive.Indicator
          data-slot="checkbox-indicator"
          className="flex items-center justify-center text-current"
        >
          <IconCheck
            className="size-3 group-data-[indeterminate]/checkbox:hidden"
            stroke={1.8}
            aria-hidden="true"
          />
          <IconMinus
            className="hidden size-3 group-data-[indeterminate]/checkbox:block"
            stroke={1.8}
            aria-hidden="true"
          />
        </CheckboxPrimitive.Indicator>
      </span>
    </CheckboxPrimitive.Root>
  )
}
