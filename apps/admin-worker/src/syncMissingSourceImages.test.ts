import type { GeneratedSourceImageManifest } from '@commission-index/domain'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { GENERATED_FACT_SOURCE_SCHEMA_VERSION } from '@commission-index/domain'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { syncSourceImages } from '../scripts/syncMissingSourceImages'
import { createTempDir, mockWranglerSpawn, spyOnWranglerSpawn, stubNoRestR2Env } from '../test/scriptHelpers'

function seedManifest(objectKey: string, bytes: string, relativePath = 'source-images/20240421.jpg') {
  const generatedRoot = createTempDir('sync-images-test-')
  const manifest: GeneratedSourceImageManifest = {
    meta: {
      schemaVersion: GENERATED_FACT_SOURCE_SCHEMA_VERSION,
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

beforeEach(() => {
  stubNoRestR2Env()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('source image sync', () => {
  it('writes valid downloads atomically and leaves nothing on hash/size mismatch', async () => {
    const ok = seedManifest('source-images/a.jpg', 'image')
    mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'image')
      child.emit('close', 0)
    })
    expect(await syncSourceImages({ generatedRoot: ok.generatedRoot, bucketName: 'bucket' })).toEqual({ failed: 0, stale: 1 })
    expect(readFileSync(ok.outputPath, 'utf8')).toBe('image')

    const bad = seedManifest('source-images/a.jpg', 'image')
    mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'other bytes')
      child.emit('close', 0)
    })
    expect(await syncSourceImages({ generatedRoot: bad.generatedRoot, bucketName: 'bucket' })).toEqual({ failed: 1, stale: 1 })
    expect(existsSync(bad.outputPath)).toBe(false)
  })

  it('rejects manifest relativePath traversal outside generatedRoot before spawning', async () => {
    const spawnSpy = spyOnWranglerSpawn()
    const { generatedRoot, outputPath } = seedManifest('source-images/escape.jpg', 'image', '../escape.jpg')
    await expect(syncSourceImages({ generatedRoot, bucketName: 'bucket' })).rejects.toThrow(/escapes/i)
    expect(spawnSpy).not.toHaveBeenCalled()
    expect(existsSync(outputPath)).toBe(false)
  })
})
