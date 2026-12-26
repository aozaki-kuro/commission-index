import type { ComponentProps } from 'react'
import type { InputProps } from './input'
import type { TextareaProps } from './textarea'
import { cn } from '../lib/cn'
import { Input } from './input'
import { Textarea } from './textarea'

export type InputGroupProps = ComponentProps<'div'>

export function InputGroup({ className, ...props }: InputGroupProps) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        'group/input-group relative flex h-9 w-full min-w-0 items-stretch rounded-lg border border-gray-300/90 bg-white transition-[border-color,background-color] has-[textarea]:h-auto pointer-coarse:h-auto pointer-coarse:min-h-11',
        'has-[[data-slot=input-group-control]:focus-visible]:outline-2 has-[[data-slot=input-group-control]:focus-visible]:outline-offset-2 has-[[data-slot=input-group-control]:focus-visible]:outline-gray-500',
        'has-[[data-slot=input-group-control][aria-invalid=true]]:border-red-500 has-[[data-slot=input-group-control][data-invalid]]:border-red-500 has-[[data-slot=input-group-control]:user-invalid]:border-red-500',
        'has-[[data-slot=input-group-control]:disabled]:cursor-not-allowed has-[[data-slot=input-group-control]:disabled]:opacity-50',
        'dark:border-gray-700 dark:bg-gray-900/70 dark:has-[[data-slot=input-group-control]:focus-visible]:outline-gray-400 dark:has-[[data-slot=input-group-control][aria-invalid=true]]:border-red-400 dark:has-[[data-slot=input-group-control][data-invalid]]:border-red-400 dark:has-[[data-slot=input-group-control]:user-invalid]:border-red-400',
        className,
      )}
      {...props}
    />
  )
}

export type InputGroupInputProps = InputProps

export function InputGroupInput({ className, ...props }: InputGroupInputProps) {
  return (
    <Input
      data-slot="input-group-control"
      className={cn(
        'h-auto min-h-0 flex-1 rounded-lg border-0 bg-transparent py-1 shadow-none pointer-coarse:min-h-0 focus-visible:outline-0 focus-visible:outline-hidden disabled:opacity-100 dark:bg-transparent',
        className,
      )}
      {...props}
    />
  )
}

export type InputGroupTextareaProps = TextareaProps

export function InputGroupTextarea({ className, ...props }: InputGroupTextareaProps) {
  return (
    <Textarea
      data-slot="input-group-control"
      className={cn(
        'h-auto flex-1 rounded-lg border-0 bg-transparent shadow-none pointer-coarse:min-h-20 focus-visible:outline-0 focus-visible:outline-hidden disabled:opacity-100 dark:bg-transparent',
        className,
      )}
      {...props}
    />
  )
}

export interface InputGroupAddonProps extends ComponentProps<'div'> {
  align?: 'inline-start' | 'inline-end'
}

export function InputGroupAddon({
  align = 'inline-end',
  className,
  ...props
}: InputGroupAddonProps) {
  return (
    <div
      data-slot="input-group-addon"
      data-align={align}
      className={cn(
        'flex shrink-0 items-center gap-1 text-gray-500 dark:text-gray-400',
        align === 'inline-start'
          ? 'pl-2.5'
          : 'pr-1 pointer-coarse:pr-0',
        className,
      )}
      {...props}
    />
  )
}
