import type { VariantProps } from 'class-variance-authority'
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { cva } from 'class-variance-authority'
import { cn } from '../lib/cn'

export const badgeVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-[background-color,border-color,color]',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-3',
  ],
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-950',
        secondary:
          'border-transparent bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200',
        outline:
          'border-gray-300/80 bg-transparent text-gray-600 dark:border-gray-700 dark:text-gray-300',
        chip:
          'border-gray-300/75 bg-white/75 text-caption font-normal text-gray-600 hover:border-gray-400 hover:bg-gray-50 hover:text-gray-900 dark:border-white/12 dark:bg-white/2 dark:text-gray-300 dark:hover:border-gray-500 dark:hover:bg-white/6 dark:hover:text-gray-100',
        destructive:
          'border-transparent bg-red-500/12 text-red-700 dark:bg-red-500/18 dark:text-red-300',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

export type BadgeProps = useRender.ComponentProps<'span'> & VariantProps<typeof badgeVariants>

export function Badge({
  className,
  variant = 'default',
  render,
  ...props
}: BadgeProps) {
  return useRender({
    defaultTagName: 'span',
    render,
    props: mergeProps<'span'>(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props,
    ),
    state: {
      slot: 'badge',
      variant,
    },
  })
}
