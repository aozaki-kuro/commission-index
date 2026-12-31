import type { HomeSearchControls } from '@features/home/i18n/homeSearchControls'
import type { SuggestionViewModel } from '@features/home/search/commissionSearchModel'
import type { SuggestionTokenOperator } from '@lib/search/index'
import type {
  CompositionEvent,
  FormEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  RefObject,
} from 'react'
import { resolveOperatorBadge } from '@features/home/search/searchQueryHelpers'

export interface SearchIndexCountItem {
  name: string
  count: number
}

export interface SearchCharacterIndexItem {
  id: number
  sectionId: string
  name: string
  nameJa: string | null
  nameZhTw: string | null
  count: number
}

export interface ResolvedSearchCharacterItem {
  key: string
  name: string
  lang?: 'en'
  count: number
}

export interface SearchSyntaxExample {
  query: string
  desc: string
}

export interface SearchSpotlightDialogView {
  shouldShowSuggestions: boolean
  suggestionViewModels: SuggestionViewModel[]
  suggestionIsExclusion: boolean
  suggestionOperator: SuggestionTokenOperator
  shouldShowHiddenArchivedNotice: boolean
  hiddenArchivedNoticeMessage: string
  showEmptyHint: boolean
  hasIndexError: boolean
  hasFuseError: boolean
  canRetryFuse: boolean
  hasInputText: boolean
  hasQuery: boolean
  matchedCount: number | undefined
  activePositiveTerms: Set<string>
}

export interface SearchSpotlightDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>
  inputRef: RefObject<HTMLInputElement | null>
  dialogHeading: string
  closeLabel: string
  clearLabel: string
  artistsLabel: string
  tagsLabel: string
  charactersLabel: string
  syntaxTitle: string
  syntaxExamples: readonly SearchSyntaxExample[]
  revealArchivedLabel: string
  controls: HomeSearchControls
  inputText: string
  liveMatchHint: string
  highlightedSuggestionIndex: number
  panelView: SearchSpotlightDialogView
  isListHydrationFailed: boolean
  artistItems: readonly SearchIndexCountItem[]
  tagItems: readonly SearchIndexCountItem[]
  characterItems: readonly ResolvedSearchCharacterItem[]
  onRequestClose: () => void
  onFormSubmit: (event: FormEvent<HTMLFormElement>) => void
  onInputChange: (nextValue: string) => void
  onPrepareSearchInteraction: () => void
  onCompositionStart: (event: CompositionEvent<HTMLInputElement>) => void
  onCompositionEnd: (event: CompositionEvent<HTMLInputElement>) => void
  onInputKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void
  onClearInPanel: () => void
  onPickSuggestion: (term: string) => void
  onPickBrowseTerm: (event: ReactMouseEvent<HTMLButtonElement>, term: string) => void
  onPickExample: (query: string) => void
  onRevealArchived: () => void
  onRetryListHydration: () => void
  onRetrySearchIndex: () => void
  onRetryFuseHydration: () => void
}

const COUNT_SPAN_STYLE = {
  fontFamily: 'var(--font-sans)',
  fontSize: 'var(--text-sm)',
  color: 'var(--mist)',
} as const

const ERROR_ROW_STYLE = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '0.75rem',
  fontSize: 'var(--text-sm)',
  color: 'var(--mist)',
  paddingBottom: '0.5rem',
  borderBottom: '1px solid var(--rule)',
} as const

const ACTION_LINK_STYLE = {
  color: 'var(--water)',
  flexShrink: 0,
} as const

const DISCLOSURE_SUMMARY_STYLE = {
  cursor: 'pointer',
  listStyle: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.45rem',
} as const

const DIALOG_CLOSED_BY_ATTR = { closedby: 'any' } as Record<string, string>

export function SearchSpotlightDialog({
  dialogRef,
  inputRef,
  dialogHeading,
  closeLabel,
  clearLabel,
  artistsLabel,
  tagsLabel,
  charactersLabel,
  syntaxTitle,
  syntaxExamples,
  revealArchivedLabel,
  controls,
  inputText,
  liveMatchHint,
  highlightedSuggestionIndex,
  panelView,
  isListHydrationFailed,
  artistItems,
  tagItems,
  characterItems,
  onRequestClose,
  onFormSubmit,
  onInputChange,
  onPrepareSearchInteraction,
  onCompositionStart,
  onCompositionEnd,
  onInputKeyDown,
  onClearInPanel,
  onPickSuggestion,
  onPickBrowseTerm,
  onPickExample,
  onRevealArchived,
  onRetryListHydration,
  onRetrySearchIndex,
  onRetryFuseHydration,
}: SearchSpotlightDialogProps) {
  const visibleSuggestions = panelView.shouldShowSuggestions
    ? panelView.suggestionViewModels.slice(0, 12)
    : []
  const hasVisibleSuggestions = visibleSuggestions.length > 0
  const activeSuggestionId = hasVisibleSuggestions
    && highlightedSuggestionIndex >= 0
    && highlightedSuggestionIndex < visibleSuggestions.length
    ? `search-suggestion-opt-${highlightedSuggestionIndex}`
    : undefined
  const operatorBadge = resolveOperatorBadge(
    panelView.suggestionIsExclusion,
    panelView.suggestionOperator,
  )

  return (
    <dialog
      ref={dialogRef}
      className="paper-dialog"
      id="find-dialog"
      aria-labelledby="find-title"
      tabIndex={-1}
      {...DIALOG_CLOSED_BY_ATTR}
    >
      <div className="paper-dialog-inner">
        <div className="paper-dialog-top">
          <h2 id="find-title">{dialogHeading}</h2>
          <button
            type="button"
            className="bare-trigger"
            id="close-find-btn"
            onClick={onRequestClose}
          >
            {closeLabel}
          </button>
        </div>

        <search>
          <form
            id="find-form"
            className="find-input-row"
            onSubmit={onFormSubmit}
          >
            <label htmlFor="commission-search-input" className="sr-only">
              {controls.searchCommissions}
            </label>
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              className="underline-input"
              id="commission-search-input"
              placeholder={controls.searchInputPlaceholder}
              autoComplete="off"
              aria-label={controls.searchCommissions}
              aria-expanded={hasVisibleSuggestions}
              aria-controls="search-suggestion-list"
              aria-autocomplete="list"
              aria-activedescendant={activeSuggestionId}
              value={inputText}
              onChange={event => onInputChange(event.target.value)}
              onPointerDown={onPrepareSearchInteraction}
              onFocus={onPrepareSearchInteraction}
              onCompositionStart={onCompositionStart}
              onCompositionEnd={onCompositionEnd}
              onKeyDown={onInputKeyDown}
            />
            <button
              type="button"
              className="search-clear-btn"
              id="search-clear-btn"
              hidden={!panelView.hasInputText}
              onClick={onClearInPanel}
            >
              {clearLabel}
            </button>
            <span
              className="live-match-hint num"
              id="live-match-hint"
              aria-live="polite"
            >
              {liveMatchHint}
            </span>
          </form>
        </search>

        {isListHydrationFailed && (
          <div data-search-list-hydration-error="true" role="status" style={ERROR_ROW_STYLE}>
            <span>{controls.listHydrationFailed}</span>
            <button
              type="button"
              data-search-list-hydration-retry="true"
              style={ACTION_LINK_STYLE}
              onClick={onRetryListHydration}
            >
              {controls.retrySearchIndex}
            </button>
          </div>
        )}

        {panelView.hasIndexError && (
          <div data-search-index-error="true" role="status" style={ERROR_ROW_STYLE}>
            <span>{controls.searchIndexLoadFailed}</span>
            <button
              type="button"
              data-search-index-retry="true"
              style={ACTION_LINK_STYLE}
              onClick={onRetrySearchIndex}
            >
              {controls.retrySearchIndex}
            </button>
          </div>
        )}

        {!panelView.hasIndexError && panelView.hasFuseError && panelView.canRetryFuse && (
          <div data-search-fuse-error="true" role="status" style={ERROR_ROW_STYLE}>
            <span>{controls.fuseSearchDegraded}</span>
            <button
              type="button"
              data-search-fuse-retry="true"
              style={ACTION_LINK_STYLE}
              onClick={onRetryFuseHydration}
            >
              {controls.retrySearchIndex}
            </button>
          </div>
        )}

        {panelView.shouldShowHiddenArchivedNotice && (
          <div data-search-hidden-archived="true" role="status" style={ERROR_ROW_STYLE}>
            <span>{panelView.hiddenArchivedNoticeMessage}</span>
            <button
              type="button"
              data-search-reveal-archived="true"
              style={ACTION_LINK_STYLE}
              onClick={onRevealArchived}
            >
              {revealArchivedLabel}
            </button>
          </div>
        )}

        {hasVisibleSuggestions && (
          <ul
            id="search-suggestion-list"
            role="listbox"
            aria-label={controls.searchCommissions}
            className="paper-flow paper-suggestion-list"
          >
            {visibleSuggestions.map((vm, index) => {
              const isHighlighted = index === highlightedSuggestionIndex
              return (
                <li
                  key={vm.term}
                  id={`search-suggestion-opt-${index}`}
                  role="option"
                  aria-selected={isHighlighted}
                >
                  <button
                    type="button"
                    className="paper-word"
                    tabIndex={-1}
                    data-q={vm.term}
                    data-suggestion-term={vm.term}
                    data-highlighted={isHighlighted
                      ? 'true'
                      : undefined}
                    onClick={() => onPickSuggestion(vm.term)}
                  >
                    {operatorBadge && (
                      <span className="paper-op-badge">{operatorBadge}</span>
                    )}
                    <span lang={vm.lang}>{vm.term}</span>
                    {vm.relatedTerms.length > 0 && (
                      <span style={COUNT_SPAN_STYLE}>
                        (
                        {vm.relatedTerms.join(' / ')}
                        )
                      </span>
                    )}
                    <span className="num" style={COUNT_SPAN_STYLE}>
                      {vm.matchCountLabel}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {panelView.showEmptyHint && (
          <p id="search-panel-empty-hint" className="paper-group-title">
            {controls.emptySearch}
          </p>
        )}

        {artistItems.length > 0 && (
          <div>
            <p className="paper-group-title">{artistsLabel}</p>
            <div className="paper-flow" id="s-artists">
              {artistItems.map((item) => {
                const isActive = panelView.activePositiveTerms.has(item.name.trim().toLowerCase())
                return (
                  <button
                    key={item.name}
                    type="button"
                    className="paper-word"
                    data-q={item.name}
                    data-browse-term={item.name}
                    data-browse-active={isActive
                      ? 'true'
                      : undefined}
                    aria-pressed={isActive}
                    onClick={event => onPickBrowseTerm(event, item.name)}
                  >
                    <span>{item.name}</span>
                    {item.count > 0 && (
                      <span className="num" style={COUNT_SPAN_STYLE}>
                        {item.count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {tagItems.length > 0 && (
          <div>
            <p className="paper-group-title">{tagsLabel}</p>
            <div className="paper-flow" id="s-tags">
              {tagItems.map((item) => {
                const isActive = panelView.activePositiveTerms.has(item.name.trim().toLowerCase())
                return (
                  <button
                    key={item.name}
                    type="button"
                    className="paper-word"
                    data-q={item.name}
                    data-browse-term={item.name}
                    data-browse-active={isActive
                      ? 'true'
                      : undefined}
                    aria-pressed={isActive}
                    onClick={event => onPickBrowseTerm(event, item.name)}
                  >
                    <span>{item.name}</span>
                    {item.count > 0 && (
                      <span className="num" style={COUNT_SPAN_STYLE}>
                        {item.count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {characterItems.length > 0 && (
          <details className="paper-chars-details" id="s-chars-details">
            <summary className="paper-group-title paper-chars-summary" style={DISCLOSURE_SUMMARY_STYLE}>
              <span>{charactersLabel}</span>
              <span className="num" style={COUNT_SPAN_STYLE}>{characterItems.length}</span>
              <span className="disclosure-cue" aria-hidden="true" />
            </summary>
            <div className="paper-flow" id="s-chars" style={{ marginTop: '0.5rem' }}>
              {characterItems.map((item) => {
                const isActive = panelView.activePositiveTerms.has(item.name.trim().toLowerCase())
                return (
                  <button
                    key={item.key}
                    type="button"
                    className="paper-word"
                    data-q={item.name}
                    data-browse-term={item.name}
                    data-browse-active={isActive
                      ? 'true'
                      : undefined}
                    aria-pressed={isActive}
                    onClick={event => onPickBrowseTerm(event, item.name)}
                  >
                    <span lang={item.lang}>{item.name}</span>
                    {item.count > 0 && (
                      <span className="num" style={COUNT_SPAN_STYLE}>
                        {item.count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </details>
        )}

        {syntaxExamples.length > 0 && (
          <details className="paper-syntax-details">
            <summary className="paper-group-title paper-syntax-summary" style={DISCLOSURE_SUMMARY_STYLE}>
              <span>{syntaxTitle}</span>
              <span className="disclosure-cue" aria-hidden="true" />
            </summary>
            <div className="paper-flow" id="s-syntax" style={{ marginTop: '0.5rem' }}>
              {syntaxExamples.map(ex => (
                <button
                  key={ex.query}
                  type="button"
                  className="paper-word"
                  data-q={ex.query}
                  onClick={() => onPickExample(ex.query)}
                >
                  <span>{ex.query}</span>
                  <span style={COUNT_SPAN_STYLE}>{ex.desc}</span>
                </button>
              ))}
            </div>
          </details>
        )}
      </div>
    </dialog>
  )
}
