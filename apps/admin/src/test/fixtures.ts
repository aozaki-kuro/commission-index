import type {
  AdminBootstrapData,
  AdminCommissionSearchRow,
  CharacterRow,
  CommissionRow,
  HomeOpeningPlateAdminData,
} from '@commission-index/domain'
import type { ComponentProps } from 'react'
import type { CommissionEditDrawerType } from '../components/edit/commissionEditDrawerLoader'
import type { AdminOverviewPayload } from '../lib/adminApi'
import { createElement, useEffect, useRef } from 'react'

export function makePublicId(id: number): string {
  return `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`
}

export function makeCharacter(id: number, overrides: Partial<CharacterRow> = {}): CharacterRow {
  return {
    id,
    name: `Character ${id}`,
    nameJa: null,
    nameZhTw: null,
    searchAliases: [],
    status: 'active',
    sortOrder: id,
    commissionCount: 1,
    ...overrides,
  }
}

export function makeCommission(id: number, overrides: Partial<CommissionRow> = {}): CommissionRow {
  return {
    id,
    publicId: makePublicId(id),
    characterId: 1,
    characterName: 'Aster',
    commissionDate: `2026-0${Math.max(1, Math.min(9, 10 - (id % 9)))}-15`,
    creatorName: `Artist ${id}`,
    workGroupId: null,
    partNumber: null,
    fileName: `asset-${id}`,
    links: [],
    design: null,
    description: null,
    keyword: null,
    hidden: false,
    ...overrides,
  }
}

export function makeSearchRow(
  id: number,
  overrides: Partial<Omit<AdminCommissionSearchRow, 'links'> & { links?: string | string[] }> = {},
): AdminCommissionSearchRow {
  const { links, ...rest } = overrides
  const base = makeCommission(id, rest)
  return {
    ...base,
    links: typeof links === 'string'
      ? links
      : JSON.stringify(links ?? base.links),
  }
}

export function toSearchRows(list: readonly CommissionRow[]): AdminCommissionSearchRow[] {
  return list.map(item => ({
    ...item,
    links: JSON.stringify(item.links),
  }))
}

export function makeOpeningPlate(
  commissionIds: number[] = [],
  updatedAt: string | null = commissionIds.length > 0
    ? '2026-09-29T00:00:00.000Z'
    : null,
): HomeOpeningPlateAdminData & { commissionIds: number[] } {
  return {
    commissionId: commissionIds[0] ?? null,
    commissionIds,
    updatedAt,
  }
}

export function makeBootstrapPayload(overrides: Partial<AdminBootstrapData> = {}): AdminBootstrapData {
  return {
    characters: [],
    commissionSearchRows: [],
    creatorAliases: [],
    homeOpeningPlate: makeOpeningPlate([]),
    ...overrides,
  }
}

export function makeOverviewPayload(
  bootstrap: AdminBootstrapData,
  overrides: Partial<Omit<AdminOverviewPayload, 'bootstrap'>> = {},
): AdminOverviewPayload {
  return {
    health: { status: 'ok' },
    bootstrap,
    aliases: { characterAliases: [], creatorAliases: [], keywordAliases: [] },
    suggestion: { featuredKeywords: [], keywordOptions: [] },
    ...overrides,
  }
}

export interface MockEditDrawerState {
  deferredDiscard: (() => void) | null
  pendingDelete: (() => void) | null
  pendingSave: (() => void) | null
}

export function createMockCommissionEditDrawer(
  state: MockEditDrawerState,
  options: {
    ariaLabel?: string
    emitCloseAutoFocus?: boolean
    savePatch?: Partial<CommissionRow>
    lateSavePatch?: Partial<CommissionRow>
  } = {},
) {
  return function MockCommissionEditDrawer({
    commission,
    discardGuardRef,
    onClose,
    onCloseAutoFocus,
    onDelete,
    onSaveSuccess,
    open,
  }: ComponentProps<CommissionEditDrawerType>) {
    const wasOpenRef = useRef(false)
    useEffect(() => {
      const wasOpen = wasOpenRef.current
      wasOpenRef.current = open
      if (options.emitCloseAutoFocus && wasOpen && !open) {
        onCloseAutoFocus?.(new Event('closeAutoFocus'))
      }
    }, [onCloseAutoFocus, open])

    return open && commission
      ? createElement(
          'div',
          {
            'role': 'dialog',
            ...(options.ariaLabel
              ? { 'aria-label': options.ariaLabel }
              : {}),
            'data-editing-id': String(commission.id),
            'data-creator': commission.creatorName ?? '',
            'data-keyword': commission.keyword ?? '',
            'data-links-count': String(commission.links.length),
          },
          `Editing ${commission.id} (${commission.creatorName ?? 'Anon'})`,
          createElement('button', {
            type: 'button',
            onClick: () => {
              discardGuardRef!.current = (action) => {
                state.deferredDiscard = action
              }
            },
          }, 'Make dirty'),
          createElement('button', {
            type: 'button',
            onClick: () => onSaveSuccess({
              ...commission,
              ...(options.savePatch ?? { creatorName: 'Updated Artist' }),
            }),
          }, 'Save edit'),
          createElement('button', {
            type: 'button',
            onClick: () => {
              state.pendingSave = () => onSaveSuccess({
                ...commission,
                ...(options.lateSavePatch ?? { creatorName: 'Late Save Artist' }),
              })
            },
          }, 'Start delayed save'),
          createElement('button', {
            type: 'button',
            onClick: () => {
              state.pendingDelete = () => onDelete()
            },
          }, 'Start delayed delete'),
          createElement('button', { type: 'button', onClick: onDelete }, 'Delete entry'),
          createElement('button', { type: 'button', onClick: onClose }, 'Close editor'),
        )
      : null
  }
}
