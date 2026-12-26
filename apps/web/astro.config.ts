import process from 'node:process'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'
import icon from 'astro-icon'
import { defineConfig, fontProviders, sharpImageService } from 'astro/config'
import { assetsPipelineIntegration } from './server/assetsPipelineAstro'
import { DEFAULT_WEB_LOCALE, WEB_LOCALES } from './src/config/locales'

const REACT_VENDOR_PACKAGES = new Set([
  'react',
  'react-dom',
  'scheduler',
  'use-sync-external-store',
  '@astrojs/react',
  '@astrojs/react-renderer',
])

const UI_VENDOR_PACKAGES = new Set([
  '@tabler/icons-react',
  'class-variance-authority',
  'clsx',
  'tailwind-merge',
  'tabbable',
])

function getNodeModulePackageName(id: string): string | null {
  const normalized = id.replaceAll('\\', '/')
  const marker = '/node_modules/'
  const markerIndex = normalized.lastIndexOf(marker)
  if (markerIndex === -1)
    return null
  const rest = normalized.slice(markerIndex + marker.length)
  const [first, second] = rest.split('/')
  if (!first)
    return null
  if (first.startsWith('@') && second)
    return `${first}/${second}`
  return first
}

export default defineConfig({
  output: 'static',
  devToolbar: {
    enabled: process.env.ASTRO_DISABLE_DEV_TOOLBAR !== '1',
  },
  // Inline small Tailwind/scoped CSS bundles to remove render-blocking stylesheet RTTs.
  build: {
    inlineStylesheets: 'always',
  },
  // Persist image cache outside node_modules so it survives dependency reinstalls
  cacheDir: '.astro',
  image: {
    // High-contrast anime linework needs 4:4:4 chroma and Q92+ to avoid ringing and red/magenta bleed.
    service: sharpImageService({
      kernel: 'lanczos3',
      webp: {
        quality: 92,
        smartSubsample: true,
        effort: 6,
      },
    }),
  },
  i18n: {
    defaultLocale: DEFAULT_WEB_LOCALE,
    locales: [...WEB_LOCALES],
    routing: {
      prefixDefaultLocale: false,
      redirectToDefaultLocale: false,
    },
  },

  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: 'IBM Plex Sans',
      cssVariable: '--font-ibm-plex-sans',
      weights: [400, 600, 700],
      styles: ['normal'],
    },
    {
      provider: fontProviders.local(),
      name: 'Berkeley Mono',
      cssVariable: '--font-berkeley-mono',
      fallbacks: [
        'ui-monospace',
        'SFMono-Regular',
        'Menlo',
        'Monaco',
        'Consolas',
        'Liberation Mono',
        'Courier New',
        'monospace',
      ],
      options: {
        variants: [
          {
            weight: 400,
            style: 'normal',
            display: 'swap',
            src: ['./src/assets/fonts/BerkeleyMono-Regular.woff2'],
          },
        ],
      },
    },
  ],

  integrations: [
    react(),
    icon(),
    assetsPipelineIntegration(),
  ],
  vite: {
    plugins: [
      tailwindcss(),
    ],
    resolve: {
      tsconfigPaths: true,
    },
    optimizeDeps: {
      include: [
        'fuse.js',
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        '@commission-index/ui > @base-ui/react/alert-dialog',
        '@commission-index/ui > @base-ui/react/button',
        '@commission-index/ui > @base-ui/react/collapsible',
        '@commission-index/ui > @base-ui/react/combobox',
        '@commission-index/ui > @base-ui/react/dialog',
        '@commission-index/ui > @base-ui/react/tabs',
        '@commission-index/ui > class-variance-authority',
        '@commission-index/ui > clsx',
        '@commission-index/ui > tailwind-merge',
        '@tabler/icons-react',
      ],
    },
    build: {
      rolldownOptions: {
        output: {
          manualChunks: (id) => {
            const pkg = getNodeModulePackageName(id)
            if (!pkg)
              return
            if (pkg === 'fuse.js')
              return 'vendor-search'
            if (REACT_VENDOR_PACKAGES.has(pkg))
              return 'vendor-react'
            if (
              UI_VENDOR_PACKAGES.has(pkg)
              || pkg.startsWith('@base-ui/')
              || pkg.startsWith('@floating-ui/')
            ) {
              return 'vendor-ui'
            }
            return 'vendor'
          },
        },
      },
    },
  },
})
