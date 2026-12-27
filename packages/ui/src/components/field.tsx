import { Field as FieldPrimitive } from '@base-ui/react/field'
import { createContext, use } from 'react'
import { cn, mergeClassName } from '../lib/cn'

const InsideFieldContext = createContext(false)

const labelBaseClass
  = 'block text-caption font-medium text-gray-700 select-none group-data-[disabled]/field:opacity-50 dark:text-gray-300'
const descriptionBaseClass = 'text-xs/4 text-gray-500 dark:text-gray-400'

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
