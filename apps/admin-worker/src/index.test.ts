import type { Env } from './index'
import { describe, expect, it, vi } from 'vitest'
import worker from './index'

const assets = {
  fetch: vi.fn(async () => new Response('asset')),
}
const env = { ASSETS: assets } as unknown as Env
const devEnv = { ...env, ALLOW_LOCAL_ORIGINS: '1' }
const ctx = {
  waitUntil: () => {},
}
const api = 'https://admin.example.com/api/admin'

function send(url: string, init: RequestInit = {}, workerEnv = env) {
  return worker.fetch(new Request(url, init), workerEnv, ctx)
}

describe('admin worker entry', () => {
  it('enforces CSRF Origin checks on writes while honoring ALLOW_LOCAL_ORIGINS', async () => {
    for (const [origin, workerEnv] of [
      ['https://evil.example', env],
      ['http://localhost:4174', env],
      ['null', env],
      ['https://evil.example', devEnv],
    ] as Array<[string, Env]>) {
      const rejected = await send(`${api}/rebuild`, {
        method: 'POST',
        headers: { Origin: origin },
      }, workerEnv)
      expect(rejected.status).toBe(403)
      expect(rejected.headers.get('Access-Control-Allow-Origin')).toBeNull()
    }

    for (const [origin, workerEnv] of [
      ['https://admin.example.com', env],
      ['http://localhost:4174', devEnv],
      ['http://127.0.0.1:4174', devEnv],
      [null, env],
    ] as Array<[string | null, Env]>) {
      const allowed = await send(`${api}/suggestion`, {
        method: 'POST',
        headers: origin
          ? { Origin: origin }
          : {},
        body: '{"featuredKeywords":[]}',
      }, workerEnv)
      expect(allowed.status).not.toBe(403)
    }
  })

  it('scopes GET CORS headers to allowed origins and wraps malformed JSON as 400 with CORS', async () => {
    const evilGet = await send(`${api}/health`, {
      headers: { Origin: 'https://evil.example' },
    })
    expect(evilGet.status).toBe(200)
    expect(evilGet.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const localProdGet = await send(`${api}/health`, {
      headers: { Origin: 'http://localhost:4174' },
    })
    expect(localProdGet.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const localDevGet = await send(`${api}/health`, {
      headers: { Origin: 'http://localhost:4174' },
    }, devEnv)
    expect(localDevGet.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:4174')

    const malformed = await send(`${api}/characters`, {
      method: 'POST',
      headers: { 'Origin': 'http://localhost:4174', 'Content-Type': 'application/json' },
      body: '{not json',
    }, devEnv)
    expect(malformed.status).toBe(400)
    expect(await malformed.json()).toMatchObject({ status: 'error' })
    expect(malformed.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:4174')
  })

  it('sets X-Content-Type-Options: nosniff on every API response status', async () => {
    const throwingEnv = {
      ...env,
      DB: {
        prepare() { throw new Error('boom') },
      },
    } as unknown as Env
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const responses = [
      await send(`${api}/health`),
      await send(`${api}/health`, {
        headers: { Origin: 'https://admin.example.com' },
      }),
      await send(`${api}/characters`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://admin.example.com' },
      }),
      await send(`${api}/rebuild`, {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
      }),
      await send(`${api}/characters`, { method: 'POST', body: '{not json' }, devEnv),
      await send(`${api}/unknown`),
      await send(`${api}/bootstrap`, {}, throwingEnv),
    ]
    expect(responses.map(r => r.status)).toEqual([200, 200, 204, 403, 400, 404, 500])
    for (const response of responses) expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })
})
