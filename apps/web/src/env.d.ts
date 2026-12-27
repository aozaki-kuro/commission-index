/// <reference types="astro/client" />

declare global {
  namespace Astro {
    interface ClientDirectives {
      'client:home'?: import('./lib/astro/homeClientDirective').HomeClientDirectiveTarget
    }
  }
}

export {}
