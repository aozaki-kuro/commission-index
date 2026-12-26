import type { ComponentProps } from 'react'
import { IconLoader2 } from '@tabler/icons-react'
import { cn } from '../lib/cn'

export function Spinner({ className, ...props }: ComponentProps<typeof IconLoader2>) {
  return (
    <IconLoader2
      data-slot="spinner"
      stroke={1.8}
      aria-hidden="true"
      className={cn('size-4 shrink-0 motion-safe:animate-spin text-current', className)}
      {...props}
    />
  )
}
