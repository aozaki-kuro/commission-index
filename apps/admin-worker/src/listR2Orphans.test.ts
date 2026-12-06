import { describe, expect, it } from 'vitest'
import { parseReferencedObjectKeys, planOrphanCleanup } from '../scripts/listR2Orphans'

const now = new Date('2026-11-11T12:00:00Z')
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3600_000).toISOString()

describe('r2 orphan cleanup', () => {
  it('only deletes unreferenced objects >= 24h old with valid timestamps', () => {
    const plan = planOrphanCleanup({
      stored: [
        {
          key: 'source-images/live.jpg',
          size: 1,
          last_modified: hoursAgo(100),
        },
        {
          key: 'source-images/old-orphan.jpg',
          size: 1,
          last_modified: hoursAgo(25),
        },
        {
          key: 'source-images/fresh-upload.jpg',
          size: 1,
          last_modified: hoursAgo(1),
        },
        { key: 'source-images/no-timestamp.jpg', size: 1 },
        { key: 'source-images/bad-timestamp.jpg', size: 1, last_modified: 'yesterday-ish' },
        {
          key: 'source-images/future.jpg',
          size: 1,
          last_modified: hoursAgo(-48),
        },
      ],
      referenced: new Set(['source-images/live.jpg']),
      now,
    })

    expect(plan.orphans).toEqual([
      'source-images/bad-timestamp.jpg',
      'source-images/fresh-upload.jpg',
      'source-images/future.jpg',
      'source-images/no-timestamp.jpg',
      'source-images/old-orphan.jpg',
    ])
    expect(plan.deletable).toEqual(['source-images/old-orphan.jpg'])
  })

  it('refuses deletion when the D1 reference set is empty', () => {
    const plan = planOrphanCleanup({
      stored: [
        {
          key: 'source-images/a.jpg',
          size: 1,
          last_modified: hoursAgo(100),
        },
      ],
      referenced: new Set(),
      now,
    })
    expect(plan.orphans).toEqual(['source-images/a.jpg'])
    expect(plan.deletable).toEqual([])
    expect(plan.refusal).toMatch(/no D1 references/)
  })

  it('parses valid wrangler --json reference payloads and rejects malformed shapes', () => {
    expect(parseReferencedObjectKeys([
      {
        results: [
          { objectKey: 'a' },
          { objectKey: 'b' },
        ],
      },
    ])).toEqual(new Set(['a', 'b']))
    for (const payload of [
      { results: [] },
      [],
      [{}],
      [
        {
          results: [
            { object_key: 'a' },
          ],
        },
      ],
    ]) {
      expect(() => parseReferencedObjectKeys(payload)).toThrow('Unexpected D1 payload shape')
    }
  })
})
