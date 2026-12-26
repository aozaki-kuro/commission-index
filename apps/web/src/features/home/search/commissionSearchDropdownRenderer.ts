import type { SuggestionTokenOperator } from '@lib/search/index'

import { LOAD_ARCHIVED_COMMAND_VALUE } from './commissionSearchConstants'

export interface SuggestionViewModel {
  term: string
  matchCountLabel: string
  sourcesLabel: string
  relatedTerms: string[]
}

interface RenderDropdownOptions {
  container: HTMLElement
  suggestionViewModels: SuggestionViewModel[]
  suggestionIsExclusion: boolean
  suggestionOperator: SuggestionTokenOperator
  sourcePrefix: string
  shouldShowHiddenArchivedNotice: boolean
  hiddenArchivedNoticeMessage: string
  visibleStatusMessage: string
  loadArchivedCharactersLabel: string
  onSelectSuggestion: (term: string) => void
  onLoadArchivedCharacters: () => void
}

function resolveOperatorBadge(
  isExclusion: boolean,
  operator: SuggestionTokenOperator,
): string | null {
  if (isExclusion)
    return 'NOT'
  if (operator === 'or')
    return 'OR'
  if (operator === 'and')
    return 'AND'
  return null
}

const BADGE_CLASS = [
  'shrink-0 rounded-sm border border-gray-300/90',
  'bg-gray-100/85 px-1 py-0.5 text-[10px] leading-none',
  'tracking-[0.06em] text-gray-600',
  'dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300',
].join(' ')

const DROPDOWN_ITEM_BASE_CLASS = [
  'relative flex cursor-pointer rounded-lg',
  'text-sm select-none',
  'focus-visible:outline-2 focus-visible:outline-offset-2',
  'focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400',
  'data-[disabled=true]:pointer-events-none',
  'data-[disabled=true]:opacity-50',
  'px-3 py-2 text-gray-700',
  'hover:bg-gray-900/6',
  'data-[selected=true]:bg-gray-900/6',
  'data-[selected=true]:text-gray-900',
  'dark:text-gray-300',
  'dark:hover:bg-white/10',
  'dark:data-[selected=true]:bg-white/10',
  'dark:data-[selected=true]:text-white',
].join(' ')

const SUGGESTION_ITEM_CLASS = `${DROPDOWN_ITEM_BASE_CLASS} items-center gap-2.5`
const ARCHIVED_ITEM_CLASS = `${DROPDOWN_ITEM_BASE_CLASS} items-start gap-3`

function createSuggestionItem(
  vm: SuggestionViewModel,
  index: number,
  badgeText: string | null,
  sourcePrefix: string,
  onSelect: (term: string) => void,
): HTMLLIElement {
  // An li straight under the listbox: ARIA 1.2 wants options owned directly by it.
  const item = document.createElement('li')
  item.role = 'option'
  item.id = `search-suggestion-${index}`
  item.dataset.value = vm.term
  item.dataset.selected = 'false'
  item.setAttribute('aria-selected', 'false')
  item.className = SUGGESTION_ITEM_CLASS
  item.addEventListener('click', () => onSelect(vm.term))

  const arrow = document.createElement('span')
  arrow.setAttribute('aria-hidden', 'true')
  arrow.className = 'w-3.5 shrink-0 text-center text-xs text-gray-400 dark:text-gray-500'
  arrow.textContent = '→'
  item.appendChild(arrow)

  const row = document.createElement('div')
  row.className = 'flex min-w-0 flex-1 items-baseline justify-between gap-3'

  const left = document.createElement('span')
  left.className = 'flex min-w-0 items-baseline gap-1.5 truncate'

  if (badgeText) {
    const badge = document.createElement('span')
    badge.className = BADGE_CLASS
    badge.textContent = badgeText
    left.appendChild(badge)
  }

  const termSpan = document.createElement('span')
  termSpan.className = 'truncate font-medium'
  termSpan.textContent = vm.term
  left.appendChild(termSpan)

  if (vm.relatedTerms.length > 0) {
    const related = document.createElement('span')
    related.className = 'truncate text-xs text-gray-500 dark:text-gray-400'
    related.textContent = `(${vm.relatedTerms.join(' / ')})`
    left.appendChild(related)
  }

  row.appendChild(left)

  const right = document.createElement('span')
  right.className = 'flex shrink-0 items-baseline gap-2 font-mono text-2xs/4 text-gray-500 tabular-nums dark:text-gray-400'

  const sourceSpan = document.createElement('span')
  sourceSpan.className = 'hidden sm:inline'
  sourceSpan.textContent = `${sourcePrefix} ${vm.sourcesLabel}`
  right.appendChild(sourceSpan)

  const countSpan = document.createElement('span')
  countSpan.textContent = vm.matchCountLabel
  right.appendChild(countSpan)

  row.appendChild(right)
  item.appendChild(row)
  return item
}

function createArchivedNoticeItem(
  index: number,
  message: string,
  statusMessage: string,
  label: string,
  onLoad: () => void,
): HTMLLIElement {
  const wrapper = document.createElement('li')
  wrapper.role = 'presentation'
  wrapper.className = 'mt-1 border-t border-gray-200/80 pt-1 dark:border-gray-700/80'

  const item = document.createElement('div')
  item.role = 'option'
  item.id = `search-suggestion-${index}`
  item.dataset.value = LOAD_ARCHIVED_COMMAND_VALUE
  item.dataset.selected = 'false'
  item.setAttribute('aria-selected', 'false')
  item.className = ARCHIVED_ITEM_CLASS
  item.addEventListener('click', () => onLoad())

  const content = document.createElement('div')
  content.className = 'min-w-0 flex-1'

  const msgP = document.createElement('p')
  msgP.className = 'text-xs/4 wrap-break-word whitespace-normal'
  msgP.textContent = message

  const statusP = document.createElement('p')
  statusP.className = 'mt-0.5 text-2xs/4 text-gray-500 dark:text-gray-400'
  statusP.textContent = statusMessage

  content.appendChild(msgP)
  content.appendChild(statusP)
  item.appendChild(content)

  const labelSpan = document.createElement('span')
  labelSpan.className = 'shrink-0 text-2xs/4 text-gray-500 dark:text-gray-400'
  labelSpan.textContent = label
  item.appendChild(labelSpan)

  wrapper.appendChild(item)
  return wrapper
}

export function renderDropdown(options: RenderDropdownOptions): void {
  const { container } = options
  container.textContent = ''

  const badgeText = resolveOperatorBadge(
    options.suggestionIsExclusion,
    options.suggestionOperator,
  )

  const fragment = document.createDocumentFragment()
  options.suggestionViewModels.forEach((vm, i) => {
    fragment.appendChild(
      createSuggestionItem(vm, i, badgeText, options.sourcePrefix, options.onSelectSuggestion),
    )
  })

  if (options.shouldShowHiddenArchivedNotice) {
    fragment.appendChild(
      createArchivedNoticeItem(
        options.suggestionViewModels.length,
        options.hiddenArchivedNoticeMessage,
        options.visibleStatusMessage,
        options.loadArchivedCharactersLabel,
        options.onLoadArchivedCharacters,
      ),
    )
  }

  container.appendChild(fragment)
}

export function getDropdownItemCount(container: HTMLElement): number {
  return container.querySelectorAll('[role="option"]').length
}
