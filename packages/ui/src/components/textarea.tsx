import type { ComponentProps } from 'react'
import { cn } from '../lib/cn'
import { inputControlClassName } from './input'

export type TextareaProps = ComponentProps<'textarea'>

export function Textarea({ className, ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        inputControlClassName,
        'min-h-20 resize-y py-2 leading-relaxed',
        className,
      )}
      {...props}
    />
  )
}
