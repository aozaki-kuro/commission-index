type UnpublishedInterestIconState = 'default' | 'recorded'

interface UnpublishedInterestIconMarkupOptions {
  state: UnpublishedInterestIconState
  hidden?: boolean
}

const ICON_PATHS_BY_STATE: Record<UnpublishedInterestIconState, string> = {
  default:
    '<path d="M0 0h24v24H0z" fill="none" stroke="none"/><path d="M12 20l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.96 6.053"/><path d="M16 19h6"/><path d="M19 16v6"/>',
  recorded:
    '<path d="M0 0h24v24H0z" fill="none" stroke="none"/><path d="M19.5 12.572l-3 2.928m-5.5 3.5a8916.99 8916.99 0 0 0 -6.5 -6.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572"/><path d="M15 19l2 2l4 -4"/>',
}

export function getUnpublishedInterestIconMarkup({
  hidden = false,
  state,
}: UnpublishedInterestIconMarkupOptions) {
  const className = hidden ? 'hidden size-4 shrink-0' : 'size-4 shrink-0'
  return `<svg data-commission-interest-icon="${state}" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="${className}">${ICON_PATHS_BY_STATE[state]}</svg>`
}
