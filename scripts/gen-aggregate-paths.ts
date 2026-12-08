/**
 * Generate the Host aggregate's path aliases, redirecting Client-owned packages
 * to their declaration output.
 *
 * `tsconfig.base.json` maps every workspace package to source, which lets the
 * Host program read Client package source directly. Files that belong to no
 * project the Host aggregate references then enter its program without being
 * listed in the aggregate's `include`, which is TS6307 — and compiling Client
 * source under the Host face merges the wrong Cordis services.
 *
 * The Host aggregate therefore resolves Client-owned packages through
 * `lib/types` when its program is checked. The generated `tsconfig.host.check.json`
 * extends the source aggregate and overrides only `paths`; Typert keeps reading
 * `tsconfig.host.json`, which must stay source-only. Host-owned packages and
 * vendor leaves keep their source aliases.
 *
 * @module scripts/gen-aggregate-paths
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { builtDeclarationPath } from './doc-typecheck-paths.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const HOST_CHECK_CONFIG = join(ROOT, 'tsconfig.host.check.json')
const CLIENT_BASE = 'tsconfig.base.client.json'

/** Repository-relative path candidates of one `paths` entry. */
type PathCandidates = readonly string[]

/**
 * Read one config's `paths` through TypeScript's JSONC parser.
 * @param config - absolute config path.
 * @returns The declared `paths` map, keyed by specifier.
 * @throws When the config is unreadable or declares no `paths`.
 */
export function readPaths(config: string): Record<string, PathCandidates> {
  const parsed = ts.parseConfigFileTextToJson(config, readFileSync(config, 'utf8'))
  if (parsed.error !== undefined) {
    throw new Error(`gen-aggregate-paths: ${config}: ${ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n')}`)
  }
  const paths: unknown = (parsed.config as { compilerOptions?: { paths?: unknown } } | undefined)?.compilerOptions?.paths
  if (typeof paths !== 'object' || paths === null) throw new Error(`gen-aggregate-paths: ${config} declares no paths`)
  return paths as Record<string, PathCandidates>
}

/**
 * Identify the package directory one alias candidate targets.
 *
 * Wildcard candidates name `packages/client/*`, whose directories are all
 * Client-owned by construction; they are classified as that literal path.
 * @param candidate - repository-relative alias candidate.
 * @returns The package directory, or undefined for non-package targets.
 */
export function candidatePackage(candidate: string): string | undefined {
  const match = /^\.\/(packages\/[^/]+\/[^/]+)\//.exec(candidate)
  return match?.[1]
}

/**
 * Decide whether one alias candidate targets a Client-face project.
 *
 * A split package has both face configs: its bare entry and `src` tree belong
 * to the Host leaf the Host aggregate references, while `/client` subpaths
 * belong to the Client leaf and must come from declarations. A package with
 * only a Client face — or a single config extending
 * `tsconfig.base.client.json` — has no Host project to reference, so every
 * candidate of it comes from declarations.
 * @param root - repository root.
 * @param directory - repository-relative package directory.
 * @param candidate - repository-relative alias candidate inside the directory.
 * @returns Whether the candidate is Client-owned.
 */
export function isClientOwned(root: string, directory: string, candidate: string): boolean {
  if (directory.includes('/client/*') || directory.startsWith('packages/client/*')) return true
  const packageDir = join(root, directory)
  const hostFace = join(packageDir, 'tsconfig.host.json')
  if (existsSync(hostFace)) {
    const rest = candidate.slice(`./${directory}`.length)
    // The `src/*` subpath alias addresses face-specific files by path; its
    // consumers are Client tests, and both faces emit into the same lib/types.
    return rest.startsWith('/src/client') || rest === '/src/*'
  }
  if (existsSync(join(packageDir, 'tsconfig.client.json'))) return true
  const config = join(packageDir, 'tsconfig.json')
  if (!existsSync(config)) return false
  return readFileSync(config, 'utf8').includes(CLIENT_BASE)
}

/**
 * Redirect one alias candidate when it targets a Client-face project.
 * @param root - repository root.
 * @param candidate - repository-relative alias candidate.
 * @returns The declaration candidate, or the original candidate.
 */
export function hostCandidate(root: string, candidate: string): string {
  if (!candidate.startsWith('./packages/')) return candidate
  const directory = candidatePackage(candidate)
  if (directory === undefined) return candidate
  return isClientOwned(root, directory, candidate) ? builtDeclarationPath(candidate) : candidate
}

/**
 * Rewrite every `paths` entry for the Host aggregate.
 * @param root - repository root.
 * @param paths - source-plane aliases.
 * @returns The same keys, with Client-owned candidates redirected to declarations.
 */
export function hostAggregatePaths(
  root: string,
  paths: Record<string, PathCandidates>,
): Record<string, PathCandidates> {
  return Object.fromEntries(Object.entries(paths).map(([specifier, candidates]) => [
    specifier,
    candidates.map(candidate => hostCandidate(root, candidate)),
  ]))
}

/**
 * Read the Host aggregate's project references; `extends` does not inherit them.
 * @param root - repository root.
 * @returns The reference entries exactly as the source aggregate declares them.
 */
export function hostReferences(root: string): ReadonlyArray<{ readonly path: string }> {
  const read = ts.readConfigFile(join(root, 'tsconfig.host.json'), path => readFileSync(path, 'utf8'))
  if (read.error !== undefined) {
    throw new Error(`gen-aggregate-paths: ${ts.flattenDiagnosticMessageText(read.error.messageText, '\n')}`)
  }
  const references: unknown = (read.config as { references?: unknown }).references
  if (!Array.isArray(references)) throw new Error('gen-aggregate-paths: tsconfig.host.json declares no references')
  return references as ReadonlyArray<{ readonly path: string }>
}

/**
 * Render the generated Host check config.
 * @param paths - Host aggregate aliases.
 * @param references - Host aggregate project references copied from the source config.
 * @returns JSONC file contents, newline-terminated.
 */
export function renderHostCheckConfig(
  paths: Record<string, PathCandidates>,
  references: ReadonlyArray<{ readonly path: string }>,
): string {
  const body = JSON.stringify({ extends: './tsconfig.host.json', compilerOptions: { paths }, references }, null, 2)
  return [
    '/**',
    ' * Generated by `pnpm run gen-aggregate-paths`; do not edit.',
    ' *',
    ' * Client-owned packages resolve to their `lib/types` declarations so the Host',
    ' * aggregate never compiles Client source under the Host Cordis face. The',
    ' * Client package compilation must finish before this program is checked.',
    ' * `tsconfig.host.json` keeps source aliases because Typert generation',
    ' * rejects build outputs.',
    ' */',
    body,
    '',
  ].join('\n')
}

/**
 * Compute the generated Host check config from the base source aliases.
 * @param root - repository root.
 * @returns The generated config file contents, newline-terminated.
 */
export function hostCheckConfig(root = ROOT): string {
  return renderHostCheckConfig(
    hostAggregatePaths(root, readPaths(join(root, 'tsconfig.base.json'))),
    hostReferences(root),
  )
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) {
  const check = process.argv.includes('--check')
  const next = hostCheckConfig()
  const current = existsSync(HOST_CHECK_CONFIG) ? readFileSync(HOST_CHECK_CONFIG, 'utf8') : undefined
  if (current === next) {
    console.log('gen-aggregate-paths: tsconfig.host.check.json is current.')
  } else if (check) {
    console.error('gen-aggregate-paths: tsconfig.host.check.json is stale; run `pnpm run gen-aggregate-paths`.')
    process.exitCode = 1
  } else {
    writeFileSync(HOST_CHECK_CONFIG, next)
    console.log('gen-aggregate-paths: rewrote tsconfig.host.check.json.')
  }
}
