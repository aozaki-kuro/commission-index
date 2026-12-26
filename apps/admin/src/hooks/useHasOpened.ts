import { useState } from 'react'

/** Latches true on first open so lazy-loaded Base UI dialogs stay mounted for exit animations. */
export function useHasOpened(isOpen: boolean) {
  const [hasOpened, setHasOpened] = useState(isOpen)
  if (isOpen && !hasOpened) {
    setHasOpened(true)
  }
  return hasOpened
}
