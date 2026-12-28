import type { CommissionViewMode } from '@features/home/commission/viewModeState'
import type { HomeLocaleOption } from '@features/home/i18n/homeLocale'
import type { CharacterNavItem } from '@lib/characters/nav'
import type { CSSProperties, MouseEvent as ReactMouseEvent, RefObject } from 'react'
import type { CharacterSectionKey } from './mobileMenuSectionFlip'
import type { MobileMenuControlsLabels } from './MobileNavCapsuleAndMenu'
import { Button } from '@commission-index/ui/button'
import { cn } from '@commission-index/ui/cn'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@commission-index/ui/collapsible'
import { Dialog, DialogContent } from '@commission-index/ui/dialog'
import { STYLES } from '@features/home/nav/hamburger/constants'
import { buildNavLocaleSwitchHref, DISABLED_SECTION_LINK_CLASS } from '@features/home/nav/homeNavClick'
import { IconArrowBadgeLeftFilled, IconChevronDown } from '@tabler/icons-react'

const FOCUS_OUTLINE_CLASS
  = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400 rounded-sm'
const UTILITY_ACTION_BUTTON_CLASS
  = `inline-flex items-center gap-3 py-(--menu-pad) text-gray-800 dark:text-gray-100 ${FOCUS_OUTLINE_CLASS}`
const UTILITY_ACTION_TEXT_CLASS = 'text-(length:--menu-font) leading-[1.15] font-semibold no-underline'
const SECTION_TOGGLE_CLASS
  = `mt-(--menu-gap) mb-1 flex items-center gap-1.5 text-left text-sm font-normal text-gray-500 dark:text-gray-400 ${FOCUS_OUTLINE_CLASS}`

export interface MobileNavMenuDialogProps {
  mounted: boolean
  open: boolean
  isClient: boolean
  rootRef: RefObject<HTMLDivElement | null>
  navRootRef: RefObject<HTMLDivElement | null>
  characterPanelRef: RefObject<HTMLDivElement | null>
  timelinePanelRef: RefObject<HTMLDivElement | null>
  activeControls: MobileMenuControlsLabels
  activeNavItems: CharacterNavItem[]
  archivedNavItems: CharacterNavItem[]
  monthNavItems: CharacterNavItem[]
  commissionViewMode: CommissionViewMode
  characterViewHref: string
  timelineViewHref: string
  expandedSection: CharacterSectionKey | null
  closingSection: CharacterSectionKey | null
  archivedToggleRow: number
  languageRow: number
  localeOptions: HomeLocaleOption[]
  activeLocale: string
  activeLocaleSwitcherLabel: string
  activeQueryForHref: string
  knownSectionIdSet: ReadonlySet<string>
  win: Window | null | undefined
  rowStyle: (rowIndex: number) => CSSProperties
  isSectionDisabled: (sectionId: string) => boolean
  onPanelRef: (node: HTMLDivElement | null) => void
  onDialogOpenChange: (nextOpen: boolean) => void
  onSearchActionClick: () => void
  onViewModeClick: (event: ReactMouseEvent<HTMLAnchorElement>, mode: CommissionViewMode) => void
  onSectionToggle: (section: CharacterSectionKey) => void
  onNavLinkClick: (event: ReactMouseEvent<HTMLAnchorElement>) => void
  onLocaleLinkClick: (event: ReactMouseEvent<HTMLAnchorElement>, locale: string) => void
}

export function MobileNavMenuDialog({
  mounted,
  open,
  isClient,
  rootRef,
  navRootRef,
  characterPanelRef,
  timelinePanelRef,
  activeControls,
  activeNavItems,
  archivedNavItems,
  monthNavItems,
  commissionViewMode,
  characterViewHref,
  timelineViewHref,
  expandedSection,
  closingSection,
  archivedToggleRow,
  languageRow,
  localeOptions,
  activeLocale,
  activeLocaleSwitcherLabel,
  activeQueryForHref,
  knownSectionIdSet,
  win,
  rowStyle,
  isSectionDisabled,
  onPanelRef,
  onDialogOpenChange,
  onSearchActionClick,
  onViewModeClick,
  onSectionToggle,
  onNavLinkClick,
  onLocaleLinkClick,
}: MobileNavMenuDialogProps) {
  return (
    <Dialog
      open={mounted}
      modal={open
        ? 'trap-focus'
        : false}
      onOpenChange={onDialogOpenChange}
    >
      <DialogContent
        ref={onPanelRef}
        variant="fullscreen-menu"
        id="mobile-character-menu"
        container={rootRef}
        keepMounted
        hideBackdrop
        data-mobile-hamburger-panel="true"
        data-mobile-hamburger-open={open
          ? 'true'
          : 'false'}
        aria-hidden={!open}
        aria-label={activeControls.openNavigationMenu}
        inert={!open}
        initialFocus={false}
        finalFocus={false}
        viewportClassName={cn(
          'fixed inset-0 z-65',
          !mounted && 'hidden',
          open
            ? 'pointer-events-auto'
            : 'pointer-events-none',
        )}
        style={{ '--menu-rows': 3 + activeNavItems.length } as CSSProperties}
        className={cn(
          'fixed inset-0 z-65 overflow-y-auto overscroll-contain',
          'bg-white/90 px-12 pt-16 pb-28 backdrop-blur-xl',
          'transition-opacity duration-220 ease-out',
          'dark:bg-gray-900/80',
          !mounted && 'hidden',
          open
            ? 'pointer-events-auto opacity-100'
            : 'pointer-events-none opacity-0',
        )}
      >
        <ul>
          <li data-mobile-hamburger-row="" style={rowStyle(0)}>
            <Button
              type="button"
              variant="unstyled"
              size="none"
              data-mobile-hamburger-search-action="true"
              data-link-style="true"
              onPointerDown={(event) => {
                // Runs on click so a touch that turns into a scroll never fires it; pointerdown only prevents focus move.
                event.preventDefault()
              }}
              onClick={onSearchActionClick}
              className={cn(
                UTILITY_ACTION_BUTTON_CLASS,
                'appearance-none border-0 bg-transparent px-0 text-left no-underline',
              )}
            >
              <span className={UTILITY_ACTION_TEXT_CLASS}>{activeControls.search}</span>
            </Button>
          </li>

          {(
            [
              {
                mode: 'character' as const,
                href: characterViewHref,
                label: activeControls.byCharacter,
                row: 1,
              },
              {
                mode: 'timeline' as const,
                href: timelineViewHref,
                label: activeControls.byDate,
                row: 2,
              },
            ]
          ).map(({ mode, href, label, row }) => {
            const isSelected = commissionViewMode === mode
            return (
              <li
                key={mode}
                data-mobile-hamburger-row=""
                style={rowStyle(row)}
                className={
                  isSelected
                    ? 'text-gray-900 dark:text-white'
                    : 'text-gray-800 dark:text-gray-100'
                }
              >
                <a
                  href={href}
                  data-mobile-hamburger-view-mode-toggle="true"
                  data-link-style="true"
                  data-view-mode={mode}
                  aria-current={isSelected ? 'page' : undefined}
                  onClick={event => onViewModeClick(event, mode)}
                  className={cn(
                    UTILITY_ACTION_BUTTON_CLASS,
                    'px-0 text-left no-underline',
                  )}
                >
                  <span className={UTILITY_ACTION_TEXT_CLASS}>{label}</span>
                  <IconArrowBadgeLeftFilled
                    data-mobile-hamburger-view-mode-indicator="true"
                    className={cn(
                      'size-5 text-gray-500 transition-[opacity,scale] duration-300 dark:text-gray-400',
                      isSelected ? 'scale-100 opacity-100' : 'scale-95 opacity-0',
                    )}
                    aria-hidden="true"
                  />
                </a>
              </li>
            )
          })}
        </ul>

        <div ref={navRootRef} data-mobile-nav-root="true">
          <div className="relative" data-mobile-character-menu-list="true">
            <div
              ref={characterPanelRef}
              data-mobile-hamburger-nav-panel="character"
              className={commissionViewMode === 'character'
                ? undefined
                : 'hidden'}
            >
              <Collapsible
                render={<section />}
                open={expandedSection === 'active' || closingSection === 'active'}
                onOpenChange={() => onSectionToggle('active')}
                data-mobile-character-section="active"
              >
                <CollapsibleTrigger
                  data-mobile-character-section-toggle="true"
                  data-mobile-character-section-key="active"
                  data-mobile-hamburger-row=""
                  style={rowStyle(3)}
                  aria-expanded={expandedSection === 'active'}
                  aria-controls="mobile-active-characters"
                  className={SECTION_TOGGLE_CLASS}
                >
                  <span>{activeControls.activeCharacters}</span>
                  <IconChevronDown
                    data-mobile-character-section-chevron="true"
                    className={cn(
                      'size-4 transition-transform duration-200',
                      expandedSection === 'active' && 'rotate-180',
                    )}
                    stroke={1.8}
                    aria-hidden="true"
                  />
                </CollapsibleTrigger>
                <CollapsiblePanel
                  keepMounted
                  hidden={false}
                  inert={expandedSection !== 'active'}
                  id="mobile-active-characters"
                  data-mobile-character-section-panel="active"
                  data-collapsed={
                    expandedSection !== 'active' && closingSection !== 'active'
                      ? ''
                      : undefined
                  }
                >
                  <div className="min-h-0 overflow-hidden">
                    {activeNavItems.length > 0
                      ? (
                          <ul>
                            {activeNavItems.map((item, index) => {
                              const disabled = isSectionDisabled(item.sectionId)
                              return (
                                <li
                                  key={item.sectionId}
                                  className="relative"
                                  data-mobile-hamburger-row=""
                                  style={rowStyle(4 + index)}
                                >
                                  <a
                                    href={item.sectionHash}
                                    data-mobile-nav-link="true"
                                    data-mobile-nav-character-status="active"
                                    data-mobile-nav-section-id={item.sectionId}
                                    aria-disabled={disabled
                                      ? 'true'
                                      : undefined}
                                    tabIndex={disabled
                                      ? -1
                                      : undefined}
                                    onClick={onNavLinkClick}
                                    className={cn(
                                      STYLES.listItem,
                                      disabled && DISABLED_SECTION_LINK_CLASS,
                                    )}
                                  >
                                    {item.displayName}
                                  </a>
                                </li>
                              )
                            })}
                          </ul>
                        )
                      : (
                          <p className="py-2 text-sm text-gray-500 dark:text-gray-400">
                            {activeControls.noActiveCharacters}
                          </p>
                        )}
                  </div>
                </CollapsiblePanel>
              </Collapsible>

              <Collapsible
                render={<section />}
                open={expandedSection === 'archived' || closingSection === 'archived'}
                onOpenChange={() => onSectionToggle('archived')}
                data-mobile-character-section="archived"
              >
                <CollapsibleTrigger
                  data-mobile-character-section-toggle="true"
                  data-mobile-character-section-key="archived"
                  data-mobile-hamburger-row=""
                  style={rowStyle(archivedToggleRow)}
                  aria-expanded={expandedSection === 'archived'}
                  aria-controls="mobile-archived-characters"
                  className={SECTION_TOGGLE_CLASS}
                >
                  <span>{activeControls.archivedCharacters}</span>
                  <IconChevronDown
                    data-mobile-character-section-chevron="true"
                    className={cn(
                      'size-4 transition-transform duration-200',
                      expandedSection === 'archived' && 'rotate-180',
                    )}
                    stroke={1.8}
                    aria-hidden="true"
                  />
                </CollapsibleTrigger>
                <CollapsiblePanel
                  keepMounted
                  hidden={false}
                  inert={expandedSection !== 'archived'}
                  id="mobile-archived-characters"
                  data-mobile-character-section-panel="archived"
                  data-collapsed={
                    expandedSection !== 'archived' && closingSection !== 'archived'
                      ? ''
                      : undefined
                  }
                >
                  <div className="min-h-0 overflow-hidden">
                    {archivedNavItems.length > 0
                      ? (
                          <ul>
                            {archivedNavItems.map((item) => {
                              const disabled = isSectionDisabled(item.sectionId)
                              return (
                                <li key={item.sectionId} className="relative">
                                  <a
                                    href={item.sectionHash}
                                    data-mobile-nav-link="true"
                                    data-mobile-nav-character-status="archived"
                                    data-mobile-nav-section-id={item.sectionId}
                                    aria-disabled={disabled
                                      ? 'true'
                                      : undefined}
                                    tabIndex={disabled
                                      ? -1
                                      : undefined}
                                    onClick={onNavLinkClick}
                                    className={cn(
                                      STYLES.listItem,
                                      disabled && DISABLED_SECTION_LINK_CLASS,
                                    )}
                                  >
                                    {item.displayName}
                                  </a>
                                </li>
                              )
                            })}
                          </ul>
                        )
                      : (
                          <p className="py-2 text-sm text-gray-500 dark:text-gray-400">
                            {activeControls.noArchivedCharacters}
                          </p>
                        )}
                  </div>
                </CollapsiblePanel>
              </Collapsible>
            </div>

            <div
              ref={timelinePanelRef}
              data-mobile-hamburger-nav-panel="timeline"
              className={cn(
                'mt-(--menu-gap)',
                commissionViewMode === 'timeline'
                  ? undefined
                  : 'hidden',
              )}
            >
              <ul>
                {monthNavItems.map((item, index) => {
                  const disabled = isSectionDisabled(item.sectionId)
                  return (
                    <li
                      key={item.sectionId}
                      className="relative"
                      data-mobile-hamburger-row=""
                      style={rowStyle(3 + index)}
                    >
                      <a
                        href={item.sectionHash}
                        data-mobile-nav-link="true"
                        data-mobile-nav-section-id={item.sectionId}
                        aria-disabled={disabled
                          ? 'true'
                          : undefined}
                        tabIndex={disabled
                          ? -1
                          : undefined}
                        onClick={onNavLinkClick}
                        className={cn(
                          STYLES.listItem,
                          disabled && DISABLED_SECTION_LINK_CLASS,
                        )}
                      >
                        {item.displayName}
                      </a>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        </div>

        {/* Language is used in ~1% of mobile sessions, so it closes the menu in the quiet group-label style. */}
        <div className="mt-(--menu-gap)" data-mobile-hamburger-row="" style={rowStyle(languageRow)}>
          <p className="mb-1 text-sm text-gray-500 dark:text-gray-400">{activeLocaleSwitcherLabel}</p>
          {/* The current language is marked by ink and weight alone: a trailing mark would shift the row when it moves. */}
          <ul className="flex flex-wrap gap-x-5">
            {localeOptions.map((option) => {
              const isActive = option.locale === activeLocale
              const optionHref = buildNavLocaleSwitchHref({
                isHydrated: isClient,
                targetLocale: option.locale,
                fallbackHref: option.href,
                viewMode: commissionViewMode,
                searchQuery: activeQueryForHref,
                knownSectionIds: knownSectionIdSet,
                win: win ?? undefined,
              })
              return (
                <li key={option.locale}>
                  <a
                    href={optionHref}
                    aria-current={isActive
                      ? 'page'
                      : undefined}
                    data-link-style="true"
                    onClick={event => onLocaleLinkClick(event, option.locale)}
                    className={cn(
                      'inline-flex min-h-11 items-center text-base no-underline',
                      FOCUS_OUTLINE_CLASS,
                      isActive
                        ? 'font-semibold text-gray-800 dark:text-gray-100'
                        : 'font-normal text-gray-500 dark:text-gray-400',
                    )}
                  >
                    {option.label}
                  </a>
                </li>
              )
            })}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}
