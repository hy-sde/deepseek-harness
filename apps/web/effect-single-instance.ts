import { createRequire } from 'node:module'

/**
 * Resolve every `effect` import to this repository's copy.
 *
 * `@effect/ui` is consumed from a sibling checkout through a `link:` dependency,
 * so a bare `effect` import from its source resolves to that checkout's own
 * node_modules. Atom identity is per module instance: a component built on one
 * copy cannot exchange atoms with a registry built on another.
 * @returns A Vite plugin pinning `effect` and its subpaths to one copy.
 */
export function effectSingleInstance() {
  const require = createRequire(new URL('../../packages/client/store/package.json', import.meta.url))
  return {
    name: 'dsh-effect-single-instance',
    enforce: 'pre' as const,
    resolveId(source: string): string | undefined {
      if (source !== 'effect' && !source.startsWith('effect/')) return undefined
      return require.resolve(source)
    },
  }
}
