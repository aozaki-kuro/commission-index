import type { VariantProps } from 'class-variance-authority'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva } from 'class-variance-authority'
import { focusOutlineClass, mergeClassName } from '../lib/cn'

const buttonBaseClass = [
  'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-transparent font-medium whitespace-nowrap select-none transition-[background-color,border-color,color,opacity,box-shadow]',
  focusOutlineClass,
  'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
  '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
].join(' ')

export const buttonVariants = cva(
  '',
  {
    variants: {
      variant: {
        'default':
          `${buttonBaseClass} bg-gray-900 text-white hover:bg-gray-800 dark:bg-gray-100 dark:text-gray-950 dark:hover:bg-gray-200`,
        'secondary':
          `${buttonBaseClass} border-gray-300/80 bg-gray-900/5 text-gray-800 hover:border-gray-400 hover:bg-gray-900/8 dark:border-gray-700 dark:bg-white/8 dark:text-gray-200 dark:hover:border-gray-500 dark:hover:bg-white/12`,
        'outline':
          `${buttonBaseClass} border-gray-300/90 bg-white text-gray-800 hover:bg-gray-100/80 hover:text-gray-950 dark:border-gray-700 dark:bg-gray-900/60 dark:text-gray-200 dark:hover:bg-white/10 dark:hover:text-white`,
        'ghost':
          `${buttonBaseClass} text-gray-700 hover:bg-gray-900/6 hover:text-gray-950 aria-pressed:bg-gray-200/80 aria-pressed:text-gray-950 data-[pressed]:bg-gray-200/80 data-[pressed]:text-gray-950 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white dark:aria-pressed:bg-white/16 dark:aria-pressed:text-white dark:data-[pressed]:bg-white/16 dark:data-[pressed]:text-white`,
        'destructive':
          `${buttonBaseClass} bg-red-600 font-semibold text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500`,
        'ghost-destructive':
          `${buttonBaseClass} text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-500/15 dark:hover:text-red-300`,
        'link':
          `${buttonBaseClass} h-auto min-h-0 rounded-sm p-0 text-gray-800 underline decoration-gray-400 decoration-1 underline-offset-2 hover:opacity-70 dark:text-gray-200 dark:decoration-gray-600`,
        'unstyled': '',
      },
      size: {
        'default': 'h-9 px-3.5 text-sm pointer-coarse:min-h-11',
        'sm': 'h-8 px-3 text-caption pointer-coarse:min-h-11',
        'xs': 'h-7 rounded-md px-2.5 text-caption pointer-coarse:min-h-11',
        'lg': 'h-10 px-4 text-sm pointer-coarse:min-h-11',
        'icon': 'size-9 pointer-coarse:size-11',
        'icon-sm': 'size-8 rounded-md pointer-coarse:size-11',
        'icon-xs': 'size-7 rounded-md pointer-coarse:size-11',
        'none': '',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export type ButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants>

export function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonProps) {
  if (variant === 'unstyled') {
    return (
      <ButtonPrimitive
        data-slot="button"
        className={className}
        {...props}
      />
    )
  }

  return (
    <ButtonPrimitive
      data-slot="button"
      className={mergeClassName(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}
