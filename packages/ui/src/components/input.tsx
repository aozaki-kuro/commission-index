import type { ComponentProps } from 'react'
import { Input as InputPrimitive } from '@base-ui/react/input'
import { cn } from '../lib/cn'

export const inputControlClassName = [
  'flex h-9 w-full min-w-0 rounded-lg border border-gray-300/90 bg-white px-3 py-1.5 text-base text-gray-900 transition-[border-color,background-color,box-shadow]',
  'placeholder:text-gray-500 sm:text-sm pointer-coarse:min-h-11',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
  'aria-invalid:border-red-500 data-[invalid]:border-red-500',
  'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
  'dark:border-gray-700 dark:bg-gray-900/70 dark:text-gray-100 dark:placeholder:text-gray-400 dark:focus-visible:outline-gray-400 dark:aria-invalid:border-red-400 dark:data-[invalid]:border-red-400',
].join(' ')

export type InputProps = InputPrimitive.Props & ComponentProps<'input'>

export function Input({ className, type = 'text', ...props }: InputProps) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(inputControlClassName, className)}
      {...props}
    />
  )
}
