import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible'
import { cn } from '../lib/cn'

function mergeClassName<State>(
  base: string,
  className: string | ((state: State) => string | undefined) | undefined,
): string | ((state: State) => string) {
  if (typeof className === 'function') {
    return (state: State) => cn(base, className(state))
  }
  return cn(base, className)
}

export type CollapsibleProps = CollapsiblePrimitive.Root.Props

export function Collapsible({ className, ...props }: CollapsibleProps) {
  return (
    <CollapsiblePrimitive.Root
      data-slot="collapsible"
      className={mergeClassName('min-w-0', className)}
      {...props}
    />
  )
}

export type CollapsibleTriggerProps = CollapsiblePrimitive.Trigger.Props

export function CollapsibleTrigger({
  className,
  ...props
}: CollapsibleTriggerProps) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="collapsible-trigger"
      className={mergeClassName(
        [
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500',
          'disabled:pointer-events-none disabled:opacity-50',
          'dark:focus-visible:outline-gray-400',
        ].join(' '),
        className,
      )}
      {...props}
    />
  )
}

export type CollapsiblePanelProps = CollapsiblePrimitive.Panel.Props

/**
 * Intentionally ships with zero CSS height/transform/opacity transitions so Web's
 * GPU WAAPI disclosure slides (`sidebarDisclosureSlide.ts`) and mobile menu FLIP
 * animations can attach directly via `ref` without CSS transition interference.
 */
export function CollapsiblePanel({
  className,
  ...props
}: CollapsiblePanelProps) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-panel"
      className={mergeClassName('min-w-0', className)}
      {...props}
    />
  )
}

export const CollapsibleContent = CollapsiblePanel
