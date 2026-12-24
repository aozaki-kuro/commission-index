import type { ArchivedCharactersVisibility } from '@features/home/commission/archivedCharactersState'
import { ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT } from '@features/home/commission/archivedCharactersState'

const HOME_NAV_TARGET_WAIT_TIMEOUT_MS = 10000

interface RevealArchivedHomeNavTargetOptions {
  onVisible: () => void
  requestArchivedVisibility: (win: Window, visibility: ArchivedCharactersVisibility) => void
  win: Window
  signal?: AbortSignal
}

export function revealArchivedHomeNavTarget({
  onVisible,
  requestArchivedVisibility,
  win,
  signal,
}: RevealArchivedHomeNavTargetOptions) {
  let timeoutHandle: number | null = null

  function cleanup() {
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, handleShown)
    signal?.removeEventListener('abort', cleanup)
    if (timeoutHandle !== null) {
      win.clearTimeout(timeoutHandle)
      timeoutHandle = null
    }
  }

  function handleShown(event: Event) {
    if (!(event instanceof CustomEvent) || event.detail?.visibility !== 'visible') {
      return
    }

    cleanup()
    onVisible()
  }

  if (signal?.aborted)
    return cleanup

  win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, handleShown)
  signal?.addEventListener('abort', cleanup, { once: true })
  // Leak guard: a show request that never answers must not leave the listener behind.
  timeoutHandle = win.setTimeout(cleanup, HOME_NAV_TARGET_WAIT_TIMEOUT_MS)

  try {
    requestArchivedVisibility(win, 'visible')
  }
  catch (error) {
    cleanup()
    throw error
  }

  return cleanup
}
