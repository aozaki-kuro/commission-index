import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadR2Object } from '../scripts/lib/wrangler'

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
  spawnSync: vi.fn(),
}))

const temporaryDirectories: string[] = []
function createOutputPath(fileName = 'image.png') {
  const directory = mkdtempSync(path.join(tmpdir(), 'wrangler-r2-test-'))
  temporaryDirectories.push(directory)
  return path.join(directory, fileName)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('CLOUDFLARE_API_TOKEN', '')
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '')
})

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('downloadR2Object', () => {
  it('uses Cloudflare R2 REST API directly when token and account id are set, encoding key segments', async () => {
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'secret-token')
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct-123')
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const outputPath = createOutputPath()
    const result = await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/folder with spaces/file#1.png',
      outputPath,
      wranglerConfigPath: '/tmp/wrangler.jsonc',
    })

    expect(result).toEqual({ message: '', missing: false, ok: true })
    expect(spawn).not.toHaveBeenCalled()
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
    expect(spawn).not.toHaveBeenCalled()
  })

  it('retries REST API failures up to 3 times on HTTP 500 or network error and cleans up outputPath', async () => {
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'secret-token')
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct-123')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('server error', { status: 500 }))
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
    vi.stubGlobal('fetch', fetchMock)

    const outputPath = createOutputPath()
    writeFileSync(outputPath, 'partial')
    const onFailedAttempt = vi.fn()

    const result = await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/flaky.png',
      outputPath,
      wranglerConfigPath: '/tmp/wrangler.jsonc',
      onFailedAttempt,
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
    expect(spawn).not.toHaveBeenCalled()
  })

  it('falls back to Wrangler CLI when Cloudflare REST credentials are absent', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const outputPath = createOutputPath()

    vi.mocked(spawn).mockImplementation(((_command: string, args: string[]) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      })
      queueMicrotask(() => {
        writeFileSync(args[args.indexOf('--file') + 1]!, 'from-wrangler')
        child.emit('close', 0)
      })
      return child
    }) as unknown as typeof spawn)

    const result = await downloadR2Object({
      bucketName: 'my-bucket',
      objectKey: 'source-images/fallback.png',
      outputPath,
      wranglerConfigPath: '/tmp/wrangler.jsonc',
    })

    expect(result).toEqual({ message: '', missing: false, ok: true })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(readFileSync(outputPath, 'utf8')).toBe('from-wrangler')
  })
})
