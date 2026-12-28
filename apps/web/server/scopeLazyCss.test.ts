import { describe, expect, it } from 'vitest'
import { LAZY_UI_SCOPE_SELECTOR, NOT_FOUND_SCOPE_SELECTOR, scopeUtilitiesLayerCss } from './scopeLazyCss'

describe('scopeUtilitiesLayerCss', () => {
  it('scopes base, pseudo-class, pseudo-element, combinator, and nested @media/@supports utilities without touching @layer properties or @property', () => {
    const input = [
      '@layer properties{@supports (--x:0){*,:before,:after{--tw-scale-x:1}}}',
      '@layer utilities{',
      '.hidden{display:none}',
      '.flex{display:flex}',
      '.hover\\:bg-gray-900\\/6:hover{background:#111}',
      '.placeholder\\:text-gray-500::placeholder{color:#666}',
      '.\\[\\&_svg\\]\\:shrink-0 svg{flex-shrink:0}',
      ':where(.space-y-0\\.5>:not(:last-child)){margin-top:2px}',
      '@media (width>=48rem){.md\\:flex{display:flex}}',
      '@supports (color:color-mix(in lab,red,red)){.bg-gray-100\\/70{background:color-mix(in oklab,#fff 70%,transparent)}}',
      '}',
      '@property --tw-scale-x{syntax:"*";inherits:false;initial-value:1}',
    ].join('')

    const output = scopeUtilitiesLayerCss(input, '#modal-root')

    // @layer properties and @property remain global and untouched.
    expect(output).toContain('@layer properties{@supports (--x:0){*,:before,:after{--tw-scale-x:1}}}')
    expect(output).toContain('@property --tw-scale-x{syntax:"*";inherits:false;initial-value:1}')

    // Base utilities match self + descendants ONLY inside #modal-root.
    expect(output).toContain(':where(#modal-root):is(.hidden),:where(#modal-root) .hidden{display:none}')
    expect(output).toContain(':where(#modal-root):is(.flex),:where(#modal-root) .flex{display:flex}')

    // Pseudo-classes, pseudo-elements, combinators, and :where(...) rules preserve exact specificity and validity.
    expect(output).toContain(
      ':where(#modal-root):is(.hover\\:bg-gray-900\\/6:hover),:where(#modal-root) .hover\\:bg-gray-900\\/6:hover{background:#111}',
    )
    expect(output).toContain(
      ':where(#modal-root):is(.placeholder\\:text-gray-500)::placeholder,:where(#modal-root) .placeholder\\:text-gray-500::placeholder{color:#666}',
    )
    expect(output).toContain(
      ':where(#modal-root):is(.\\[\\&_svg\\]\\:shrink-0) svg,:where(#modal-root) .\\[\\&_svg\\]\\:shrink-0 svg{flex-shrink:0}',
    )
    expect(output).toContain(
      ':where(#modal-root) :where(.space-y-0\\.5>:not(:last-child)){margin-top:2px}',
    )

    // Nested @media and @supports blocks stay valid and scope inner rules.
    expect(output).toContain(
      '@media (width>=48rem){:where(#modal-root):is(.md\\:flex),:where(#modal-root) .md\\:flex{display:flex}}',
    )
    expect(output).toContain(
      '@supports (color:color-mix(in lab,red,red)){:where(#modal-root):is(.bg-gray-100\\/70),:where(#modal-root) .bg-gray-100\\/70{background:color-mix(in oklab,#fff 70%,transparent)}}',
    )

    // Exported scope selectors cover all lazy overlay roots and /404 root compactly.
    expect(LAZY_UI_SCOPE_SELECTOR).toContain('[data-slot*="dialog-"]')
    expect(LAZY_UI_SCOPE_SELECTOR).toContain('[data-commission-image-notice-host]')
    expect(NOT_FOUND_SCOPE_SELECTOR).toBe('[data-not-found-page]')
  })
})
