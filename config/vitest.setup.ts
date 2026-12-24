import { afterEach, vi } from 'vitest'

// Under `isolate: false`, Vitest's built-in restore/unstub hooks run in `beforeEach`,
// leaving stubs or spies from a file's last test active during the next file's top-level imports.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
