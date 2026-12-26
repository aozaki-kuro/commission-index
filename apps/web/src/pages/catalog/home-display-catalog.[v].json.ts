import type { APIRoute } from 'astro'
import { buildHomeDisplayCatalogArtifact } from '@lib/pipeline/homeDisplayCatalog'

export async function getStaticPaths() {
  const { catalogVersion } = await buildHomeDisplayCatalogArtifact()
  return [
    {
      params: { v: catalogVersion },
    },
  ]
}

export const GET: APIRoute = async ({ params }) => {
  const { serialized, catalogVersion } = await buildHomeDisplayCatalogArtifact()
  if (params.v !== catalogVersion) {
    return new Response(null, { status: 404 })
  }

  return new Response(serialized, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  })
}
