import type { APIRoute } from 'astro'
import { buildHomeSearchEntriesArtifact } from '@lib/pipeline/homeSearchEntries'

// Stale v2 HTML names a hashed `{ entries, characters }` search-index file that a deploy may have
// replaced; this unhashed, no-cache endpoint tells v2 clients the current version for their retry.
export const GET: APIRoute = () => {
  const { version } = buildHomeSearchEntriesArtifact()
  return new Response(JSON.stringify({ v: version }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  })
}
