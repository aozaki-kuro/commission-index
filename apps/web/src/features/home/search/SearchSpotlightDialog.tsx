import type { DialogProps } from '@commission-index/ui/dialog'
import type { HomeSearchControls } from '@features/home/i18n/homeSearchControls'
import type { SuggestionViewModel } from '@features/home/search/commissionSearchModel'
import type { KeywordBrowseGroup } from '@lib/home/keywordBrowseGroups'
import type { CompositionEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, RefObject } from 'react'
import { Button } from '@commission-index/ui/button'
import { cn } from '@commission-index/ui/cn'
import {
  Combobox,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@commission-index/ui/combobox'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogPopup,
  DialogPortal,
  DialogViewport,
} from '@commission-index/ui/dialog'
import { Toggle } from '@commission-index/ui/toggle'
import { STYLES } from '@features/home/nav/hamburger/constants'
import { LOAD_ARCHIVED_COMMAND_VALUE } from '@features/home/search/commissionSearchModel'
import { IconSearch, IconX } from '@tabler/icons-react'

const FOCUS_OUTLINE_CLASS
  = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400'

const BADGE_CLASS = [
  'shrink-0 rounded-sm border border-gray-300/90',
  'bg-gray-100/85 px-1 py-0.5 text-[10px] leading-none',
  'tracking-[0.06em] text-gray-600',
  'dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300',
].join(' ')

const SUGGESTION_ITEM_CLASS = [
  'relative flex cursor-pointer items-center rounded-lg px-3 py-2 text-sm text-gray-700 select-none',
  'hover:bg-gray-900/6 data-[highlighted]:bg-gray-900/6 data-[highlighted]:text-gray-900',
  'dark:text-gray-300 dark:hover:bg-white/10 dark:data-[highlighted]:bg-white/10 dark:data-[highlighted]:text-white',
].join(' ')

export interface SpotlightKeywordBrowseSection {
  kind?: 'active' | 'archived'
  label: string
  groups: KeywordBrowseGroup[]
}

export interface SpotlightKeywordBrowseArtists {
  label: string
  creators: string[]
}

export type SpotlightSuggestionOption
  = | {
    kind: 'suggestion'
    id: string
    value: string
    vm: SuggestionViewModel
    badgeText: string | null
  }
  | {
    kind: 'load-archived'
    id: string
    value: typeof LOAD_ARCHIVED_COMMAND_VALUE
    message: string
    statusMessage: string
    label: string
  }

export interface SearchSpotlightDialogView {
  showTypingMode: boolean
  shouldShowSuggestions: boolean
  visibleStatusMessage: string
  showEmptyHint: boolean
  hasIndexError: boolean
  hasFuseError: boolean
  canRetryFuse: boolean
  hasInputText: boolean
  activePositiveTerms: Set<string>
}

export interface SearchSpotlightDialogProps {
  dialogOpen: boolean
  isClosing: boolean
  controls: HomeSearchControls
  backdropRef: RefObject<HTMLDivElement | null>
  popupRef: RefObject<HTMLDivElement | null>
  inputRef: RefObject<HTMLInputElement | null>
  comboboxItems: SpotlightSuggestionOption[]
  inputText: string
  panelView: SearchSpotlightDialogView
  showPanelCount: boolean
  panelCountLabel: string
  isListHydrationFailed: boolean
  hasBrowseSections: boolean
  activeBrowseSections: SpotlightKeywordBrowseSection[]
  activeBrowseCharactersLabel?: string
  activeBrowseArtists?: SpotlightKeywordBrowseArtists
  footerHintText: string
  resolveInitialFocus: () => HTMLInputElement | false | null
  resolveFinalFocus: () => HTMLElement | false | null
  onDialogOpenChange: NonNullable<DialogProps['onOpenChange']>
  onDialogOpenChangeComplete: NonNullable<DialogProps['onOpenChangeComplete']>
  onInputChange: (nextValue: string) => void
  onComboboxSelect: (option: SpotlightSuggestionOption, fromKeyboard: boolean) => void
  onHighlightOption: (option: SpotlightSuggestionOption | null) => void
  onPrepareSearchInteraction: () => void
  onCompositionStart: (event: CompositionEvent<HTMLInputElement>) => void
  onCompositionEnd: (event: CompositionEvent<HTMLInputElement>) => void
  onInputKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void
  onClearInPanel: () => void
  onRetryListHydration: () => void
  onRetrySearchIndex: () => void
  onRetryFuseHydration: () => void
  onBrowseChipClick: (event: ReactMouseEvent<HTMLButtonElement>, term: string, scope?: string) => void
}

export function SearchSpotlightDialog({
  dialogOpen,
  isClosing,
  controls,
  backdropRef,
  popupRef,
  inputRef,
  comboboxItems,
  inputText,
  panelView,
  showPanelCount,
  panelCountLabel,
  isListHydrationFailed,
  hasBrowseSections,
  activeBrowseSections,
  activeBrowseCharactersLabel,
  activeBrowseArtists,
  footerHintText,
  resolveInitialFocus,
  resolveFinalFocus,
  onDialogOpenChange,
  onDialogOpenChangeComplete,
  onInputChange,
  onComboboxSelect,
  onHighlightOption,
  onPrepareSearchInteraction,
  onCompositionStart,
  onCompositionEnd,
  onInputKeyDown,
  onClearInPanel,
  onRetryListHydration,
  onRetrySearchIndex,
  onRetryFuseHydration,
  onBrowseChipClick,
}: SearchSpotlightDialogProps) {
  return (
    <Dialog
      open={dialogOpen}
      modal={true}
      onOpenChange={onDialogOpenChange}
      onOpenChangeComplete={onDialogOpenChangeComplete}
    >
      <DialogPortal keepMounted>
        <DialogBackdrop
          ref={backdropRef}
          variant="spotlight"
          data-search-backdrop="true"
          data-closing={isClosing
            ? ''
            : undefined}
          className="z-85"
        />
        <DialogViewport
          variant="spotlight"
          className="pointer-events-none z-85"
        >
          <DialogPopup
            ref={popupRef}
            id="search-browse-popover"
            variant="spotlight"
            aria-label={controls.searchAndTagsLabel}
            data-closing={isClosing
              ? ''
              : undefined}
            initialFocus={resolveInitialFocus}
            finalFocus={resolveFinalFocus}
            className="pointer-events-auto m-auto w-(--search-browse-width) flex-col overflow-hidden p-0 [&:not([hidden])]:flex"
          >
            <Combobox<SpotlightSuggestionOption>
              id="search-suggestion"
              inline
              open={panelView.shouldShowSuggestions}
              items={comboboxItems}
              filter={null}
              autoHighlight
              highlightItemOnHover={false}
              inputValue={inputText}
              value={null as SpotlightSuggestionOption | null}
              itemToStringLabel={item => item?.value ?? ''}
              itemToStringValue={item => item?.value ?? ''}
              isItemEqualToValue={(a, b) => a?.value === b?.value}
              onInputValueChange={(nextValue, details) => {
                if (details.reason !== 'input-change')
                  return
                onInputChange(nextValue)
              }}
              onValueChange={(item, details) => {
                if (!item)
                  return
                const fromKeyboard = details.event instanceof KeyboardEvent
                onComboboxSelect(item, fromKeyboard)
              }}
              onItemHighlighted={(item) => {
                onHighlightOption(item ?? null)
              }}
            >
              {/* On mobile this surface owns the full-screen frosted backdrop and 220ms opacity fade so
                  [data-browse-close] stays opaque from frame 0 during its 6rem <-> 2.5rem capsule morph. */}
              <div data-browse-surface="true" className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {/* Borderless search header aligned to the 24px (px-6) chip wall & footer rail */}
                <div
                  data-search-panel-header="true"
                  className="flex shrink-0 items-center gap-2.5 border-b border-gray-200/75 px-6 max-md:gap-3 max-md:pt-14 max-md:pb-4 md:h-12 md:py-0 dark:border-gray-800/90"
                >
                  <IconSearch
                    aria-hidden="true"
                    stroke={1.8}
                    className="size-4 shrink-0 text-gray-400 max-md:size-5 dark:text-gray-500"
                  />
                  <label htmlFor="commission-search-input" className="sr-only">
                    {controls.searchCommissions}
                  </label>
                  <ComboboxInput
                    ref={inputRef}
                    id="commission-search-input"
                    variant="plain"
                    type="text"
                    placeholder={controls.searchInputPlaceholder}
                    autoComplete="off"
                    aria-label={controls.searchCommissions}
                    aria-controls="search-suggestion-list"
                    aria-expanded={panelView.shouldShowSuggestions}
                    aria-autocomplete="list"
                    className="h-auto min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent p-0 text-[0.9375rem]/[1.375rem] font-medium tracking-[-0.01em] text-gray-900 placeholder:font-normal placeholder:text-gray-500 focus-visible:outline-hidden max-md:text-base/6 sm:text-[0.9375rem]/[1.375rem] pointer-coarse:min-h-11 dark:text-gray-100 dark:placeholder:text-gray-400"
                    onPointerDown={onPrepareSearchInteraction}
                    onFocus={onPrepareSearchInteraction}
                    onCompositionStart={onCompositionStart}
                    onCompositionEnd={onCompositionEnd}
                    onKeyDown={onInputKeyDown}
                  />
                  <span
                    id="search-panel-count"
                    className={cn(
                      'shrink-0 text-xs text-gray-500 tabular-nums dark:text-gray-400',
                      !showPanelCount && 'hidden',
                    )}
                  >
                    {panelCountLabel}
                  </span>
                  <Button
                    id="search-panel-clear"
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={!panelView.hasInputText}
                    aria-label={controls.clearSearch}
                    className={cn(
                      'text-gray-500 hover:bg-transparent hover:opacity-70 pointer-coarse:size-11 dark:text-gray-400 dark:hover:bg-transparent',
                      !panelView.hasInputText && 'hidden',
                    )}
                    onClick={onClearInPanel}
                  >
                    <IconX className="size-4.5" stroke={1.8} aria-hidden="true" />
                  </Button>
                  <kbd
                    data-search-esc-hint=""
                    className={cn(
                      'hidden shrink-0 items-center rounded-sm border border-gray-300/80 bg-gray-100/70 px-1.5 py-0.5 font-mono text-2xs/3.5 text-gray-500 dark:border-gray-700 dark:bg-white/6 dark:text-gray-400',
                      !panelView.hasInputText && 'md:inline-flex',
                    )}
                  >
                    ESC
                  </kbd>
                </div>

                {/* Scrollable body: switches seamlessly between live typing suggestions and the character/artist chip field */}
                <div data-search-panel-body="true" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {isListHydrationFailed && (
                    <div
                      data-search-list-hydration-error="true"
                      role="status"
                      className="flex items-center justify-between gap-3 border-b border-gray-200/75 px-6 py-2.5 text-xs text-gray-600 dark:border-gray-800/90 dark:text-gray-300"
                    >
                      <span>{controls.listHydrationFailed}</span>
                      <Button
                        type="button"
                        variant="unstyled"
                        size="none"
                        data-search-list-hydration-retry="true"
                        data-link-style="true"
                        onClick={onRetryListHydration}
                        className={cn(
                          'shrink-0 font-medium text-gray-800 underline-offset-2 hover:opacity-70 dark:text-gray-100',
                          FOCUS_OUTLINE_CLASS,
                        )}
                      >
                        {controls.retrySearchIndex}
                      </Button>
                    </div>
                  )}

                  {panelView.hasIndexError && (
                    <div
                      data-search-index-error="true"
                      role="status"
                      className="flex items-center justify-between gap-3 border-b border-gray-200/75 px-6 py-2.5 text-xs text-gray-600 dark:border-gray-800/90 dark:text-gray-300"
                    >
                      <span>{controls.searchIndexLoadFailed}</span>
                      <Button
                        type="button"
                        variant="unstyled"
                        size="none"
                        data-search-index-retry="true"
                        data-link-style="true"
                        onClick={onRetrySearchIndex}
                        className={cn(
                          'shrink-0 font-medium text-gray-800 underline-offset-2 hover:opacity-70 dark:text-gray-100',
                          FOCUS_OUTLINE_CLASS,
                        )}
                      >
                        {controls.retrySearchIndex}
                      </Button>
                    </div>
                  )}

                  {!panelView.hasIndexError && panelView.hasFuseError && panelView.canRetryFuse && (
                    <div
                      data-search-fuse-error="true"
                      role="status"
                      className="flex items-center justify-between gap-3 border-b border-gray-200/75 px-6 py-2.5 text-xs text-gray-600 dark:border-gray-800/90 dark:text-gray-300"
                    >
                      <span>{controls.fuseSearchDegraded}</span>
                      <Button
                        type="button"
                        variant="unstyled"
                        size="none"
                        data-search-fuse-retry="true"
                        data-link-style="true"
                        onClick={onRetryFuseHydration}
                        className={cn(
                          'shrink-0 font-medium text-gray-800 underline-offset-2 hover:opacity-70 dark:text-gray-100',
                          FOCUS_OUTLINE_CLASS,
                        )}
                      >
                        {controls.retrySearchIndex}
                      </Button>
                    </div>
                  )}

                  <ComboboxList
                    id="search-suggestion-list"
                    render={<ul />}
                    className={cn(
                      'max-h-none space-y-0.5 overflow-visible px-3 py-2.5 max-md:px-4 max-md:pb-14',
                      !panelView.shouldShowSuggestions && 'hidden',
                    )}
                  >
                    {comboboxItems.map((option, index) => {
                      if (option.kind === 'load-archived') {
                        return (
                          <li
                            key={option.id}
                            role="presentation"
                            className="mt-1 border-t border-gray-200/80 pt-1 dark:border-gray-700/80"
                          >
                            <ComboboxItem
                              value={option}
                              index={index}
                              showIndicator={false}
                              data-value={LOAD_ARCHIVED_COMMAND_VALUE}
                              className={SUGGESTION_ITEM_CLASS}
                            >
                              <span className="flex w-full items-start gap-3 whitespace-normal">
                                <span className="min-w-0 flex-1">
                                  <span className="block text-xs/4 wrap-break-word whitespace-normal">
                                    {option.message}
                                  </span>
                                  <span className="mt-0.5 block text-2xs/4 text-gray-500 dark:text-gray-400">
                                    {option.statusMessage}
                                  </span>
                                </span>
                                <span className="shrink-0 text-2xs/4 text-gray-500 dark:text-gray-400">
                                  {option.label}
                                </span>
                              </span>
                            </ComboboxItem>
                          </li>
                        )
                      }

                      return (
                        <ComboboxItem
                          key={option.id}
                          render={<li />}
                          value={option}
                          index={index}
                          showIndicator={false}
                          data-value={option.value}
                          className={SUGGESTION_ITEM_CLASS}
                        >
                          <span className="flex w-full items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="w-3.5 shrink-0 text-center text-xs text-gray-400 dark:text-gray-500"
                            >
                              →
                            </span>
                            <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                              <span className="flex min-w-0 items-baseline gap-1.5 truncate">
                                {option.badgeText && (
                                  <span className={BADGE_CLASS}>{option.badgeText}</span>
                                )}
                                <span className="truncate font-medium">{option.vm.term}</span>
                                {option.vm.relatedTerms.length > 0 && (
                                  <span className="truncate text-xs text-gray-500 dark:text-gray-400">
                                    (
                                    {option.vm.relatedTerms.join(' / ')}
                                    )
                                  </span>
                                )}
                              </span>
                              <span className="flex shrink-0 items-baseline gap-2 font-mono text-2xs/4 text-gray-500 tabular-nums dark:text-gray-400">
                                <span className="hidden sm:inline">
                                  {controls.sourcePrefix}
                                  {' '}
                                  {option.vm.sourcesLabel}
                                </span>
                                <span>{option.vm.matchCountLabel}</span>
                              </span>
                            </span>
                          </span>
                        </ComboboxItem>
                      )
                    })}
                  </ComboboxList>

                  <p
                    id="search-panel-empty-hint"
                    className={cn(
                      'px-6 py-6 text-sm text-gray-500 dark:text-gray-400',
                      !panelView.showEmptyHint && 'hidden',
                    )}
                  >
                    {panelView.showEmptyHint
                      ? panelView.visibleStatusMessage
                      : ''}
                  </p>

                  {hasBrowseSections && (
                    <div
                      data-browse-sections="true"
                      className={cn(
                        'px-6 pt-4.5 pb-5 max-md:px-6 max-md:pt-5 max-md:pb-14',
                        panelView.showTypingMode && 'hidden',
                      )}
                    >
                      {activeBrowseSections.length > 0 && (
                        <div data-browse-column="true">
                          {activeBrowseCharactersLabel && (
                            <h2 data-browse-heading="true">{activeBrowseCharactersLabel}</h2>
                          )}
                          {activeBrowseSections.map(section => (
                            <section key={section.kind ?? section.label}>
                              {activeBrowseCharactersLabel
                                ? <h3 className="sr-only">{section.label}</h3>
                                : <h2 className="sr-only">{section.label}</h2>}
                              <ul>
                                {section.groups.map((group) => {
                                  const charLower = group.character.trim().toLowerCase()
                                  const isCharActive = panelView.activePositiveTerms.has(charLower)
                                  const isNameOnly = group.coCharacters.length + group.keywords.length === 0
                                  return (
                                    <li
                                      key={group.character}
                                      data-browse-group="true"
                                      data-browse-name-only={isNameOnly
                                        ? 'true'
                                        : undefined}
                                    >
                                      <Toggle
                                        type="button"
                                        variant="unstyled"
                                        size="none"
                                        pressed={Boolean(isCharActive)}
                                        data-browse-term={group.character}
                                        data-browse-name="true"
                                        data-browse-active={isCharActive
                                          ? 'true'
                                          : undefined}
                                        className={FOCUS_OUTLINE_CLASS}
                                        onClick={event => onBrowseChipClick(event, group.character)}
                                      >
                                        {group.character}
                                      </Toggle>
                                      {!isNameOnly && (
                                        <ul>
                                          {group.coCharacters.map((coCharacter) => {
                                            const coLower = coCharacter.trim().toLowerCase()
                                            const isCoActive = panelView.activePositiveTerms.has(charLower)
                                              && panelView.activePositiveTerms.has(coLower)
                                            return (
                                              <li key={coCharacter}>
                                                <Toggle
                                                  type="button"
                                                  variant="unstyled"
                                                  size="none"
                                                  pressed={Boolean(isCoActive)}
                                                  data-browse-term={coCharacter}
                                                  data-browse-scope={group.character}
                                                  aria-label={`${group.character} ${coCharacter}`}
                                                  data-browse-keyword="true"
                                                  data-browse-active={isCoActive
                                                    ? 'true'
                                                    : undefined}
                                                  className={FOCUS_OUTLINE_CLASS}
                                                  onClick={event => onBrowseChipClick(event, coCharacter, group.character)}
                                                >
                                                  <span aria-hidden="true">w/</span>
                                                  {' '}
                                                  {coCharacter}
                                                </Toggle>
                                              </li>
                                            )
                                          })}
                                          {group.keywords.map((keyword) => {
                                            const kwLower = keyword.trim().toLowerCase()
                                            const isKwActive = panelView.activePositiveTerms.has(kwLower)
                                            return (
                                              <li key={keyword}>
                                                <Toggle
                                                  type="button"
                                                  variant="unstyled"
                                                  size="none"
                                                  pressed={Boolean(isKwActive)}
                                                  data-browse-term={keyword}
                                                  data-browse-keyword="true"
                                                  data-browse-active={isKwActive
                                                    ? 'true'
                                                    : undefined}
                                                  className={FOCUS_OUTLINE_CLASS}
                                                  onClick={event => onBrowseChipClick(event, keyword)}
                                                >
                                                  {keyword}
                                                </Toggle>
                                              </li>
                                            )
                                          })}
                                        </ul>
                                      )}
                                    </li>
                                  )
                                })}
                              </ul>
                            </section>
                          ))}
                        </div>
                      )}
                      {activeBrowseArtists && activeBrowseArtists.creators.length > 0 && (
                        <div data-browse-column="true">
                          <h2 data-browse-heading="true">{activeBrowseArtists.label}</h2>
                          <ul data-browse-artists="true">
                            {activeBrowseArtists.creators.map((creator) => {
                              const creatorLower = creator.trim().toLowerCase()
                              const isCreatorActive = panelView.activePositiveTerms.has(creatorLower)
                              return (
                                <li key={creator}>
                                  <Toggle
                                    type="button"
                                    variant="unstyled"
                                    size="none"
                                    pressed={Boolean(isCreatorActive)}
                                    data-browse-term={creator}
                                    data-browse-keyword="true"
                                    data-browse-active={isCreatorActive
                                      ? 'true'
                                      : undefined}
                                    className={FOCUS_OUTLINE_CLASS}
                                    onClick={event => onBrowseChipClick(event, creator)}
                                  >
                                    {creator}
                                  </Toggle>
                                </li>
                              )
                            })}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Sticky bottom tap shield absorbs stray taps over the masked-out fade zone around the mobile close button
                      without blocking native touch scrolling inside [data-search-panel-body]. */}
                  <div
                    aria-hidden="true"
                    data-browse-bottom-shield="true"
                    className="sticky bottom-0 z-10 h-[max(3.5rem,calc(env(safe-area-inset-bottom)+2.25rem))] w-full shrink-0 md:hidden"
                  />
                </div>

                {/* Desktop quiet footer */}
                <div
                  data-search-panel-footer="true"
                  className="hidden shrink-0 items-center justify-between gap-3 border-t border-gray-200/75 px-6 py-2.5 font-mono text-2xs text-gray-500 md:flex dark:border-gray-800/90 dark:text-gray-400"
                >
                  <span>{controls.searchSyntaxHint}</span>
                  <span data-search-footer-hint="">{footerHintText}</span>
                </div>
              </div>

              {/* Mobile centered close button sharing the 6rem <-> 2.5rem capsule morph & -45deg -> 0deg X bloom. */}
              <div className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 md:hidden">
                <DialogClose
                  type="button"
                  data-browse-close="true"
                  aria-label={controls.closeSearchPanel}
                  className={STYLES.floatingButton}
                >
                  <IconX
                    data-browse-close-icon="true"
                    className="size-5"
                    stroke={1.8}
                    aria-hidden="true"
                  />
                </DialogClose>
              </div>
            </Combobox>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  )
}
