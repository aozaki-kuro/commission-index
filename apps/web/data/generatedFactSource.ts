import type {
  GeneratedFactSourceContent,
  GeneratedSourceImageManifest,
} from '@commission-index/domain'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { validateGeneratedFactSourceSnapshot } from '@commission-index/domain'

export { validateGeneratedFactSourceSnapshot }

const isDevelopment = process.env.NODE_ENV === 'development'
const generatedDirectoryName = 'generated'
const factSourceDirectoryName = 'fact-source'

let cachedFactSourceContent: GeneratedFactSourceContent | null = null
let cachedSourceImageManifest: GeneratedSourceImageManifest | null = null

/**
 * `FACT_SOURCE_DIR` (visual fixture mode) is absolute, or relative to `apps/web`. The web dev server runs with
 * cwd `apps/web` while repo-root scripts run with the repo root, so a relative value is anchored to `apps/web`
 * either way. When set it is the only source: no fallback to `generated/`, so a real export can never leak in.
 */
function resolveFactSourceDirOverride(): string | null {
  const configured = process.env.FACT_SOURCE_DIR?.trim()
  if (!configured) {
    return null
  }
  if (path.isAbsolute(configured)) {
    return configured
  }
  const cwd = process.cwd()
  const webRoot = fs.existsSync(path.join(cwd, 'astro.config.ts'))
    ? cwd
    : path.join(cwd, 'apps', 'web')
  return path.resolve(webRoot, configured)
}

export function resolveGeneratedFactSourcePath(fileName: string) {
  const overrideDir = resolveFactSourceDirOverride()
  if (overrideDir) {
    return path.join(overrideDir, factSourceDirectoryName, fileName)
  }

  const cwdPath = path.join(process.cwd(), generatedDirectoryName, factSourceDirectoryName, fileName)
  if (fs.existsSync(cwdPath)) {
    return cwdPath
  }

  const workspacePath = path.join(
    process.cwd(),
    'apps',
    'web',
    generatedDirectoryName,
    factSourceDirectoryName,
    fileName,
  )
  if (fs.existsSync(workspacePath)) {
    return workspacePath
  }

  return cwdPath
}

function hasGeneratedFactSourceFile(fileName: string) {
  return fs.existsSync(resolveGeneratedFactSourcePath(fileName))
}

function readGeneratedJsonFile<T>(fileName: string): T {
  const filePath = resolveGeneratedFactSourcePath(fileName)
  if (!hasGeneratedFactSourceFile(fileName)) {
    throw new Error(
      `Generated fact source file not found at ${filePath}. Run \`pnpm run web:fact-source:export\` or \`pnpm run build:web\` first.`,
    )
  }

  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T
  }
  catch (error) {
    const message = error instanceof Error
      ? error.message
      : String(error)
    throw new Error(`Failed to parse generated fact source file ${filePath}: ${message}`)
  }
}

export function getGeneratedFactSourceContent(): GeneratedFactSourceContent {
  if (!isDevelopment && cachedFactSourceContent) {
    return cachedFactSourceContent
  }

  const content = readGeneratedJsonFile<GeneratedFactSourceContent>('content.json')
  const manifest = readGeneratedJsonFile<GeneratedSourceImageManifest>('source-images-manifest.json')
  validateGeneratedFactSourceSnapshot(content, manifest)
  cachedSourceImageManifest = manifest
  if (!isDevelopment) {
    cachedFactSourceContent = content
  }
  return content
}

export function getGeneratedSourceImageManifest(): GeneratedSourceImageManifest {
  if (!isDevelopment && cachedSourceImageManifest) {
    return cachedSourceImageManifest
  }
  getGeneratedFactSourceContent()
  return cachedSourceImageManifest!
}

/** IDs of commissions flagged `Hidden`; their source images must never enter the build graph. */
export function collectHiddenCommissionIds(content: GeneratedFactSourceContent): Set<number> {
  return new Set(
    content.characters.flatMap(character => character.commissions)
      .filter(commission => commission.Hidden === true)
      .map(commission => commission.id),
  )
}
