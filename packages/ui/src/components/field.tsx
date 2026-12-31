import type { ComponentProps } from 'react'
import { Field as FieldPrimitive } from '@base-ui/react/field'
import { Fieldset as FieldsetPrimitive } from '@base-ui/react/fieldset'
import { createContext, use } from 'react'
import { cn, mergeClassName } from '../lib/cn'

const InsideFieldContext = createContext(false)

const labelBaseClass
  = 'block text-caption font-medium text-gray-700 select-none group-data-[disabled]/field:opacity-50 dark:text-gray-300'
const descriptionBaseClass = 'text-caption leading-5 text-gray-500 dark:text-gray-400'

export function FieldGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-group"
      className={cn('flex min-w-0 flex-col gap-4', className)}
      {...props}
    />
  )
}

export function FieldSet({
  className,
  render = <fieldset />,
  ...props
}: FieldsetPrimitive.Root.Props) {
  return (
    <FieldsetPrimitive.Root
      data-slot="fieldset"
      render={render}
      className={mergeClassName('flex min-w-0 flex-col gap-4 border-0 p-0', className)}
      {...props}
    />
  )
}

export function FieldLegend({ className, ...props }: FieldsetPrimitive.Legend.Props) {
  return (
    <FieldsetPrimitive.Legend
      data-slot="field-legend"
      className={mergeClassName(
        'text-sm font-semibold text-gray-900 dark:text-gray-100',
        className,
      )}
      {...props}
    />
  )
}

export function Field({ className, children, ...props }: FieldPrimitive.Root.Props) {
  return (
    <InsideFieldContext value={true}>
      <FieldPrimitive.Root
        data-slot="field"
        className={mergeClassName('group/field flex min-w-0 flex-col gap-1.5', className)}
        {...props}
      >
        {children}
      </FieldPrimitive.Root>
    </InsideFieldContext>
  )
}

export function FieldLabel({ className, ...props }: FieldPrimitive.Label.Props) {
  const insideField = use(InsideFieldContext)
  if (insideField) {
    return (
      <FieldPrimitive.Label
        data-slot="field-label"
        className={mergeClassName(labelBaseClass, className)}
        {...props}
      />
    )
  }

  const { nativeLabel: _nativeLabel, render: _render, style, ...labelProps } = props
  return (
    <label
      data-slot="field-label"
      className={cn(labelBaseClass, typeof className === 'string'
        ? className
        : undefined)}
      style={typeof style === 'function'
        ? undefined
        : style}
      {...labelProps}
    />
  )
}

export function FieldDescription({ className, ...props }: FieldPrimitive.Description.Props) {
  const insideField = use(InsideFieldContext)
  if (insideField) {
    return (
      <FieldPrimitive.Description
        data-slot="field-description"
        className={mergeClassName(descriptionBaseClass, className)}
        {...props}
      />
    )
  }

  const { render: _render, style, ...descriptionProps } = props
  return (
    <p
      data-slot="field-description"
      className={cn(descriptionBaseClass, typeof className === 'string'
        ? className
        : undefined)}
      style={typeof style === 'function'
        ? undefined
        : style}
      {...descriptionProps}
    />
  )
}

export function FieldError({ className, ...props }: FieldPrimitive.Error.Props) {
  return (
    <FieldPrimitive.Error
      data-slot="field-error"
      className={mergeClassName('text-caption leading-5 text-red-600 dark:text-red-400', className)}
      {...props}
    />
  )
}
