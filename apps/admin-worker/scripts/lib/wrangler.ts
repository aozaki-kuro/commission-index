import type { SpawnSyncReturns } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

interface WranglerResult {
  status: number | null
  stdout: string
  stderr: string
}

export const adminWorkerRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const CLOUDFLARE_API_BASE = 'https://api.cloudflare.com/client/v4'

// Object indirection lets tests spy on spawn/spawnSync cleanly under Vitest `isolate: false`
// without module-level `vi.mock('node:child_process')` collisions across script suites.
export const childProcessRunner = {
  spawn,
  spawnSync,
}

const repoRoot = path.resolve(adminWorkerRoot, '../..')
const localWranglerBinPath = path.resolve(repoRoot, 'node_modules/.bin/wrangler')
const localWranglerCmdBinPath = path.resolve(repoRoot, 'node_modules/.bin/wrangler.cmd')
const missingObjectPattern = /NoSuchKey|The specified key does not exist|not found/i
const maxDownloadAttempts = 3
const downloadFileWaitAttempts = 5
const downloadFileWaitMilliseconds = 50
const restDownloadTimeoutMs = 30_000
const defaultRestRetryDelayMs = 200

export function resolveWranglerConfigPath() {
  const configured = process.env.FACT_SOURCE_WRANGLER_CONFIG?.trim()
  return path.resolve(
    adminWorkerRoot,
    configured && configured.length > 0
      ? configured
      : './wrangler.jsonc',
  )
}

export function resolveDefaultDatabaseBinding() {
  return process.env.FACT_SOURCE_DB_BINDING?.trim()
    || process.env.ADMIN_WORKER_DB_BINDING?.trim()
    || 'DB'
}

export function resolveDefaultBucketName() {
  return process.env.FACT_SOURCE_IMAGES_BUCKET?.trim()
    || process.env.ADMIN_WORKER_IMAGES_BUCKET?.trim()
    || 'commission-index-images'
}

export function buildRemoteD1ExecuteArgs({
  command,
  databaseBinding,
  usePreview,
  wranglerConfigPath,
}: {
  command: string
  databaseBinding: string
  usePreview: boolean
  wranglerConfigPath: string
}) {
  return [
    'd1',
    'execute',
    databaseBinding,
    '--config',
    wranglerConfigPath,
    '--json',
    ...(usePreview
      ? ['--preview']
      : []),
    '--remote',
    '--command',
    command,
  ]
}

export function encodeObjectKey(key: string) {
  // Keys keep their slashes as path separators; each segment is escaped on its own.
  return key.split('/').map(segment => encodeURIComponent(segment)).join('/')
}

export function hashFile(filePath: string) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

// Call the repo-local binary: runner wrappers have broken `d1 execute --command` argument parsing before.
function getWranglerCommand() {
  return existsSync(localWranglerBinPath)
    ? localWranglerBinPath
    : (existsSync(localWranglerCmdBinPath)
        ? localWranglerCmdBinPath
        : 'wrangler')
}

function runWrangler(args: string[]): SpawnSyncReturns<string> {
  return childProcessRunner.spawnSync(getWranglerCommand(), args, {
    cwd: adminWorkerRoot,
    encoding: 'utf8',
    env: { ...process.env, CI: 'true' },
    // The whole D1 snapshot arrives on stdout as one JSON row; the 1 MiB default would truncate it.
    maxBuffer: 64 * 1024 * 1024,
  })
}

// `result.error` carries spawn failures and a maxBuffer overflow, where `status` alone can look like a plain failure.
export function runWranglerOrThrow(args: string[], label: string): string {
  const result = runWrangler(args)
  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `Failed to ${label}.`)
  }

  return result.stdout
}

function runWranglerAsync(args: string[]) {
  return new Promise<WranglerResult>((resolve, reject) => {
    const child = childProcessRunner.spawn(getWranglerCommand(), args, {
      cwd: adminWorkerRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CI: 'true' },
    })

    let stdout = ''
    let stderr = ''

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr?.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', reject)
    child.on('close', (status) => {
      resolve({ status, stdout, stderr })
    })
  })
}

// Wrangler echoes the object key and output path, and real keys carry digits such as `20240421`; strip them so only
// wrangler's own not-found wording can classify a failure as a missing object (a bare `404` is never matched).
function looksLikeMissingObject(message: string, echoedValues: string[] = []): boolean {
  const ownText = echoedValues.filter(Boolean).reduce((text, value) => text.replaceAll(value, ''), message)
  return missingObjectPattern.test(ownText)
}

function sleep(milliseconds: number) {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

async function waitForFile(filePath: string) {
  for (let attempt = 0; attempt < downloadFileWaitAttempts; attempt += 1) {
    if (existsSync(filePath)) {
      return true
    }

    await sleep(downloadFileWaitMilliseconds)
  }

  return false
}

interface R2DownloadResult {
  byteSize?: number
  message: string
  missing: boolean
  ok: boolean
  sha256?: string
}

async function downloadR2ObjectViaRestApi({
  accountId,
  apiToken,
  bucketName,
  objectKey,
  outputPath,
  onFailedAttempt,
  retryDelayMs = defaultRestRetryDelayMs,
}: {
  accountId: string
  apiToken: string
  bucketName: string
  objectKey: string
  outputPath: string
  onFailedAttempt?: (attempt: number, maxAttempts: number, message: string) => void
  retryDelayMs?: number
}): Promise<R2DownloadResult> {
  const url = `${CLOUDFLARE_API_BASE}/accounts/${encodeURIComponent(accountId)}/r2/buckets/${encodeURIComponent(bucketName)}/objects/${encodeObjectKey(objectKey)}`
  let message = ''

  for (let attempt = 1; attempt <= maxDownloadAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${apiToken}` },
        signal: AbortSignal.timeout(restDownloadTimeoutMs),
      })

      if (response.status === 404) {
        await response.body?.cancel()
        rmSync(outputPath, { force: true })
        return { message: 'R2 object not found (HTTP 404).', missing: true, ok: false }
      }

      if (!response.ok) {
        await response.body?.cancel()
        rmSync(outputPath, { force: true })
        message = `R2 download failed with HTTP ${response.status}.`
        onFailedAttempt?.(attempt, maxDownloadAttempts, message)
        if (attempt < maxDownloadAttempts && retryDelayMs > 0) {
          await sleep(retryDelayMs * attempt)
        }
        continue
      }

      const buffer = Buffer.from(await response.arrayBuffer())
      await writeFile(outputPath, buffer)
      return {
        byteSize: buffer.byteLength,
        message: '',
        missing: false,
        ok: true,
        sha256: createHash('sha256').update(buffer).digest('hex'),
      }
    }
    catch (error) {
      rmSync(outputPath, { force: true })
      message = error instanceof Error
        ? error.message
        : String(error)
      onFailedAttempt?.(attempt, maxDownloadAttempts, message)
      if (attempt < maxDownloadAttempts && retryDelayMs > 0) {
        await sleep(retryDelayMs * attempt)
      }
    }
  }

  return { message, missing: false, ok: false }
}

// Retries transient failures; a not-found answer returns at once so callers can treat it as its own case.
export async function downloadR2Object({
  bucketName,
  objectKey,
  outputPath,
  wranglerConfigPath,
  onFailedAttempt,
  retryDelayMs,
}: {
  bucketName: string
  objectKey: string
  outputPath: string
  wranglerConfigPath: string
  onFailedAttempt?: (attempt: number, maxAttempts: number, message: string) => void
  retryDelayMs?: number
}): Promise<R2DownloadResult> {
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim()
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim()
  if (apiToken && accountId) {
    return downloadR2ObjectViaRestApi({
      accountId,
      apiToken,
      bucketName,
      objectKey,
      outputPath,
      onFailedAttempt,
      retryDelayMs,
    })
  }

  let message = ''

  for (let attempt = 1; attempt <= maxDownloadAttempts; attempt += 1) {
    const result = await runWranglerAsync([
      'r2',
      'object',
      'get',
      `${bucketName}/${objectKey}`,
      '--config',
      wranglerConfigPath,
      '--file',
      outputPath,
      '--remote',
    ])

    if (result.status === 0 && await waitForFile(outputPath)) {
      return { message: '', missing: false, ok: true }
    }

    message = result.status === 0
      ? `Downloaded ${bucketName}/${objectKey} but file was not written to ${outputPath}.`
      : (result.stderr || result.stdout || '').trim()

    rmSync(outputPath, { force: true })

    if (result.status !== 0 && looksLikeMissingObject(message, [`${bucketName}/${objectKey}`, objectKey, outputPath])) {
      return { message, missing: true, ok: false }
    }

    onFailedAttempt?.(attempt, maxDownloadAttempts, message)
  }

  return { message, missing: false, ok: false }
}
