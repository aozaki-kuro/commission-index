import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { IconDots } from '@tabler/icons-react'
import { useRef, useState } from 'react'
import { buttonStyles } from '../../app/ui'
import { cn } from '../../lib/cn'

interface ActionMenuItem {
  disabled?: boolean
  icon: ReactNode
  label: string
  onSelect: (trigger: HTMLButtonElement | null) => void
  /** Suppresses Radix's focus restoration to the trigger when the action focuses an input or dialog. */
  transfersFocus?: boolean
  tone?: 'danger' | 'default'
}

interface ActionMenuPopoverProps {
  items: ActionMenuItem[]
  menuLabel: string
  menuMinWidthClass?: string
  menuZIndexClass?: string
  stopTriggerPropagation?: boolean
  triggerAriaLabel: string
  triggerClassName?: string
  triggerDisabled?: boolean
  triggerRef?: RefObject<HTMLButtonElement | null>
}

export function ActionMenuPopover({
  items,
  menuLabel,
  menuMinWidthClass = 'min-w-44',
  menuZIndexClass = 'z-50',
  stopTriggerPropagation = false,
  triggerAriaLabel,
  triggerClassName,
  triggerDisabled = false,
  triggerRef: externalTriggerRef,
}: ActionMenuPopoverProps) {
  const [open, setOpen] = useState(false)
  const internalTriggerRef = useRef<HTMLButtonElement | null>(null)
  const skipCloseFocusRef = useRef(false)

  const setTriggerNode = (node: HTMLButtonElement | null) => {
    internalTriggerRef.current = node
    if (externalTriggerRef) {
      externalTriggerRef.current = node
    }
  }

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const menuItems = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    ]
    if (menuItems.length === 0) {
      return
    }
    const activeIndex = menuItems.findIndex(item => item === document.activeElement)
    let nextIndex: number | null = null
    if (event.key === 'ArrowDown') {
      nextIndex = activeIndex === -1
        ? 0
        : (activeIndex + 1) % menuItems.length
    }
    else if (event.key === 'ArrowUp') {
      nextIndex = activeIndex <= 0
        ? menuItems.length - 1
        : activeIndex - 1
    }
    else if (event.key === 'Home') {
      nextIndex = 0
    }
    else if (event.key === 'End') {
      nextIndex = menuItems.length - 1
    }

    if (nextIndex !== null) {
      event.preventDefault()
      menuItems[nextIndex]?.focus()
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          ref={setTriggerNode}
          type="button"
          onClick={stopTriggerPropagation
            ? event => event.stopPropagation()
            : undefined}
          disabled={triggerDisabled}
          aria-label={triggerAriaLabel}
          aria-haspopup="menu"
          className={cn(`${buttonStyles.icon} size-11`, triggerClassName)}
        >
          <IconDots className="size-4" stroke={1.8} aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          onClick={stopTriggerPropagation
            ? event => event.stopPropagation()
            : undefined}
          onCloseAutoFocus={(event) => {
            if (skipCloseFocusRef.current) {
              event.preventDefault()
              skipCloseFocusRef.current = false
            }
          }}
          className={cn(
            'rounded-xl border border-gray-200 admin-surface p-1.5 shadow-xl ring-1 ring-black/5 dark:border-gray-800 dark:ring-white/10',
            menuZIndexClass,
            menuMinWidthClass,
          )}
        >
          <div
            role="menu"
            aria-label={menuLabel}
            onKeyDown={handleMenuKeyDown}
            className="flex flex-col gap-0.5"
          >
            {items.map(item => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  if (item.transfersFocus) {
                    skipCloseFocusRef.current = true
                  }
                  setOpen(false)
                  item.onSelect(internalTriggerRef.current)
                }}
                className={`${item.tone === 'danger'
                  ? buttonStyles.ghostDanger
                  : buttonStyles.ghost} w-full justify-start`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
