import type { Commission } from '@commission-index/domain'
import type { ImageMetadata } from 'astro'
import { buildCommissionTimeline } from '@commission-index/domain'
import { COMMISSION_IMAGE_SIZES } from '@features/home/commission/commissionImageConstants'
import { describe, expect, it, vi } from 'vitest'
import {
  resolveHomeViewPriorityImages,
  selectViewPriorityCandidates,
} from './homePriorityImage'

vi.mock('astro:assets', () => ({
  getImage: vi.fn(),
}))

function makeCommission(id: number, publicId: string, commissionDate: string | null, hidden = false): Commission {
  return {
    id,
    publicId,
    commissionDate,
    creatorName: 'Artist',
    workGroupId: null,
    partNumber: null,
    fileName: `img_${id}.png`,
    Links: [],
    Hidden: hidden,
  }
}

function makeMeta(id: number): ImageMetadata {
  return {
    src: `/generated/source-images/${id}.png`,
    width: 1280,
    height: 525,
    format: 'png',
  }
}

describe('homePriorityImage', () => {
  it('resolves distinct per-view priority and eager 2nd images across 1-item first groups', async () => {
    // Character order: Empty -> Alice (1 item: 2025) -> Bob (1 item: 2026) -> Archived Clara (2027)
    // Timeline order: 2027 (Clara, 1 item) -> 2026 (Bob, 1 item) -> 2025 (Alice, 1 item)
    const alice2025 = makeCommission(1, 'alice-2025', '2025-06-01')
    const bob2026 = makeCommission(2, 'bob-2026', '2026-07-01')
    const clara2027 = makeCommission(3, 'clara-2027', '2027-01-01')
    const hiddenTop = makeCommission(4, 'hidden-top', '2027-02-01', true)

    const commissionMap = new Map([
      [
        'Empty',
        { Character: 'Empty', Commissions: [] },
      ],
      [
        'Alice',
        {
          Character: 'Alice',
          Commissions: [hiddenTop, alice2025],
        },
      ],
      [
        'Bob',
        {
          Character: 'Bob',
          Commissions: [bob2026],
        },
      ],
      [
        'Clara',
        {
          Character: 'Clara',
          Commissions: [clara2027],
        },
      ],
    ])

    const timeline = buildCommissionTimeline(
      new Map([
        [
          'Alice',
          {
            Character: 'Alice',
            Commissions: [alice2025],
          },
        ],
        [
          'Bob',
          {
            Character: 'Bob',
            Commissions: [bob2026],
          },
        ],
        [
          'Clara',
          {
            Character: 'Clara',
            Commissions: [clara2027],
          },
        ],
      ]),
    )

    const payload = {
      characterStatus: {
        active: [
          { DisplayName: 'Empty' },
          { DisplayName: 'Alice' },
          { DisplayName: 'Bob' },
        ],
        archived: [
          { DisplayName: 'Clara' },
        ],
      },
      commissionMap,
      timelineGroups: timeline.groups,
    }

    const optimizeImage = vi.fn(async (options: Record<string, unknown>) => {
      const meta = options.src as ImageMetadata
      const id = meta.src.split('/').pop()!.replace('.png', '')
      return {
        src: `/_astro/${id}_1280.webp`,
        srcSet: {
          values: [],
          attribute: `/_astro/${id}_768.webp 768w, /_astro/${id}_1080.webp 1080w, /_astro/${id}_1280.webp 1280w`,
        },
        attributes: { width: 1280, height: 525 },
        options,
      }
    })

    const charResult = await resolveHomeViewPriorityImages({
      viewMode: 'character',
      payload,
      resolveSourceImage: id => makeMeta(id),
      optimizeImage: optimizeImage as never,
    })

    expect(charResult.viewMode).toBe('character')
    expect(charResult.priorityPublicId).toBe('alice-2025')
    expect(charResult.eagerPublicId).toBe('bob-2026')
    expect(charResult.priority).toEqual({
      publicId: 'alice-2025',
      src: '/_astro/1_1280.webp',
      srcSet: '/_astro/1_768.webp 768w, /_astro/1_1080.webp 1080w, /_astro/1_1280.webp 1280w',
      sizes: COMMISSION_IMAGE_SIZES,
      width: 1280,
      height: 525,
    })
    expect(charResult.eager?.publicId).toBe('bob-2026')

    const timelineResult = await resolveHomeViewPriorityImages({
      viewMode: 'timeline',
      payload,
      resolveSourceImage: id => makeMeta(id),
      optimizeImage: optimizeImage as never,
    })

    expect(timelineResult.viewMode).toBe('timeline')
    expect(timelineResult.priorityPublicId).toBe('clara-2027')
    expect(timelineResult.eagerPublicId).toBe('bob-2026')
    expect(timelineResult.priority?.src).toBe('/_astro/3_1280.webp')
    expect(timelineResult.eager?.src).toBe('/_astro/2_1280.webp')
  })

  it('skips missing source images and never promotes collapsed archived items in character view', () => {
    const activeMissing = makeCommission(10, 'active-missing', '2026-01-01')
    const activeOnly = makeCommission(11, 'active-only', '2026-01-02')
    const archivedItem = makeCommission(12, 'archived-item', '2026-01-03')

    const payload = {
      characterStatus: {
        active: [
          { DisplayName: 'Alice' },
        ],
        archived: [
          { DisplayName: 'Clara' },
        ],
      },
      commissionMap: new Map([
        [
          'Alice',
          {
            Character: 'Alice',
            Commissions: [activeMissing, activeOnly],
          },
        ],
        [
          'Clara',
          {
            Character: 'Clara',
            Commissions: [archivedItem],
          },
        ],
      ]),
      timelineGroups: [],
    }

    const candidates = selectViewPriorityCandidates({
      viewMode: 'character',
      payload,
      resolveSourceImage: id => (id === 10
        ? null
        : makeMeta(id)),
    })

    expect(candidates.priority?.publicId).toBe('active-only')
    expect(candidates.eager).toBeNull()
  })

  it('returns nulls cleanly when a view has zero visible images', async () => {
    const emptyResult = await resolveHomeViewPriorityImages({
      viewMode: 'timeline',
      payload: {
        characterStatus: { active: [], archived: [] },
        commissionMap: new Map(),
        timelineGroups: [],
      },
      resolveSourceImage: () => null,
      optimizeImage: vi.fn() as never,
    })

    expect(emptyResult).toEqual({
      viewMode: 'timeline',
      priority: null,
      eager: null,
      priorityPublicId: null,
      eagerPublicId: null,
    })
  })
})
