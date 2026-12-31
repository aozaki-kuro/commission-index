import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadR2Object } from '../scripts/lib/wrangler'
import { createTempDir, mockWranglerSpawn, spyOnWranglerSpawn, stubNoRestR2Env } from '../test/scriptHelpers'

function createOutputPath(fileName = 'image.png') {
  return path.join(createTempDir('wrangler-r2-test-'), fileName)
}

beforeEach(() => {
  stubNoRestR2Env()
})

describe('downloadR2Object', () => {
  it('uses Cloudflare R2 REST API directly when token and account id are set, encoding key segments', async () => {
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'secret-token')
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct-123')
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const spawnSpy = spyOnWranglerSpawn()

    const outputPath = createOutputPath()
    const result = await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/folder with spaces/file#1.png',
      outputPath,
      wranglerConfigPath: '/tmp/wrangler.jsonc',
    })

    expect(result).toEqual({
      byteSize: 4,
      message: '',
      missing: false,
      ok: true,
      sha256: '9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a',
    })
    expect(spawnSpy).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/accounts/acct-123/r2/buckets/my-bucket/objects/source-images/folder%20with%20spaces/file%231.png',
      expect.objectContaining({
        headers: { Authorization: 'Bearer secret-token' },
      }),
    )
    expect([
      ...readFileSync(outputPath),
    ]).toEqual([1, 2, 3, 4])
  })

  it('returns missing immediately on REST API HTTP 404 without retrying', async () => {
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'secret-token')
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct-123')
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)
    const spawnSpy = spyOnWranglerSpawn()

    const outputPath = createOutputPath()
    writeFileSync(outputPath, 'stale')
    const onFailedAttempt = vi.fn()

    const result = await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/missing.png',
      outputPath,
      wranglerConfigPath: '/tmp/wrangler.jsonc',
      onFailedAttempt,
    })

    expect(result).toEqual({ message: 'R2 object not found (HTTP 404).', missing: true, ok: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(onFailedAttempt).not.toHaveBeenCalled()
    expect(existsSync(outputPath)).toBe(false)
    expect(spawnSpy).not.toHaveBeenCalled()
  })

  it('retries REST API failures up to 3 times on HTTP 500 or network error and cleans up outputPath', async () => {
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'secret-token')
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct-123')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('server error', { status: 500 }))
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
    vi.stubGlobal('fetch', fetchMock)
    const spawnSpy = spyOnWranglerSpawn()

    const outputPath = createOutputPath()
    writeFileSync(outputPath, 'partial')
    const onFailedAttempt = vi.fn()

    const result = await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/flaky.png',
      outputPath,
      wranglerConfigPath: '/tmp/wrangler.jsonc',
      onFailedAttempt,
      retryDelayMs: 0,
    })

    expect(result).toEqual({
      message: 'R2 download failed with HTTP 502.',
      missing: false,
      ok: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(onFailedAttempt).toHaveBeenCalledTimes(3)
    expect(onFailedAttempt).toHaveBeenNthCalledWith(1, 1, 3, 'R2 download failed with HTTP 500.')
    expect(onFailedAttempt).toHaveBeenNthCalledWith(2, 2, 3, 'network timeout')
    expect(onFailedAttempt).toHaveBeenNthCalledWith(3, 3, 3, 'R2 download failed with HTTP 502.')
    expect(existsSync(outputPath)).toBe(false)
    expect(spawnSpy).not.toHaveBeenCalled()
  })

  it('falls back to Wrangler CLI, retries transient 404-in-key errors 3x, and stops on not-found wording', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const outputPath = createOutputPath()

    const okSpawn = mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'from-wrangler')
      child.emit('close', 0)
    })
    expect(await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/fallback.png',
      outputPath,
      wranglerConfigPath: '/tmp/wrangler.jsonc',
    })).toEqual({ message: '', missing: false, ok: true })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(okSpawn).toHaveBeenCalledTimes(1)
    expect(readFileSync(outputPath, 'utf8')).toBe('from-wrangler')

    // Echoed key/path containing "404" must not trigger missing-object classification.
    const transientSpawn = mockWranglerSpawn((args, child) => {
      child.stderr.write(`Downloading "${args[3]}" to "${args[args.indexOf('--file') + 1]}"\n✘ [ERROR] fetch failed: ECONNRESET`)
      child.emit('close', 1)
    })
    const transientResult = await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/20240421-404.jpg',
      outputPath: createOutputPath('20240421-404.jpg'),
      wranglerConfigPath: '/tmp/wrangler.jsonc',
    })
    expect(transientResult).toMatchObject({ ok: false, missing: false })
    expect(transientSpawn).toHaveBeenCalledTimes(3)

    // Wrangler missing-object wording stops immediately after 1 attempt.
    const missingSpawn = mockWranglerSpawn((_args, child) => {
      child.stderr.write('✘ [ERROR] The specified key does not exist.')
      child.emit('close', 1)
    })
    const missingResult = await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/gone.jpg',
      outputPath: createOutputPath('gone.jpg'),
      wranglerConfigPath: '/tmp/wrangler.jsonc',
    })
    expect(missingResult).toMatchObject({ ok: false, missing: true })
    expect(missingSpawn).toHaveBeenCalledTimes(1)
  })
})
