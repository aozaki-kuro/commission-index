import type { GeneratedSourceImageManifest } from '@commission-index/domain'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { syncSourceImages } from '../scripts/syncMissingSourceImages'

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
}))

const directories: string[] = []

function seedManifest(objectKey: string, bytes: string, relativePath = 'source-images/20240421.jpg') {
  const generatedRoot = mkdtempSync(path.join(tmpdir(), 'sync-images-test-'))
  directories.push(generatedRoot)
  const manifest: GeneratedSourceImageManifest = {
    meta: {
      schemaVersion: 3,
      source: 'remote-admin-fact-source',
      exportedAt: '2026-01-01T00:00:00Z',
      revision: 'r',
      databaseBinding: 'DB',
      imagesBucket: 'bucket',
    },
    files: [
      {
        commissionId: 1,
        commissionFileName: '20240421',
        objectKey,
        relativePath,
        mimeType: 'image/jpeg',
        byteSize: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    ],
    missing: [],
  }
  mkdirSync(path.join(generatedRoot, 'fact-source'), { recursive: true })
  writeFileSync(path.join(generatedRoot, 'fact-source/source-images-manifest.json'), JSON.stringify(manifest))
  return {
    generatedRoot,
    outputPath: path.resolve(generatedRoot, relativePath),
  }
}

function mockWrangler(handle: (args: string[], child: EventEmitter & { stderr: PassThrough }) => void) {
  vi.mocked(spawn).mockImplementation(((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    })
    queueMicrotask(() => handle(args, child))
    return child
  }) as unknown as typeof spawn)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('CLOUDFLARE_API_TOKEN', '')
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('source image sync', () => {
  it('writes valid downloads atomically and leaves nothing on hash/size mismatch', async () => {
    const ok = seedManifest('source-images/a.jpg', 'image')
    mockWrangler((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'image')
      child.emit('close', 0)
    })
    expect(await syncSourceImages({ generatedRoot: ok.generatedRoot, bucketName: 'bucket' })).toEqual({ failed: 0, stale: 1 })
    expect(readFileSync(ok.outputPath, 'utf8')).toBe('image')

    const bad = seedManifest('source-images/a.jpg', 'image')
    mockWrangler((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'other bytes')
      child.emit('close', 0)
    })
    expect(await syncSourceImages({ generatedRoot: bad.generatedRoot, bucketName: 'bucket' })).toEqual({ failed: 1, stale: 1 })
    expect(existsSync(bad.outputPath)).toBe(false)
  })

  it('retries transient failures (even with "404" in key) 3x and stops after 1 try on not-found', async () => {
    const transient = seedManifest('source-images/20240421-404.jpg', 'image')
    mockWrangler((args, child) => {
      child.stderr.write(`Downloading "${args[3]}" to "${args[args.indexOf('--file') + 1]}"\n✘ [ERROR] fetch failed: ECONNRESET`)
      child.emit('close', 1)
    })
    expect(await syncSourceImages({ generatedRoot: transient.generatedRoot, bucketName: 'bucket' })).toEqual({ failed: 1, stale: 1 })
    expect(spawn).toHaveBeenCalledTimes(3)

    vi.clearAllMocks()
    const missing = seedManifest('source-images/gone.jpg', 'image')
    mockWrangler((_args, child) => {
      child.stderr.write('✘ [ERROR] The specified key does not exist.')
      child.emit('close', 1)
    })
    expect(await syncSourceImages({ generatedRoot: missing.generatedRoot, bucketName: 'bucket' })).toEqual({ failed: 1, stale: 1 })
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('rejects manifest relativePath traversal outside generatedRoot before spawning', async () => {
    const { generatedRoot, outputPath } = seedManifest('source-images/escape.jpg', 'image', '../escape.jpg')
    await expect(syncSourceImages({ generatedRoot, bucketName: 'bucket' })).rejects.toThrow(/escapes/i)
    expect(spawn).not.toHaveBeenCalled()
    expect(existsSync(outputPath)).toBe(false)
  })
})
