import process from 'node:process'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'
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
  'class-variance-authority',
  'clsx',
  'tailwind-merge',
  'tabbable',
])

const SEARCH_UI_VENDOR_PACKAGES = new Set([
  '@floating-ui/core',
  '@floating-ui/dom',
  '@floating-ui/react-dom',
])

// Pure vanilla TS modules statically imported by HomeClientScript.astro and shared with lazy islands.
// Grouping them into one chunk prevents Rolldown from fragmenting critical boot into ~9 tiny
// <link rel="modulepreload"> requests that contend with the LCP image on HTTP/2.
const HOME_CRITICAL_APP_MODULES = new Set([
  '/apps/web/src/config/locales.ts',
  '/apps/web/src/config/siteMeta.ts',
  '/apps/web/src/features/home/commission/archivedCharactersState.ts',
  '/apps/web/src/features/home/commission/commissionImageNoticeShared.ts',
  '/apps/web/src/features/home/commission/imageFadeIn.ts',
  '/apps/web/src/features/home/commission/viewModeState.ts',
  '/apps/web/src/features/home/events.ts',
  '/apps/web/src/features/home/homeHashTarget.ts',
  '/apps/web/src/features/home/homePageClient.ts',
  '/apps/web/src/features/home/homeScrollRestore.ts',
  '/apps/web/src/features/home/i18n/localeSwitchTrigger.ts',
  '/apps/web/src/features/home/listing/listingConstants.ts',
  '/apps/web/src/features/home/mobile/afterlightChromeClient.ts',
  '/apps/web/src/features/home/mobile/afterlightTheme.ts',
  '/apps/web/src/features/home/nav/hamburger/floatingButtonsAutoHide.ts',
  '/apps/web/src/features/home/nav/homeNavClick.ts',
  '/apps/web/src/features/home/nav/homeNavTargetClient.ts',
  '/apps/web/src/features/home/store/homeUiStoreCore.ts',
  '/apps/web/src/features/home/warning/ageGate.ts',
  '/apps/web/src/features/home/warning/ageGateMount.ts',
  '/apps/web/src/lib/analytics/events.ts',
  '/apps/web/src/lib/analytics/track.ts',
  '/apps/web/src/lib/navigation/hashAnchor.ts',
  '/apps/web/src/lib/navigation/homeLocation.ts',
  '/apps/web/src/lib/navigation/homeNavigationTransaction.ts',
  '/apps/web/src/lib/navigation/jumpToCommissionSearch.ts',
  '/apps/web/src/lib/navigation/restoreScrollPosition.ts',
  '/apps/web/src/lib/navigation/viewSwitchScroll.ts',
  '/apps/web/src/lib/utils/prefersReducedMotion.ts',
])

function isHomeCriticalAppModule(id: string): boolean {
  const normalized = id.replaceAll('\\', '/').split('?', 1)[0] ?? ''
  for (const suffix of HOME_CRITICAL_APP_MODULES) {
    if (normalized.endsWith(suffix))
      return true
  }
  return false
}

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
      name: 'Shippori Mincho',
      cssVariable: '--font-shippori-mincho',
      weights: [400, 500],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: [
        'Hiragino Mincho ProN',
        'Yu Mincho',
        'Noto Serif CJK JP',
        'Noto Serif CJK TC',
        'Georgia',
        'serif',
      ],
    },
    {
      provider: fontProviders.fontsource(),
      name: 'Zen Kaku Gothic New',
      cssVariable: '--font-zen-kaku-gothic-new',
      weights: [400, 500],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: [
        'Hiragino Sans',
        'PingFang TC',
        'Noto Sans CJK JP',
        'sans-serif',
      ],
    },
  ],

  integrations: [
    react(),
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
        '@commission-index/domain > fuse.js',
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
        '@commission-index/ui > @base-ui/react/toggle',
        '@commission-index/ui > class-variance-authority',
        '@commission-index/ui > clsx',
        '@commission-index/ui > tailwind-merge',
        '@tabler/icons-react',
      ],
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'home-critical',
                priority: 50,
                test: (id: string) => isHomeCriticalAppModule(id),
              },
              {
                name: 'vendor-search',
                priority: 40,
                test: (id: string) => getNodeModulePackageName(id) === 'fuse.js',
              },
              {
                name: 'vendor-react',
                priority: 40,
                test: (id: string) => {
                  const pkg = getNodeModulePackageName(id)
                  return pkg !== null && REACT_VENDOR_PACKAGES.has(pkg)
                },
              },
              {
                name: 'vendor-ui',
                priority: 30,
                test: (id: string) => {
                  const pkg = getNodeModulePackageName(id)
                  if (!pkg)
                    return false
                  if (
                    SEARCH_UI_VENDOR_PACKAGES.has(pkg)
                    || id.replaceAll('\\', '/').includes('/@base-ui/react/combobox/')
                  ) {
                    return false
                  }
                  return (
                    UI_VENDOR_PACKAGES.has(pkg)
                    || pkg.startsWith('@base-ui/')
                    || pkg.startsWith('@floating-ui/')
                  )
                },
              },
              {
                name: 'vendor-icons',
                priority: 20,
                test: (id: string) => getNodeModulePackageName(id) === '@tabler/icons-react',
              },
              {
                name: 'vendor-search-ui',
                priority: 20,
                test: (id: string) => {
                  const pkg = getNodeModulePackageName(id)
                  return (
                    (pkg !== null && SEARCH_UI_VENDOR_PACKAGES.has(pkg))
                    || id.replaceAll('\\', '/').includes('/@base-ui/react/combobox/')
                  )
                },
              },
              {
                name: 'vendor',
                priority: 10,
                test: (id: string) => getNodeModulePackageName(id) !== null,
              },
            ],
          },
        },
      },
    },
  },
})
