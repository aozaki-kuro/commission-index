import type { OptionsReact } from '@antfu/eslint-config'
import antfu from '@antfu/eslint-config'

const eslintConfig = antfu({
  astro: true,
  typescript: true,
  test: true,
  // React rules cover the shared UI package plus both React-enabled apps (leaving .astro files to astro rules).
  // TODO(upstream-type): react() reads `files` at runtime, but the published OptionsReact type omits it.
  react: {
    files: [
      'packages/ui/**/*.{ts,tsx}',
      'apps/web/**/*.{ts,tsx}',
      'apps/admin/**/*.{ts,tsx}',
    ],
  } as OptionsReact,
  ignores: [
    '**/.wrangler/**',
    '**/.claude/**',
    '.agents/**',
    'docs/**',
    '.superpowers/**',
  ],
  formatters: {
    css: true,
    html: true,
    markdown: 'prettier',
  },
}, {
  // Shared shadcn/ui primitives co-export CVA variant builders, class tokens, and toast managers alongside components.
  files: ['packages/ui/src/**/*.{ts,tsx}'],
  rules: {
    'react-refresh/only-export-components': 'off',
  },
})

export default eslintConfig
