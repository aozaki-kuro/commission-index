import type { ComponentProps } from 'react'
import { cn } from '../lib/cn'

export function Skeleton({
  className,
  animated = false,
  ...props
}: ComponentProps<'div'> & { animated?: boolean }) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        'rounded-lg bg-gray-100 dark:bg-gray-800',
        animated && 'motion-safe:animate-pulse',
        className,
      )}
      {...props}
    />
  )
}
