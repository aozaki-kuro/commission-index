import { Separator as SeparatorPrimitive } from '@base-ui/react/separator'
import { cn, mergeClassName } from '../lib/cn'

export function Separator({
  className,
  orientation = 'horizontal',
  ...props
}: SeparatorPrimitive.Props) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      orientation={orientation}
      className={mergeClassName(
        cn(
          'shrink-0 bg-gray-200 dark:bg-gray-800',
          orientation === 'horizontal'
            ? 'h-px w-full'
            : 'h-full w-px',
        ),
        className,
      )}
      {...props}
    />
  )
}
