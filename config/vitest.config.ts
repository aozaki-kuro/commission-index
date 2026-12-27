import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const rootDir = resolve(import.meta.dirname, '..')

export default defineConfig({
  root: rootDir,
  resolve: {
    alias: {
      '@layouts': resolve(rootDir, 'apps/web/src/layouts'),
      '@features': resolve(rootDir, 'apps/web/src/features'),
      '@components': resolve(rootDir, 'apps/web/src/components'),
      '@images': resolve(rootDir, 'apps/web/public/images'),
      '@data': resolve(rootDir, 'apps/web/data'),
      '@lib': resolve(rootDir, 'apps/web/src/lib'),
      '@styles': resolve(rootDir, 'apps/web/src/styles'),
      '@config': resolve(rootDir, 'apps/web/src/config'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: [
      resolve(rootDir, 'config/vitest.setup.ts'),
    ],
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.astro/**',
      'apps/*/test/visual/**',
    ],
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          isolate: false,
          include: [
            'packages/*/{src,test}/**/*.test.ts',
            'apps/admin-worker/{src,test}/**/*.test.ts',
            'apps/web/{src,data,server,test}/**/*.test.ts',
            'apps/admin/{src,test}/**/*.test.ts',
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'ui-tsx',
          environment: 'jsdom',
          isolate: true,
          include: [
            'packages/ui/{src,test}/**/*.test.tsx',
            'apps/web/{src,test}/**/*.test.tsx',
            'apps/admin/{src,test}/**/*.test.tsx',
          ],
        },
      },
    ],
    coverage: {
      reportsDirectory: './coverage/vitest',
    },
  },
})
