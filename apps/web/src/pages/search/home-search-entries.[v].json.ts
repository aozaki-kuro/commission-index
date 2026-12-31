import type { APIRoute } from 'astro'
import { buildHomeSearchEntriesArtifact } from '@lib/pipeline/homeSearchEntries'

// Legacy v1 JSON array route preserved for stale `origin/master` tabs recovering via
// `/search/home-search-version.json` across rolling deploys.
export function getStaticPaths() {
  const { legacyVersion } = buildHomeSearchEntriesArtifact()
  return [
    {
      params: { v: legacyVersion },
    },
  ]
}

export const GET: APIRoute = ({ params }) => {
  const { legacyEntries, legacyVersion } = buildHomeSearchEntriesArtifact()
  if (params.v !== legacyVersion) {
    return new Response(null, { status: 404 })
  }

  return new Response(JSON.stringify(legacyEntries), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  })
}
