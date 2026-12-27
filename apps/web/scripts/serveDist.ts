import type { Server } from 'node:http'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { matchHeadersForPath, parseCloudflareHeaders } from './verifyDistInvariants'

export interface DistStaticServerOptions {
  distDir: string
  headersPath?: string
  host?: string
  port?: number
}

const MIME_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
}

function getMimeType(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

async function statOrNull(filePath: string) {
  try {
    return await fs.stat(filePath)
  }
  catch {
    return null
  }
}

/**
 * Lightweight static HTTP server for `apps/web/dist` that mirrors Cloudflare Pages `_headers` rules,
 * `html_handling: "auto-trailing-slash"`, and `not_found_handling: "404-page"` (returning 404 for `/admin` and `/api/admin/*`).
 */
export async function createDistStaticServer(options: DistStaticServerOptions): Promise<{
  server: Server
  url: string
  close: () => Promise<void>
}> {
  const distDir = path.resolve(options.distDir)
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 4175
  const headersFile = options.headersPath
    ? path.resolve(options.headersPath)
    : path.join(distDir, '_headers')

  const rawHeaders = await fs.readFile(headersFile, 'utf8').catch(() => '')
  const headerRules = parseCloudflareHeaders(rawHeaders)
  const notFoundPagePath = path.join(distDir, '404.html')

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method?.toUpperCase() ?? 'GET'
      if (method !== 'GET' && method !== 'HEAD') {
        res.statusCode = 405
        res.end('Method Not Allowed')
        return
      }

      const requestUrl = new URL(req.url ?? '/', `http://${host}:${port}`)
      let decodedPathname: string
      try {
        decodedPathname = decodeURIComponent(requestUrl.pathname)
      }
      catch {
        res.statusCode = 400
        res.end('Bad Request')
        return
      }

      const normalizedPath = path.posix.normalize(decodedPathname)
      if (!normalizedPath.startsWith('/') || normalizedPath.includes('..')) {
        res.statusCode = 403
        res.end('Forbidden')
        return
      }

      // Mirror production static-only isolation: /admin and /api/admin/* always return 404.
      const isForbiddenAdminRoute = normalizedPath === '/admin'
        || normalizedPath.startsWith('/admin/')
        || normalizedPath === '/api/admin'
        || normalizedPath.startsWith('/api/admin/')

      let targetFile: string | null = null
      const effectivePath = normalizedPath

      if (!isForbiddenAdminRoute) {
        const candidate = path.resolve(distDir, normalizedPath.slice(1))
        if (candidate === distDir || candidate.startsWith(`${distDir}${path.sep}`)) {
          const stat = await statOrNull(candidate)
          if (stat?.isDirectory()) {
            if (!normalizedPath.endsWith('/')) {
              const redirectTarget = `${normalizedPath}/${requestUrl.search}`
              res.statusCode = 308
              res.setHeader('Location', redirectTarget)
              res.end()
              return
            }
            const indexPath = path.join(candidate, 'index.html')
            if ((await statOrNull(indexPath))?.isFile()) {
              targetFile = indexPath
            }
          }
          else if (stat?.isFile()) {
            targetFile = candidate
          }
        }
      }

      const matchedHeaders = matchHeadersForPath(headerRules, effectivePath)
      for (const [name, value] of Object.entries(matchedHeaders)) {
        res.setHeader(name, value)
      }

      if (!targetFile) {
        res.statusCode = 404
        const notFoundStat = await statOrNull(notFoundPagePath)
        if (notFoundStat?.isFile()) {
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          const body = await fs.readFile(notFoundPagePath)
          res.end(method === 'HEAD'
            ? undefined
            : body)
        }
        else {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(method === 'HEAD'
            ? undefined
            : 'Not Found')
        }
        return
      }

      if (!res.hasHeader('Content-Type')) {
        res.setHeader('Content-Type', getMimeType(targetFile))
      }

      const body = await fs.readFile(targetFile)
      res.statusCode = 200
      res.setHeader('Content-Length', String(body.byteLength))
      res.end(method === 'HEAD'
        ? undefined
        : body)
    }
    catch (error) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end(error instanceof Error
        ? error.message
        : String(error))
    }
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address()
  const actualPort = typeof address === 'object' && address
    ? address.port
    : port
  const url = `http://${host}:${actualPort}`

  return {
    server,
    url,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => (error
        ? reject(error)
        : resolve()))
    }),
  }
}

async function runCli() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url))
  const webRoot = path.resolve(scriptDir, '..')
  let distDir = process.env.WEB_DIST_DIR
    ? path.resolve(process.env.WEB_DIST_DIR)
    : path.join(webRoot, 'dist')
  let host = '127.0.0.1'
  let port = Number(process.env.WEB_DIST_PORT ?? 4175)

  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dir' && argv[i + 1]) {
      distDir = path.resolve(argv[++i]!)
    }
    else if (arg === '--host' && argv[i + 1]) {
      host = argv[++i]!
    }
    else if (arg === '--port' && argv[i + 1]) {
      port = Number(argv[++i]!)
    }
  }

  const stat = await statOrNull(distDir)
  if (!stat?.isDirectory()) {
    process.stderr.write(`Dist directory not found at ${distDir}. Run \`pnpm -C apps/web run build\` first.\n`)
    process.exit(1)
  }

  const { url, close } = await createDistStaticServer({ distDir, host, port })
  process.stdout.write(`Serving ${distDir} at ${url}\n`)

  const shutdown = () => {
    close()
      .catch(() => {})
      .finally(() => process.exit(0))
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

const isMainModule = process.argv[1]
  ? path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
  : false

if (isMainModule) {
  runCli().catch((error) => {
    process.stderr.write(`${error instanceof Error
      ? error.stack ?? error.message
      : String(error)}\n`)
    process.exitCode = 1
  })
}
