import { describe, expect, it } from 'vitest'
import { hasDisplayableLinks, selectDisplayLinks } from './linkDisplay'

describe('linkDisplay', () => {
  it('orders links by platform priority and numbers duplicate hosts', () => {
    const result = selectDisplayLinks({
      links: [
        'https://www.pixiv.net/artworks/1',
        'https://x.com/user/status/1',
        'https://twitter.com/user/status/2',
        'https://www.other.example/work/1',
      ],
    })

    expect(result).toEqual({
      hasDesign: false,
      designLink: null,
      mainLinks: [
        { type: 'Twitter 1', url: 'https://x.com/user/status/1' },
        { type: 'Twitter 2', url: 'https://twitter.com/user/status/2' },
        { type: 'Pixiv', url: 'https://www.pixiv.net/artworks/1' },
      ],
    })
  })

  it('caps mainLinks to 2 when a valid design link is present', () => {
    const result = selectDisplayLinks({
      designLink: 'https://example.com/design',
      links: [
        'https://x.com/a',
        'https://www.pixiv.net/artworks/1',
        'https://www.fantia.jp/posts/1',
      ],
    })

    expect(result.hasDesign).toBe(true)
    expect(result.designLink).toBe('https://example.com/design')
    expect(result.mainLinks).toEqual([
      { type: 'Twitter', url: 'https://x.com/a' },
      { type: 'Pixiv', url: 'https://www.pixiv.net/artworks/1' },
    ])
  })

  it('drops non-http(s) links and design free text', () => {
    const invalid = {
      designLink: 'Skeb outfit sheet (not a URL)',
      links: ['javascript:alert(1)', '/relative/path', 'mailto:test@example.com'],
    }
    expect(selectDisplayLinks(invalid)).toEqual({
      hasDesign: false,
      designLink: null,
      mainLinks: [],
    })
    expect(hasDisplayableLinks(invalid)).toBe(false)
    expect(hasDisplayableLinks({
      links: ['https://example.com/post'],
    })).toBe(true)
  })
})
