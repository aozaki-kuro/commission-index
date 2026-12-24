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
  plugins: [
    fontsourceWoff2Only(),
    tailwindcss(),
    preloadPrimaryFonts(),
  ],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/') || id.includes('node_modules/scheduler')) {
            return 'react-vendor'
          }
          if (id.includes('node_modules/@radix-ui/') || id.includes('node_modules/@floating-ui/')) {
            return 'radix-vendor'
          }
          return undefined
        },
      },
    },
  },
})
