import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cva } from 'class-variance-authority'
import { cn } from '../lib/cn'

export const alertVariants = cva(
  'relative flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-caption/5',
  {
    variants: {
      variant: {
        default:
          'border-gray-200 bg-gray-50/90 text-gray-800 dark:border-gray-800 dark:bg-white/5 dark:text-gray-200',
        warning:
          'border-amber-300/80 bg-amber-50/90 text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/35 dark:text-amber-200',
        destructive:
          'border-red-300/80 bg-red-50/90 text-red-900 dark:border-red-500/30 dark:bg-red-950/35 dark:text-red-200',
        success:
          'border-emerald-300/80 bg-emerald-50/90 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/35 dark:text-emerald-200',
        glass:
          'menu-glass',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

export type AlertProps = ComponentProps<'div'> & VariantProps<typeof alertVariants>

export function Alert({ className, variant = 'default', ...props }: AlertProps) {
  return (
    <div
      role="alert"
      data-slot="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}

export function AlertTitle({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-title"
      className={cn('font-semibold tracking-tight', className)}
      {...props}
    />
  )
}

export function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-description"
      className={cn('text-caption/5 opacity-90', className)}
      {...props}
    />
  )
}
