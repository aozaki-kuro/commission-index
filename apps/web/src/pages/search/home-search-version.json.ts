import type { APIRoute } from 'astro'
import { buildHomeSearchEntriesArtifact } from '@lib/pipeline/homeSearchEntries'

// Stale `origin/master` HTML names a hashed v1 array search-index file that a deploy may have
// replaced; this unhashed, no-cache endpoint points legacy clients at the current v1 array file.
export const GET: APIRoute = () => {
  const { legacyVersion } = buildHomeSearchEntriesArtifact()
  return new Response(JSON.stringify({ v: legacyVersion }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  })
}
