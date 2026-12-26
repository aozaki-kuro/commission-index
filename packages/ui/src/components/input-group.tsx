import type { ComponentProps } from 'react'
import type { InputProps } from './input'
import type { TextareaProps } from './textarea'
import { cn } from '../lib/cn'
import { Input } from './input'
import { Textarea } from './textarea'

export function InputGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        'group/input-group relative flex w-full min-w-0 items-stretch rounded-lg border border-gray-300/90 bg-white transition-[border-color,background-color]',
        'has-[[data-slot=input-group-control]:focus-visible]:outline-2 has-[[data-slot=input-group-control]:focus-visible]:outline-offset-2 has-[[data-slot=input-group-control]:focus-visible]:outline-gray-500',
        'has-[[data-slot=input-group-control][aria-invalid=true]]:border-red-500',
        'dark:border-gray-700 dark:bg-gray-900/70 dark:has-[[data-slot=input-group-control]:focus-visible]:outline-gray-400 dark:has-[[data-slot=input-group-control][aria-invalid=true]]:border-red-400',
        className,
      )}
      {...props}
    />
  )
}

export function InputGroupInput({ className, ...props }: InputProps) {
  return (
    <Input
      data-slot="input-group-control"
      className={cn(
        'flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:outline-hidden dark:bg-transparent',
        className,
      )}
      {...props}
    />
  )
}

export function InputGroupTextarea({ className, ...props }: TextareaProps) {
  return (
    <Textarea
      data-slot="input-group-control"
      className={cn(
        'flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:outline-hidden dark:bg-transparent',
        className,
      )}
      {...props}
    />
  )
}

export function InputGroupAddon({
  align = 'inline-end',
  className,
  ...props
}: ComponentProps<'div'> & { align?: 'inline-start' | 'inline-end' }) {
  return (
    <div
      data-slot="input-group-addon"
      data-align={align}
      className={cn(
        'flex shrink-0 items-center text-gray-500 dark:text-gray-400',
        align === 'inline-start'
          ? 'pl-2.5'
          : 'pr-1',
        className,
      )}
      {...props}
    />
  )
}
