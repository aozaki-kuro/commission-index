import type { HomeDisplayCatalog } from '@features/home/listing/listingContracts'
import type { ReactNode } from 'react'
import { HOME_DISPLAY_CATALOG_SCHEMA_VERSION } from '@features/home/listing/listingContracts'
import { act } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { expect, vi } from 'vitest'

export const TEST_CATALOG_VERSION = 'v1-abc12345'

export function createDomHarness(setupContainer?: (el: HTMLDivElement) => void) {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  const ensureMounted = () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    if (!container) {
      container = document.createElement('div')
      setupContainer?.(container)
      document.body.append(container)
      root = createRoot(container)
    }
    return { container, root: root! }
  }

  return {
    get container() {
      return ensureMounted().container
    },
    async render(node: ReactNode) {
      const mounted = ensureMounted()
      await act(async () => mounted.root.render(node))
    },
    async hydrate(html: string, node: ReactNode, beforeHydrate?: (el: HTMLDivElement) => void) {
      await this.unmount()
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      container = document.createElement('div')
      setupContainer?.(container)
      container.innerHTML = html
      document.body.append(container)
      beforeHydrate?.(container)
      await act(async () => {
        root = hydrateRoot(container!, node)
        await Promise.resolve()
        await Promise.resolve()
      })
    },
    async unmount() {
      if (root) {
        const current = root
        root = null
        await act(async () => current.unmount())
      }
      container?.remove()
      container = null
    },
  }
}

export function createDeferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export function installJsdomDialogPolyfill(): void {
  if (typeof HTMLDialogElement === 'undefined')
    return
  Object.defineProperty(HTMLDialogElement.prototype, 'open', {
    configurable: true,
    get() {
      return this.hasAttribute('open')
    },
    set(val: boolean) {
      if (val)
        this.setAttribute('open', '')
      else
        this.removeAttribute('open')
    },
  })
  HTMLDialogElement.prototype.show = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
}

export function makeMockRect(top: number, height: number, width = 390, left = 0): DOMRect {
  return {
    top,
    bottom: top + height,
    left,
    right: left + width,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }
}

export interface FakeAnimationHandle {
  anim: Animation
  finish: () => void
  cancel: ReturnType<typeof vi.fn>
}

export function createFakeAnimation(): FakeAnimationHandle {
  let resolveFinished!: () => void
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve
  })
  const cancel = vi.fn()
  return {
    anim: { finished, cancel } as unknown as Animation,
    finish: () => resolveFinished(),
    cancel,
  }
}

export function attachMockAnimate(el: HTMLElement, created: FakeAnimationHandle[]): void {
  el.animate = vi.fn((keyframes) => {
    for (const frame of keyframes as Array<Record<string, unknown>>) {
      expect(frame).not.toHaveProperty('height')
      expect(frame).not.toHaveProperty('blockSize')
      expect(frame).not.toHaveProperty('gridTemplateRows')
    }
    const fake = createFakeAnimation()
    created.push(fake)
    return fake.anim
  })
}

export function createTestCatalog(catalogVersion = TEST_CATALOG_VERSION): HomeDisplayCatalog {
  return {
    schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
    catalogVersion,
    openingPlatePublicIds: [],
    openingPlatePublicId: null,
    commissions: [
      {
        publicId: '11111111-1111-4111-8111-111111111111',
        characterId: 1,
        characterName: 'Alice',
        characterNames: { name: 'Alice', nameJa: 'アリス', nameZhTw: '愛麗絲' },
        characterStatus: 'active',
        characterSectionId: 'alice',
        elementId: 'alice-1111111',
        searchKey: 'alice::11111111-1111-4111-8111-111111111111',
        legacyDateAnchorId: 'alice-20250501',
        commissionDate: '2025-05-01',
        yearKey: '2025',
        creatorName: 'Artist One',
        partNumber: 1,
        description: 'Spring sketch',
        links: {
          mainLinks: [
            { type: 'Twitter', url: 'https://x.com/artist1/status/1' },
          ],
          designLink: 'https://example.com/design-1',
          hasPublishedLinks: true,
        },
        image: {
          src: '/_astro/alice-1.webp',
          srcSet: '/_astro/alice-1-768.webp 768w, /_astro/alice-1-1280.webp 1280w',
          sizes: '(max-width: 768px) 92vw, 640px',
          width: 1280,
          height: 525,
        },
      },
      {
        publicId: '22222222-2222-4222-8222-222222222222',
        characterId: 1,
        characterName: 'Alice',
        characterNames: { name: 'Alice', nameJa: 'アリス', nameZhTw: '愛麗絲' },
        characterStatus: 'active',
        characterSectionId: 'alice',
        elementId: 'alice-2222222',
        searchKey: 'alice::22222222-2222-4222-8222-222222222222',
        legacyDateAnchorId: null,
        commissionDate: '2025-05-01',
        yearKey: '2025',
        creatorName: '',
        partNumber: 2,
        description: '',
        links: { mainLinks: [], designLink: null, hasPublishedLinks: false },
        image: {
          src: '/_astro/alice-2.webp',
          srcSet: '/_astro/alice-2-768.webp 768w, /_astro/alice-2-1280.webp 1280w',
          sizes: '(max-width: 768px) 92vw, 640px',
          width: 1280,
          height: 525,
        },
      },
      {
        publicId: '33333333-3333-4333-8333-333333333333',
        characterId: 1,
        characterName: 'Alice',
        characterNames: { name: 'Alice', nameJa: 'アリス', nameZhTw: '愛麗絲' },
        characterStatus: 'active',
        characterSectionId: 'alice',
        elementId: 'alice-3333333',
        searchKey: 'alice::33333333-3333-4333-8333-333333333333',
        legacyDateAnchorId: null,
        commissionDate: null,
        yearKey: null,
        creatorName: 'Artist Missing Img',
        partNumber: null,
        description: 'Undated draft',
        links: { mainLinks: [], designLink: null, hasPublishedLinks: false },
        image: null,
      },
      {
        publicId: '44444444-4444-4444-8444-444444444444',
        characterId: 3,
        characterName: 'Bob Archived',
        characterNames: { name: 'Bob Archived', nameJa: 'ボブ', nameZhTw: null },
        characterStatus: 'archived',
        characterSectionId: 'bob-archived',
        elementId: 'bob-archived-4444444',
        searchKey: 'bob-archived::44444444-4444-4444-8444-444444444444',
        legacyDateAnchorId: 'bob-archived-20240115',
        commissionDate: '2024-01-15',
        yearKey: '2024',
        creatorName: 'Artist Two',
        partNumber: null,
        description: 'Winter piece',
        links: {
          mainLinks: [
            { type: 'Pixiv', url: 'https://www.pixiv.net/artworks/42' },
          ],
          designLink: null,
          hasPublishedLinks: true,
        },
        image: {
          src: '/_astro/bob-4.webp',
          srcSet: '/_astro/bob-4-768.webp 768w, /_astro/bob-4-1280.webp 1280w',
          sizes: '(max-width: 768px) 92vw, 640px',
          width: 1280,
          height: 525,
        },
      },
    ],
    projection: {
      activeCharacterSections: [
        {
          kind: 'character',
          sectionId: 'alice',
          titleId: 'title-alice',
          sectionHash: '#alice',
          titleHash: '#title-alice',
          displayName: 'Alice',
          characterId: 1,
          characterNames: { name: 'Alice', nameJa: 'アリス', nameZhTw: '愛麗絲' },
          status: 'active',
          commissionPublicIds: [
            '11111111-1111-4111-8111-111111111111',
            '22222222-2222-4222-8222-222222222222',
            '33333333-3333-4333-8333-333333333333',
          ],
          totalCommissions: 3,
        },
        {
          kind: 'character',
          sectionId: 'upcoming',
          titleId: 'title-upcoming',
          sectionHash: '#upcoming',
          titleHash: '#title-upcoming',
          displayName: 'Upcoming',
          characterId: 2,
          characterNames: { name: 'Upcoming', nameJa: null, nameZhTw: null },
          status: 'active',
          commissionPublicIds: [],
          totalCommissions: 0,
        },
      ],
      archivedCharacterSections: [
        {
          kind: 'character',
          sectionId: 'bob-archived',
          titleId: 'title-bob-archived',
          sectionHash: '#bob-archived',
          titleHash: '#title-bob-archived',
          displayName: 'Bob Archived',
          characterId: 3,
          characterNames: { name: 'Bob Archived', nameJa: 'ボブ', nameZhTw: null },
          status: 'archived',
          commissionPublicIds: ['44444444-4444-4444-8444-444444444444'],
          totalCommissions: 1,
        },
      ],
      timelineSections: [
        {
          kind: 'timeline',
          sectionId: 'timeline-year-2025',
          titleId: 'title-timeline-year-2025',
          sectionHash: '#timeline-year-2025',
          titleHash: '#title-timeline-year-2025',
          displayName: '2025',
          yearKey: '2025',
          commissionPublicIds: [
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',
          ],
          totalCommissions: 2,
        },
        {
          kind: 'timeline',
          sectionId: 'timeline-year-2024',
          titleId: 'title-timeline-year-2024',
          sectionHash: '#timeline-year-2024',
          titleHash: '#title-timeline-year-2024',
          displayName: '2024',
          yearKey: '2024',
          commissionPublicIds: ['44444444-4444-4444-8444-444444444444'],
          totalCommissions: 1,
        },
      ],
      archivedCharacterCount: 1,
      archivedCommissionCount: 1,
      totalPublicCommissions: 4,
      totalDatedCommissions: 3,
      openingPlateCandidates: ['11111111-1111-4111-8111-111111111111'],
      imagePriority: {
        character: {
          priorityPublicId: '11111111-1111-4111-8111-111111111111',
          eagerPublicId: '22222222-2222-4222-8222-222222222222',
        },
        timeline: {
          priorityPublicId: '11111111-1111-4111-8111-111111111111',
          eagerPublicId: '22222222-2222-4222-8222-222222222222',
        },
      },
    },
  }
}

export function createMinimalCatalog(catalogVersion = 'v1-minimal'): HomeDisplayCatalog {
  const full = createTestCatalog(catalogVersion)
  const first = {
    ...full.commissions[0]!,
    partNumber: null,
    description: '',
    links: { mainLinks: [], designLink: null, hasPublishedLinks: false },
    image: null,
  }
  return {
    schemaVersion: HOME_DISPLAY_CATALOG_SCHEMA_VERSION,
    catalogVersion,
    openingPlatePublicIds: [],
    openingPlatePublicId: null,
    commissions: [first],
    projection: {
      activeCharacterSections: [
        {
          ...full.projection.activeCharacterSections[0]!,
          commissionPublicIds: [first.publicId],
          totalCommissions: 1,
        },
      ],
      archivedCharacterSections: [],
      timelineSections: [
        {
          ...full.projection.timelineSections[0]!,
          commissionPublicIds: [first.publicId],
          totalCommissions: 1,
        },
      ],
      archivedCharacterCount: 0,
      archivedCommissionCount: 0,
      totalPublicCommissions: 1,
      totalDatedCommissions: 1,
      openingPlateCandidates: [first.publicId],
      imagePriority: {
        character: { priorityPublicId: first.publicId, eagerPublicId: null },
        timeline: { priorityPublicId: first.publicId, eagerPublicId: null },
      },
    },
  }
}
