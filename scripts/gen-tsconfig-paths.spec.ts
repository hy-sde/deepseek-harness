import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  clientImportedSubpaths,
  collectPackageAliases,
  collectPackageNames,
  collectSubpathAliases,
  mappedSpecifiers,
  renderAliases,
  runGenerator,
  uncoveredPackages,
  uncoveredSubpaths,
  writeRegion,
} from './gen-tsconfig-paths.ts'

const root = resolve(import.meta.dirname, '..')

const fixtures: string[] = []

afterEach(() => {
  for (const directory of fixtures.splice(0)) rmSync(directory, { recursive: true, force: true })
})

/** Write a config fixture and return its path. */
function configFixture(text: string): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-gen-tsconfig-paths-'))
  fixtures.push(directory)
  const config = join(directory, 'tsconfig.base.json')
  writeFileSync(config, text)
  return config
}

describe('generated tsconfig package aliases', () => {
  it('maps each package to its own source directory', () => {
    const aliases = collectPackageAliases()
    expect(aliases.length).toBeGreaterThan(100)
    const session = aliases.find(alias => alias.specifier === '@deepseek-ai/dsh-session')
    expect(session).toEqual({
      specifier: '@deepseek-ai/dsh-session',
      source: './packages/core/session/src',
    })
    // Sorted, so a package added anywhere lands in a stable spot in the diff.
    expect([...aliases].sort((a, b) => a.specifier.localeCompare(b.specifier))).toEqual(aliases)
    // Only packages named after their directory: the rest carry hand-written
    // aliases, because the removed wildcards could never have resolved them.
    expect(aliases.some(alias => alias.specifier === '@deepseek-ai/dsh-typert-protocol')).toBe(false)
  })

  it('yields to a hand-written alias and closes without a trailing comma', () => {
    const aliases = [
      { specifier: '@deepseek-ai/dsh-a', source: './packages/g/a/src' },
      { specifier: '@deepseek-ai/dsh-b', source: './packages/g/b/src' },
      { specifier: '@deepseek-ai/dsh-c', source: './packages/g/c/src' },
    ]
    const body = renderAliases(aliases, new Set(['@deepseek-ai/dsh-a']))

    expect(body).toBe([
      '      "@deepseek-ai/dsh-b": ["./packages/g/b/src"]',
      '      "@deepseek-ai/dsh-c": ["./packages/g/c/src"]',
    ].join(',\n'))
    expect(body.endsWith(',')).toBe(false)
  })

  it('replaces only the marked region', () => {
    const text = [
      '{ "before": 1,',
      '      // BEGIN generated package aliases — pnpm run gen-tsconfig-paths',
      '      "stale": ["gone"]',
      '      // END generated package aliases',
      '  "after": 2 }',
    ].join('\n')

    const next = writeRegion(text, '      "fresh": ["kept"]')

    expect(next).toContain('{ "before": 1,')
    expect(next).toContain('  "after": 2 }')
    expect(next).toContain('"fresh": ["kept"]')
    expect(next).not.toContain('stale')
  })

  it('refuses a config without the region markers', () => {
    expect(() => writeRegion('{}', '')).toThrow('missing the generated-region markers')
  })

  it('names a package that no alias covers', () => {
    // Deleting the group wildcards removed the fallback that used to resolve a
    // package nobody had aliased. A package whose name does not match its
    // directory is skipped by the generator, so without this check it would
    // resolve through the workspace symlink to built lib/types instead.
    expect(uncoveredPackages(
      ['@deepseek-ai/dsh-a', '@deepseek-ai/dsh-b'],
      new Set(['@deepseek-ai/dsh-a']),
    )).toEqual(['@deepseek-ai/dsh-b'])

    expect(uncoveredPackages(['@deepseek-ai/dsh-a'], new Set(['@deepseek-ai/dsh-a']))).toEqual([])
  })

  it('maps an export subpath to the source file its build target compiles from', () => {
    const aliases = collectSubpathAliases()
    expect(aliases.find(alias => alias.specifier === '@deepseek-ai/dsh-subagent/internal')).toEqual({
      specifier: '@deepseek-ai/dsh-subagent/internal',
      source: './packages/subagent/subagent/src/internal.ts',
    })
    // A directory module resolves through its index file.
    expect(aliases.find(alias => alias.specifier === '@deepseek-ai/dsh-internal-urls/router')).toEqual({
      specifier: '@deepseek-ai/dsh-internal-urls/router',
      source: './packages/fs/internal-urls/src/router.ts',
    })
    expect([...aliases].sort((a, b) => a.specifier.localeCompare(b.specifier))).toEqual(aliases)
  })

  it('leaves export subpaths that only name generated output unmapped', () => {
    const specifiers = collectSubpathAliases().map(alias => alias.specifier)
    // Typert writes these from Host sources at build time; no source file exists
    // for an alias to point at, so the generator must not invent one.
    expect(specifiers).not.toContain('@deepseek-ai/dsh-subagent/remote')
    expect(specifiers).not.toContain('@deepseek-ai/dsh-subagent/typert')
    // Pattern keys and already-source entries need no alias of their own.
    expect(specifiers).not.toContain('@deepseek-ai/dsh-subagent/src/internal.ts')
    expect(specifiers).not.toContain('@deepseek-ai/dsh-subagent/package.json')
  })

  it('leaves a Host subpath that Client source imports to its built declaration', () => {
    const specifiers = collectSubpathAliases().map(alias => alias.specifier)
    // No Client-side check config redirects a Client project to declarations,
    // so aliasing this to Host source would put a file the importing project
    // does not list into its program — TS6307 — instead of the declaration.
    expect(clientImportedSubpaths(['packages/client/ui-chat'])).toContain('@deepseek-ai/dsh-graph-projection/types')
    expect(specifiers).not.toContain('@deepseek-ai/dsh-graph-projection/types')
    // A Client-owned subpath stays aliased: both projects compile on one face.
    expect(specifiers).toContain('@deepseek-ai/dsh-client-ui-tool/client')
  })

  it('names an export subpath that no alias covers, patterns included', () => {
    expect(uncoveredSubpaths(
      ['@deepseek-ai/dsh-a/types', '@deepseek-ai/dsh-client-b/client'],
      new Set(['@deepseek-ai/dsh-a/types', '@deepseek-ai/dsh-client-*/client']),
    )).toEqual([])

    expect(uncoveredSubpaths(
      ['@deepseek-ai/dsh-a/types', '@deepseek-ai/dsh-b/internal'],
      new Set(['@deepseek-ai/dsh-a/types']),
    )).toEqual(['@deepseek-ai/dsh-b/internal'])
  })

  it('covers every workspace package and export subpath in the committed config', () => {
    const config = readFileSync(resolve(root, 'tsconfig.base.json'), 'utf8')
    // Includes the packages the generator skips because their name does not
    // match their directory: those carry hand-written aliases.
    const names = collectPackageNames()
    const subpaths = collectSubpathAliases().map(({ specifier }) => specifier)
    expect(names).toContain('@deepseek-ai/dsh-typert-protocol')
    expect(subpaths).toContain('@deepseek-ai/dsh-subagent/internal')
    const mapped = mappedSpecifiers(config)
    expect(uncoveredPackages(names, mapped)).toEqual([])
    // A subpath left out of `paths` resolves through the package's `exports` to
    // built lib/ output, so the suite that imports it fails on a clean tree.
    expect(uncoveredSubpaths(subpaths, mapped)).toEqual([])
  })

  it('leaves no wildcard that probes every package group', () => {
    const config = readFileSync(resolve(root, 'tsconfig.base.json'), 'utf8')
    // A wildcard lists one candidate per group, so resolving a package late in
    // the list costs a filesystem probe — and under tsx a decorated module
    // error — for every group before it.
    expect(config).not.toContain('"@deepseek-ai/dsh-*":')
  })
})

const ALIAS_LINE = '      "@deepseek-ai/dsh-a": ["./packages/g/a/src"]'
const SUBPATH_LINE = '      "@deepseek-ai/dsh-a/internal": ["./packages/g/a/src/internal.ts"]'
/** A config whose generated region maps the package but not its source-backed export subpath. */
const CONFIG_MISSING_SUBPATH = [
  '{',
  '  "compilerOptions": {',
  '    "paths": {',
  '      // BEGIN generated package aliases — pnpm run gen-tsconfig-paths',
  ALIAS_LINE,
  '      // END generated package aliases',
  '    }',
  '  }',
  '}',
  '',
].join('\n')
const CONFIG_WITH_SUBPATH = CONFIG_MISSING_SUBPATH.replace(ALIAS_LINE, `${ALIAS_LINE},\n${SUBPATH_LINE}`)

const aliases = [
  { specifier: '@deepseek-ai/dsh-a', source: './packages/g/a/src' },
  { specifier: '@deepseek-ai/dsh-a/internal', source: './packages/g/a/src/internal.ts' },
]
const packages = ['@deepseek-ai/dsh-a']
const subpaths = ['@deepseek-ai/dsh-a/internal']

describe('generator run', () => {
  it('writes the alias for an export subpath the committed config leaves out', () => {
    const config = configFixture(CONFIG_MISSING_SUBPATH)

    const outcome = runGenerator({ config, check: false, packages, subpaths, aliases })

    expect(outcome).toEqual({
      exitCode: 0,
      message: 'gen-tsconfig-paths: rewrote tsconfig.base.json package aliases.',
    })
    expect(readFileSync(config, 'utf8')).toBe(CONFIG_WITH_SUBPATH)
  })

  it('names the missing export subpath under --check and leaves the config alone', () => {
    const config = configFixture(CONFIG_MISSING_SUBPATH)

    const outcome = runGenerator({ config, check: true, packages, subpaths, aliases })

    expect(outcome.exitCode).toBe(1)
    expect(outcome.message).toContain('no alias maps the export subpaths @deepseek-ai/dsh-a/internal')
    expect(readFileSync(config, 'utf8')).toBe(CONFIG_MISSING_SUBPATH)
  })

  it('refuses to write while a package needs a hand-written alias', () => {
    const config = configFixture(CONFIG_MISSING_SUBPATH)

    const outcome = runGenerator({
      config,
      check: false,
      packages: [...packages, '@deepseek-ai/dsh-named-elsewhere'],
      subpaths,
      aliases,
    })

    expect(outcome.exitCode).toBe(1)
    expect(outcome.message).toContain('@deepseek-ai/dsh-named-elsewhere')
    expect(readFileSync(config, 'utf8')).toBe(CONFIG_MISSING_SUBPATH)
  })

  it('writes nothing when the committed config already carries every alias', () => {
    const config = configFixture(CONFIG_WITH_SUBPATH)
    const current = { exitCode: 0, message: 'gen-tsconfig-paths: tsconfig.base.json package aliases are current.' }

    expect(runGenerator({ config, check: false, packages, subpaths, aliases })).toEqual(current)
    expect(runGenerator({ config, check: true, packages, subpaths, aliases })).toEqual(current)
    expect(readFileSync(config, 'utf8')).toBe(CONFIG_WITH_SUBPATH)
  })
})
