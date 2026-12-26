import type { ComponentProps } from 'react'
import { Field as FieldPrimitive } from '@base-ui/react/field'
import { Fieldset as FieldsetPrimitive } from '@base-ui/react/fieldset'
import { cn } from '../lib/cn'

export function FieldGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-group"
      className={cn('flex min-w-0 flex-col gap-5', className)}
      {...props}
    />
  )
}

export function Field({ className, ...props }: FieldPrimitive.Root.Props) {
  return (
    <FieldPrimitive.Root
      data-slot="field"
      className={cn('group/field flex min-w-0 flex-col gap-1.5', className)}
      {...props}
    />
  )
}

export function FieldLabel({ className, ...props }: ComponentProps<'label'>) {
  return (
    <label
      data-slot="field-label"
      className={cn(
        'block text-caption font-medium text-gray-700 select-none group-data-[disabled]/field:opacity-50 dark:text-gray-300',
        className,
      )}
      {...props}
    />
  )
}

export function FieldDescription({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p
      data-slot="field-description"
      className={cn('text-xs/4 text-gray-500 dark:text-gray-400', className)}
      {...props}
    />
  )
}

export function FieldError({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p
      data-slot="field-error"
      role="alert"
      className={cn('text-xs/4 font-medium text-red-600 dark:text-red-400', className)}
      {...props}
    />
  )
}

export function FieldSet({ className, ...props }: FieldsetPrimitive.Root.Props) {
  return (
    <FieldsetPrimitive.Root
      data-slot="field-set"
      className={cn('flex min-w-0 flex-col gap-3', className)}
      {...props}
    />
  )
}

export function FieldLegend({ className, ...props }: FieldsetPrimitive.Legend.Props) {
  return (
    <FieldsetPrimitive.Legend
      data-slot="field-legend"
      className={cn('text-caption font-semibold text-gray-800 dark:text-gray-200', className)}
      {...props}
    />
  )
}
