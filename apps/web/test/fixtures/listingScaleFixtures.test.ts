import { buildCommissionTimeline } from '@commission-index/domain'
import { validateGeneratedFactSourceSnapshot } from '@data/generatedFactSource'
import { buildCharacterSectionIds, buildCommissionEntryAnchorIds } from '@lib/characters/nav'
import { describe, expect, it } from 'vitest'
import {
  createAnchorMatrixFixture,
  createBaseline147Fixture,
  createListingScaleFixturePreset,
  createScale400Fixture,
  createScale1000Fixture,
} from './listingScaleFixtures'

describe('listingScaleFixtures', () => {
  it('covers all 7 anchor formats, undated works, empty groups, and Hidden isolation', () => {
    const fixture = createAnchorMatrixFixture()
    expect(() => validateGeneratedFactSourceSnapshot(fixture.content, fixture.manifest)).not.toThrow()

    const { anchors, content, hiddenSentinels } = fixture
    const sectionIds = buildCharacterSectionIds(content.characters)
    const entryAnchors = buildCommissionEntryAnchorIds(content.characters)

    // 1. #<sectionId> (ASCII slug, CJK fallback, colliding slug fallback, empty active, archived)
    expect(anchors.characterSectionHashes.ascii).toBe('#lumi-verde')
    expect(anchors.characterSectionHashes.cjkFallback).toBe('#character-4')
    expect(anchors.characterSectionHashes.slugCollisionFallback).toBe('#character-5')
    expect(anchors.characterSectionHashes.emptyActive).toBe('#pending-horizon')
    expect(anchors.characterSectionHashes.archived).toBe('#orion-vale')
    expect(sectionIds.get('白雪')).toBe('character-4')
    expect(sectionIds.get('Lumi_Verde')).toBe('character-5')

    // 2. #title-<sectionId>
    expect(anchors.characterTitleHashes.ascii).toBe('#title-lumi-verde')
    expect(anchors.characterTitleHashes.cjkFallback).toBe('#title-character-4')
    expect(anchors.characterTitleHashes.archived).toBe('#title-orion-vale')

    // 3. #<sectionId>-<shortHash> including extended >7-char collision & unaffected-by-hidden prefix
    expect(anchors.entryShortHashes.extendedCollisionA).toBe('#lumi-verde-deadbee0')
    expect(anchors.entryShortHashes.extendedCollisionB).toBe('#lumi-verde-deadbee1')
    expect(anchors.entryShortHashes.unaffectedByHiddenPrefix).toBe('#lumi-verde-cafe123')
    expect(anchors.entryShortHashes.firstVisible).toMatch(/^#solo-first-[\da-f]{7}$/)
    expect(anchors.entryShortHashes.secondVisibleAcrossGroupBoundary).toMatch(/^#lumi-verde-[\da-f]{7}$/)

    // 4. #<sectionId>-commission-<uuid> (same slug & renamed character fallback)
    expect(anchors.legacyUuidHashes.sameSlug.hash).toBe(
      `#lumi-verde-commission-${anchors.legacyUuidHashes.sameSlug.publicId}`,
    )
    expect(anchors.legacyUuidHashes.renamedCharacterFallback.hash).toBe(
      `#legacy-renamed-lumi-commission-${anchors.legacyUuidHashes.renamedCharacterFallback.publicId}`,
    )
    expect(anchors.legacyUuidHashes.renamedCharacterFallback.oldSectionId).not.toBe(
      anchors.legacyUuidHashes.renamedCharacterFallback.currentSectionId,
    )

    // 5. #<sectionId>-YYYYMMDD same-day dedup (at least 6 extra same-day works across characters)
    expect(anchors.legacyDateHashes.sameDayHash).toBe('#lumi-verde-20240802')
    expect(anchors.legacyDateHashes.sameDayDuplicateAnchorIds).toHaveLength(2)
    expect(anchors.legacyDateHashes.totalExtraSameDayWorks).toBeGreaterThanOrEqual(6)

    // 6 & 7. #timeline-year-YYYY and #title-timeline-year-YYYY
    expect(anchors.timelineYearHashes.length).toBeGreaterThanOrEqual(4)
    expect(anchors.timelineYearHashes.every(hash => /^#timeline-year-\d{4}$/.test(hash))).toBe(true)
    expect(anchors.timelineYearTitleHashes).toEqual(
      anchors.timelineYearHashes.map(hash => `#title-${hash.slice(1)}`),
    )

    // Empty character groups (active & archived)
    const emptyActive = content.characters.filter(c => c.status === 'active' && c.commissions.length === 0)
    const emptyArchived = content.characters.filter(c => c.status === 'archived' && c.commissions.length === 0)
    expect(emptyActive.length).toBeGreaterThanOrEqual(1)
    expect(emptyArchived.length).toBeGreaterThanOrEqual(1)

    // Undated commissions excluded from timeline
    expect(fixture.expectedUndatedPublicCount).toBeGreaterThanOrEqual(2)
    expect(fixture.expectedDatedPublicCount).toBe(fixture.expectedPublicCount - fixture.expectedUndatedPublicCount)
    const publicMap = new Map(
      content.characters.map(c => [
        c.name,
        {
          Character: c.name,
          Commissions: c.commissions.filter(item => item.Hidden !== true),
        },
      ]),
    )
    const timelineTotal = buildCommissionTimeline(publicMap).groups.reduce(
      (sum, group) => sum + group.entries.length,
      0,
    )
    expect(timelineTotal).toBe(fixture.expectedDatedPublicCount)

    // Hidden isolation: hidden publicIds never receive public entry anchors
    expect(fixture.expectedHiddenCount).toBe(3)
    expect(hiddenSentinels.publicIds).toHaveLength(3)
    for (const hiddenPublicId of hiddenSentinels.publicIds) {
      expect(entryAnchors.has(hiddenPublicId)).toBe(false)
    }
    expect(entryAnchors.size).toBe(fixture.expectedPublicCount)
  })

  it('produces valid 147 / 400 / 1,000 scale presets matching exact public counts', () => {
    const baseline = createBaseline147Fixture()
    expect(baseline.expectedPublicCount).toBe(147)
    expect(baseline.expectedActivePublicCount).toBe(97)
    expect(baseline.expectedArchivedPublicCount).toBe(50)
    expect(baseline.expectedHiddenCount).toBe(3)
    expect(() => validateGeneratedFactSourceSnapshot(baseline.content, baseline.manifest)).not.toThrow()

    const scale400 = createScale400Fixture()
    expect(scale400.expectedPublicCount).toBe(400)
    expect(scale400.expectedHiddenCount).toBe(3)
    expect(() => validateGeneratedFactSourceSnapshot(scale400.content, scale400.manifest)).not.toThrow()

    const scale1000 = createScale1000Fixture('missing')
    expect(scale1000.expectedPublicCount).toBe(1000)
    expect(scale1000.manifest.files).toHaveLength(0)
    expect(scale1000.manifest.missing).toHaveLength(1003)
    expect(() => validateGeneratedFactSourceSnapshot(scale1000.content, scale1000.manifest)).not.toThrow()

    expect(createListingScaleFixturePreset(147).expectedPublicCount).toBe(147)
    expect(createListingScaleFixturePreset(400).expectedPublicCount).toBe(400)
    expect(createListingScaleFixturePreset(1000).expectedPublicCount).toBe(1000)
  })
})
