export const ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT = 'home:archived-show-request'
export const ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT = 'home:archived-collapse-request'
export const ARCHIVED_CHARACTERS_COLLAPSED_EVENT = 'home:archived-collapsed'
export const ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT = 'home:archived-state-change'

export const CHARACTER_PANEL_SELECTOR = '[data-commission-view-panel="character"]'
export const ARCHIVED_CONTAINER_SELECTOR = '[data-archived-sections-container="true"]'

export type ArchivedCharactersVisibility = 'visible' | 'hidden'

export interface ArchivedCharactersState {
  visibility: ArchivedCharactersVisibility
}

function resolveDocument(doc?: Document) {
  return doc ?? (typeof document !== 'undefined'
    ? document
    : null)
}

export function isArchivedCharactersVisible(doc?: Document) {
  const panel = resolveDocument(doc)?.querySelector<HTMLElement>(CHARACTER_PANEL_SELECTOR)
  return panel?.dataset.archivedVisibility === 'visible'
}

export function requestArchivedCharactersVisibility(win: Window, visibility: ArchivedCharactersVisibility) {
  win.dispatchEvent(
    new Event(
      visibility === 'visible'
        ? ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT
        : ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT,
    ),
  )
}
