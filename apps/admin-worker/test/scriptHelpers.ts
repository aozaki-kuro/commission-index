import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { onTestFinished, vi } from 'vitest'
import { childProcessRunner } from '../scripts/lib/wrangler'

export function createTempDir(prefix: string) {
  const directory = mkdtempSync(path.join(tmpdir(), prefix))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

export function stubNoRestR2Env() {
  vi.stubEnv('CLOUDFLARE_API_TOKEN', '')
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '')
}

export function mockWranglerSpawn(
  handle: (args: string[], child: EventEmitter & { stderr: PassThrough }) => void,
) {
  return vi.spyOn(childProcessRunner, 'spawn').mockReset().mockImplementation(((_command: string, args: readonly string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    })
    queueMicrotask(() => handle([...args], child))
    return child as unknown as ChildProcess
  }) as unknown as typeof childProcessRunner.spawn)
}

export function spyOnWranglerSpawn() {
  return vi.spyOn(childProcessRunner, 'spawn')
}

export function spyOnWranglerSpawnSync() {
  return vi.spyOn(childProcessRunner, 'spawnSync')
}
