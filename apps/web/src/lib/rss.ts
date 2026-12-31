import type { CommissionWithCharacter } from '@lib/commissions/index'
import { SiteMeta } from '@config/siteMeta'
import { getPublicCharacterRecords } from '@data/commissionData'
import {
  getCommissionEntryAnchorId,
  getCommissionEntryAnchorIdByCharacterId,
} from '@lib/characters/nav'
import {
  collectUniqueCommissions,
  flattenCharacterRecords,
} from '@lib/commissions/index'
import { formatCommissionDate, parseIsoDate } from '@lib/date/format'

const SITE_TITLE = 'Crystallize\'s Commission Index'
const SITE_URL = SiteMeta.canonicalUrl

export interface RssItem {
  title: string
  link: string
  guid: string
  pubDate: string | null
  creator: string
  description: string
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&apos;')
}

export function buildRssItem(commission: CommissionWithCharacter): RssItem {
  const creator = commission.creatorName?.trim() || 'Anon'
  const dateObj = parseIsoDate(commission.commissionDate)
  const pubDate = dateObj?.toUTCString() ?? null
  const formatted = dateObj
    ? formatCommissionDate(commission.commissionDate)
    : null
  const anchorId = commission.characterId !== undefined
    ? getCommissionEntryAnchorIdByCharacterId(commission.characterId, commission.publicId, commission.character)
    : getCommissionEntryAnchorId(commission.character, commission.publicId)
  const link = `${SITE_URL}/#${encodeURIComponent(anchorId)}`
  const dateText = formatted
    ? `, published on ${formatted}`
    : ''
  // Split any `]]>` so creator-supplied text cannot terminate the CDATA section early.
  const cdataSafe = `Artist: ${creator}${dateText}`.replaceAll(']]>', ']]]]><![CDATA[>')
  const description = `<![CDATA[${cdataSafe}]]>`

  return {
    title: commission.character,
    link,
    guid: `commission-${commission.publicId}`,
    pubDate,
    creator,
    description,
  }
}

export function renderRssFeed(rssItems: RssItem[]): string {
  const items = rssItems
    .map(
      item =>
        `\n    <item>\n      <title>${escapeXml(item.title)}</title>\n      <link>${escapeXml(item.link)}</link>\n      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>${item.pubDate
          ? `\n      <pubDate>${escapeXml(item.pubDate)}</pubDate>`
          : ''}\n      <dc:creator>${escapeXml(item.creator)}</dc:creator>\n      <description>${item.description}</description>\n    </item>`,
    )
    .join('')

  // Newest item date instead of the wall clock keeps the feed byte-identical across rebuilds of the same data.
  const newest = rssItems
    .map(item => (item.pubDate
      ? Date.parse(item.pubDate)
      : Number.NaN))
    .filter(time => !Number.isNaN(time))
    .reduce<number | null>((max, time) => (max === null || time > max
      ? time
      : max), null)
  const lastBuildDate = newest === null
    ? ''
    : `\n    <lastBuildDate>${new Date(newest).toUTCString()}</lastBuildDate>`

  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">\n  <channel>\n    <title>${escapeXml(SITE_TITLE)}</title>\n    <link>${escapeXml(SITE_URL)}</link>\n    <atom:link href="${escapeXml(`${SITE_URL}/rss.xml`)}" rel="self" type="application/rss+xml" />\n    <description>Feed from Crystallize</description>\n    <language>en-US</language>\n    <ttl>60</ttl>${lastBuildDate}${items}\n  </channel>\n</rss>`
}

export function generateRssFeed(): string {
  const flattened = flattenCharacterRecords(getPublicCharacterRecords())
  const sorted = collectUniqueCommissions(flattened)
  return renderRssFeed(sorted.map(buildRssItem))
}
