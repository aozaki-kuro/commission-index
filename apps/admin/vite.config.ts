import type { Plugin } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Remove ", url(...woff) format('woff')" from @fontsource src declarations.
// Browsers that support ES modules all support woff2, so the .woff fallback
// is dead weight in the build output.
const WOFF_SRC_RE = /,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g
const PRIMARY_FONT_FILE_RE = /^assets\/ibm-plex-sans-latin-(?:400|500|600)-normal-[^/]+\.woff2$/

function fontsourceWoff2Only(): Plugin {
  return {
    name: 'fontsource-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('@fontsource') || !id.endsWith('.css')) {
        return
      }
      return code.replace(WOFF_SRC_RE, '')
    },
  }
}

function preloadPrimaryFonts(): Plugin {
  return {
    name: 'preload-primary-fonts',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) {
          return html
        }

        const fontFiles = Object.keys(ctx.bundle)
          .filter(fileName => PRIMARY_FONT_FILE_RE.test(fileName))
          .sort()

        if (fontFiles.length === 0) {
          return html
        }

        const tags = fontFiles.map(fileName => ({
          tag: 'link',
          attrs: {
            rel: 'preload',
            as: 'font',
            type: 'font/woff2',
            crossorigin: '',
            href: `/${fileName}`,
          },
          injectTo: 'head' as const,
        }))

        return { html, tags }
      },
    },
  }
}

export default defineConfig({
  envPrefix: ['VITE_', 'ADMIN_'],
  optimizeDeps: {
    include: [
      '@commission-index/ui > @base-ui/react/alert-dialog',
      '@commission-index/ui > @base-ui/react/button',
      '@commission-index/ui > @base-ui/react/checkbox',
      '@commission-index/ui > @base-ui/react/collapsible',
      '@commission-index/ui > @base-ui/react/dialog',
      '@commission-index/ui > @base-ui/react/field',
      '@commission-index/ui > @base-ui/react/fieldset',
      '@commission-index/ui > @base-ui/react/input',
      '@commission-index/ui > @base-ui/react/menu',
      '@commission-index/ui > @base-ui/react/merge-props',
      '@commission-index/ui > @base-ui/react/popover',
      '@commission-index/ui > @base-ui/react/select',
      '@commission-index/ui > @base-ui/react/separator',
      '@commission-index/ui > @base-ui/react/switch',
      '@commission-index/ui > @base-ui/react/tabs',
      '@commission-index/ui > @base-ui/react/toast',
      '@commission-index/ui > @base-ui/react/toggle',
      '@commission-index/ui > @base-ui/react/toggle-group',
      '@commission-index/ui > @base-ui/react/toolbar',
      '@commission-index/ui > @base-ui/react/use-render',
      '@commission-index/ui > class-variance-authority',
      '@commission-index/ui > clsx',
      '@commission-index/ui > tailwind-merge',
      '@tabler/icons-react',
      'cropperjs',
    ],
  },
  plugins: [
    fontsourceWoff2Only(),
    tailwindcss(),
    preloadPrimaryFonts(),
  ],
  build: {
    rolldownOptions: {
      onwarn(warning, defaultHandler) {
        if (
          warning.code === 'MODULE_LEVEL_DIRECTIVE'
          && warning.message.includes('"use client"')
          && warning.id?.includes('@base-ui/')
        ) {
          return
        }
        defaultHandler(warning)
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/') || id.includes('node_modules/scheduler')) {
            return 'react-vendor'
          }
          return undefined
        },
      },
    },
  },
})
