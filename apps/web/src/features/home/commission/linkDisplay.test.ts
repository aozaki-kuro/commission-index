import { describe, expect, it } from 'vitest'
import { selectDisplayLinks } from './linkDisplay'

describe('linkDisplay', () => {
  it('orders links by platform priority and numbers duplicate hosts', () => {
    expect(selectDisplayLinks({
      links: [
        'https://www.pixiv.net/artworks/1',
        'https://x.com/user/status/1',
        'https://twitter.com/user/status/2',
        'https://www.other.example/work/1',
      ],
    })).toEqual({
      designLink: null,
      mainLinks: [
        { type: 'Twitter 1', url: 'https://x.com/user/status/1' },
        { type: 'Twitter 2', url: 'https://twitter.com/user/status/2' },
        { type: 'Pixiv', url: 'https://www.pixiv.net/artworks/1' },
      ],
    })
  })

  it('caps mainLinks to 2 when a valid design link is present', () => {
    expect(selectDisplayLinks({
      designLink: 'https://example.com/design',
      links: ['https://x.com/a', 'https://www.pixiv.net/artworks/1', 'https://www.fantia.jp/posts/1'],
    })).toEqual({
      designLink: 'https://example.com/design',
      mainLinks: [
        { type: 'Twitter', url: 'https://x.com/a' },
        { type: 'Pixiv', url: 'https://www.pixiv.net/artworks/1' },
      ],
    })
  })

  it('drops non-http(s) links and design free text', () => {
    expect(selectDisplayLinks({
      designLink: 'Skeb outfit sheet (not a URL)',
      links: ['javascript:alert(1)', '/relative/path', 'mailto:test@example.com'],
    })).toEqual({ designLink: null, mainLinks: [] })
  })
})
