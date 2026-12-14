/**
 * Expand the workspace path aliases that a wildcard would otherwise resolve by
 * probing every package group in turn.
 *
 * `tsconfig.base.json` is the resolution facade for the whole repository. A
 * `@deepseek-ai/dsh-*` wildcard would list one candidate glob per package
 * group. TypeScript and tsx try those candidates in order, so a specifier
 * whose package sits late in the list pays for every earlier miss. Under tsx's
 * ESM hook each miss is an `ERR_MODULE_NOT_FOUND` that Node decorates with a
 * full CommonJS resolution walk, which dominated source-launch boot.
 *
 * This generator writes one explicit entry per package into a marked region of
 * `tsconfig.base.json`, leaving every hand-written alias and comment outside
 * that region untouched. `--check` reports drift instead of writing, so a new
 * package that needs an alias fails a gate rather than silently resolving
 * through a fallback that no longer exists.
 *
 * It also maps every export subpath the package publishes from source, such as
 * `@deepseek-ai/dsh-subagent/internal`. Without the entry that specifier falls
 * through to the package's `exports`, which names built `lib/` output, so a
 * suite that imports it cannot resolve on a checkout where nothing was built.
 *
 * @module scripts/gen-tsconfig-paths
 */

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CONFIG = join(ROOT, 'tsconfig.base.json')
const BEGIN = '      // BEGIN generated package aliases — pnpm run gen-tsconfig-paths'
const END = '      // END generated package aliases'

/** Package-name prefix the expanded aliases cover. */
const PREFIX = '@deepseek-ai/dsh-'

/** One alias the generated region maps. */
interface PackageAlias {
  /** Specifier, e.g. `@deepseek-ai/dsh-session` or `@deepseek-ai/dsh-session/types`. */
  readonly specifier: string
  /** Repository-relative source directory or file, e.g. `./packages/core/session/src`. */
  readonly source: string
}

/**
 * Read a workspace manifest.
 * @param manifest - absolute path to a `package.json`.
 * @returns The parsed manifest, or undefined when the file is absent or does not hold a JSON object.
 */
function readManifest(manifest: string): Record<string, unknown> | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(manifest, 'utf8'))
  } catch (_absentOrUnreadableManifest) {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  return parsed as Record<string, unknown>
}

/**
 * Read a workspace manifest's declared name.
 * @param manifest - absolute path to a `package.json`.
 * @returns The declared name, or undefined when the file is absent or nameless.
 */
function packageName(manifest: string): string | undefined {
  const name = readManifest(manifest)?.name
  return typeof name === 'string' ? name : undefined
}

/** One workspace package directory and the name its manifest declares. */
interface WorkspacePackage {
  readonly group: string
  readonly directory: string
  readonly name: string
  /** Absolute path of the package's `package.json`. */
  readonly manifest: string
}

/**
 * Walk `packages/<group>/<directory>` once, in a stable order.
 * @returns Every directory whose manifest names a `@deepseek-ai/dsh-` package and that carries `src`.
 */
function workspacePackages(): WorkspacePackage[] {
  const packages = join(ROOT, 'packages')
  const found: WorkspacePackage[] = []
  for (const group of readdirSync(packages).sort()) {
    const groupDir = join(packages, group)
    if (!statSync(groupDir).isDirectory()) continue
    for (const directory of readdirSync(groupDir).sort()) {
      const packageDir = join(groupDir, directory)
      const manifest = join(packageDir, 'package.json')
      const name = packageName(manifest)
      if (name === undefined || !name.startsWith(PREFIX)) continue
      if (existsSync(join(packageDir, 'src'))) found.push({ group, directory, name, manifest })
    }
  }
  return found
}

/**
 * Collect every package the removed wildcards could resolve.
 *
 * A wildcard substituted the specifier's suffix into `packages/<group>/<suffix>/src`,
 * so it only ever resolved a package whose declared name is exactly
 * `@deepseek-ai/dsh-<directory>`. Packages named after something other than
 * their directory already carry a hand-written alias and are skipped here.
 *
 * @returns Aliases sorted by specifier.
 * @throws When two package directories claim one specifier, which the removed
 * wildcards resolved by group order and an explicit map cannot express.
 */
export function collectPackageAliases(): PackageAlias[] {
  const bySpecifier = new Map<string, PackageAlias & { directory: string }>()
  for (const { group, directory, name } of workspacePackages()) {
    if (name !== `${PREFIX}${directory}`) continue
    const previous = bySpecifier.get(name)
    if (previous !== undefined) {
      throw new Error(
        `gen-tsconfig-paths: ${name} is claimed by packages/${previous.directory} and packages/${group}/${directory}; `
        + 'an explicit alias cannot express the group-order tiebreak the wildcard used.',
      )
    }
    bySpecifier.set(name, {
      specifier: name,
      source: `./packages/${group}/${directory}/src`,
      directory: `${group}/${directory}`,
    })
  }
  return [...bySpecifier.values()]
    .map(({ specifier, source }) => ({ specifier, source }))
    .sort((left, right) => left.specifier.localeCompare(right.specifier))
}

/**
 * Collect every workspace package the aliases must cover.
 *
 * Unlike {@link collectPackageAliases} this keeps packages whose name does not
 * match their directory. The generator cannot map those — only a hand-written
 * alias can — but they still have to be mapped by something, because deleting
 * the group wildcards removed the fallback that used to catch them.
 *
 * @returns Declared names of every `@deepseek-ai/dsh-` package carrying a `src` directory.
 */
export function collectPackageNames(): string[] {
  return workspacePackages()
    .map(({ name }) => name)
    .sort((left, right) => left.localeCompare(right))
}

/**
 * Collect every export subpath that resolves to a source file.
 *
 * A package publishes its own modules through `exports`, whose targets are built
 * `lib/` paths. Resolving such a specifier through `exports` therefore needs
 * build output that a clean checkout does not have, so the alias points at the
 * source file the target is compiled from instead. Subpaths whose target has no
 * source file — the Typert-generated `/remote` and `/typert` faces — stay
 * unmapped, because there is no source for them to resolve to.
 *
 * A Host subpath that Client source imports stays unmapped too. Nothing
 * redirects Client projects to declarations the way `tsconfig.host.check.json`
 * redirects the Host aggregate, so such an alias would make a Client project
 * compile Host source that its own project does not list — TS6307 — instead of
 * resolving through `exports` to the built declaration.
 *
 * @returns Aliases sorted by specifier.
 */
export function collectSubpathAliases(): PackageAlias[] {
  const aliases: PackageAlias[] = []
  const clientProjects = clientDirectories()
  const clientImports = clientImportedSubpaths(clientProjects)
  for (const { group, directory, name, manifest } of workspacePackages()) {
    const exportsField = readManifest(manifest)?.exports
    if (typeof exportsField !== 'object' || exportsField === null) continue
    const packageDir = `packages/${group}/${directory}`
    const clientOwned = clientProjects.some(project => packageDir === project || packageDir.startsWith(`${project}/`))
    for (const [subpath, entry] of Object.entries(exportsField as Record<string, unknown>)) {
      // A pattern names a family of files, which one alias cannot express.
      if (!subpath.startsWith('./') || subpath === './' || subpath.includes('*')) continue
      const specifier = `${name}/${subpath.slice('./'.length)}`
      if (!clientOwned && clientImports.has(specifier)) continue
      const target = exportTarget(entry)
      if (target === undefined) continue
      const source = sourceFileOf(join(ROOT, packageDir), target)
      if (source === undefined) continue
      aliases.push({ specifier, source: `./${packageDir}/${source}` })
    }
  }
  return aliases.sort((left, right) => left.specifier.localeCompare(right.specifier))
}

/** Config listing every project the Client aggregate compiles. */
const CLIENT_AGGREGATE = join(ROOT, 'tsconfig.client.json')

/**
 * Read the directories the Client aggregate compiles.
 * @returns Repository-relative project directories, such as `packages/client/ui-chat` or `apps/web`.
 */
function clientDirectories(): string[] {
  const parsed = ts.parseConfigFileTextToJson(CLIENT_AGGREGATE, readFileSync(CLIENT_AGGREGATE, 'utf8'))
  if (parsed.error !== undefined) {
    throw new Error(`gen-tsconfig-paths: ${CLIENT_AGGREGATE}: ${ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n')}`)
  }
  const references: unknown = (parsed.config as { references?: unknown } | undefined)?.references
  if (!Array.isArray(references)) return []
  const directories: string[] = []
  for (const reference of references as ReadonlyArray<{ path?: unknown }>) {
    if (typeof reference.path !== 'string') continue
    directories.push(reference.path.replace(/^\.\//, '').replace(/\/tsconfig[^/]*\.json$/, ''))
  }
  return directories
}

/** Specifier forms a source file may import a workspace subpath with. */
const IMPORT_SPECIFIER = /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)['"](@deepseek-ai\/dsh-[^'"]+\/[^'"]+)['"]/g

/**
 * Collect the workspace subpaths Client projects import.
 * @param clientProjects - repository-relative directories the Client aggregate compiles.
 * @returns Specifiers that include a subpath, such as `@deepseek-ai/dsh-graph-projection/types`.
 */
export function clientImportedSubpaths(clientProjects: readonly string[]): Set<string> {
  const imported = new Set<string>()
  for (const project of clientProjects) {
    for (const file of sourceFiles(join(ROOT, project))) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(IMPORT_SPECIFIER)) {
        const specifier = match[1]
        if (specifier !== undefined) imported.add(specifier)
      }
    }
  }
  return imported
}

/** Source file extensions the import scan reads. */
const SOURCE_EXTENSIONS = ['.ts', '.tsx'] as const

/**
 * Walk one project directory for the source files it may import from.
 * @param directory - absolute project directory, absent when the project has no source tree of its own.
 * @returns Absolute paths of its TypeScript sources, in a stable order.
 */
function sourceFiles(directory: string): string[] {
  if (!existsSync(directory)) return []
  const found: string[] = []
  for (const entry of readdirSync(directory).sort()) {
    if (entry === 'node_modules' || entry === 'lib') continue
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path))
    else if (SOURCE_EXTENSIONS.some(extension => entry.endsWith(extension))) found.push(path)
  }
  return found
}

/** Condition keys an `exports` entry nests its file under, in the order this generator reads them. */
const TARGET_CONDITIONS = ['types', 'default', 'import', 'node', 'browser'] as const

/**
 * Pick the file one `exports` entry names.
 * @param entry - one `exports` member's value.
 * @returns The target path, or undefined when the entry names no file.
 */
function exportTarget(entry: unknown): string | undefined {
  if (typeof entry === 'string') return entry
  if (typeof entry !== 'object' || entry === null) return undefined
  const record = entry as Record<string, unknown>
  for (const condition of TARGET_CONDITIONS) {
    const target = exportTarget(record[condition])
    if (target !== undefined) return target
  }
  return undefined
}

/** Build-output prefixes an `exports` target uses before the source-relative path. */
const BUILD_PREFIXES = ['./lib/types/', './lib/'] as const

/** Source file suffixes probed for the module one build target compiles from, in resolution order. */
const SOURCE_PROBES = ['.ts', '.tsx', '/index.ts', '/index.tsx'] as const

/**
 * Locate the source file one built export target compiles from.
 * @param packageDir - absolute package directory.
 * @param target - the entry's file path, relative to the package.
 * @returns The package-relative source file, or undefined when the target names generated output.
 */
function sourceFileOf(packageDir: string, target: string): string | undefined {
  const prefix = BUILD_PREFIXES.find(candidate => target.startsWith(candidate))
  if (prefix === undefined) return undefined
  const relative = target.slice(prefix.length).replace(/\.(d\.ts|js|mjs|cjs)$/, '')
  for (const probe of SOURCE_PROBES) {
    const candidate = `src/${relative}${probe}`
    if (existsSync(join(packageDir, candidate))) return candidate
  }
  return undefined
}

/**
 * Read every `@deepseek-ai` specifier a config maps, generated region included.
 * @param text - `tsconfig.base.json` contents.
 * @returns Mapped specifiers, pattern keys that carry a `*` among them.
 */
export function mappedSpecifiers(text: string): Set<string> {
  const keys = new Set<string>()
  for (const match of text.matchAll(/^\s*"(@deepseek-ai\/[^"]+)":/gm)) {
    const key = match[1]
    if (key !== undefined) keys.add(key)
  }
  return keys
}

/**
 * Report packages that no alias maps.
 *
 * A package missing from `paths` still resolves — through the workspace symlink
 * and the package's own `exports` — but to built `lib/` output rather than to
 * source, which is the artifact-plane leak the explicit aliases exist to avoid.
 * Naming it here turns that into a gate failure instead of a silent difference.
 *
 * @param packages - every workspace package that needs an alias.
 * @param mapped - specifiers the config maps.
 * @returns Unmapped package names, in the order given.
 */
export function uncoveredPackages(
  packages: readonly string[],
  mapped: ReadonlySet<string>,
): string[] {
  return packages.filter(name => !mapped.has(name))
}

/**
 * Report export subpaths that no alias maps.
 *
 * A subpath missing from `paths` resolves through the package's own `exports`
 * to built `lib/` output, so a suite that imports it cannot run on a checkout
 * where nothing was built. Naming it here fails the gate instead.
 *
 * @param subpaths - every source-backed subpath specifier.
 * @param mapped - specifiers the config maps, pattern keys included.
 * @returns Unmapped subpath specifiers, in the order given.
 */
export function uncoveredSubpaths(
  subpaths: readonly string[],
  mapped: ReadonlySet<string>,
): string[] {
  return subpaths.filter(specifier => !mapped.has(specifier) && !patternMaps(specifier, mapped))
}

/**
 * Decide whether one of the config's pattern keys maps a specifier.
 * @param specifier - subpath specifier to resolve.
 * @param mapped - specifiers the config maps, pattern keys included.
 * @returns Whether a `*` key matches and substitutes the specifier's suffix.
 */
function patternMaps(specifier: string, mapped: ReadonlySet<string>): boolean {
  for (const key of mapped) {
    const star = key.indexOf('*')
    if (star < 0) continue
    const prefix = key.slice(0, star)
    const suffix = key.slice(star + 1)
    if (specifier.startsWith(prefix) && specifier.endsWith(suffix) && specifier.length >= prefix.length + suffix.length) {
      return true
    }
  }
  return false
}

/**
 * Render the generated region's alias lines.
 * @param aliases - packages to map, in emission order.
 * @param handWritten - specifiers already mapped outside the region; a duplicate key would shadow one silently.
 * @returns The region body, one JSON member per line.
 */
export function renderAliases(aliases: readonly PackageAlias[], handWritten: ReadonlySet<string>): string {
  const lines: string[] = []
  for (const alias of aliases) {
    if (!handWritten.has(alias.specifier)) {
      lines.push(`      ${JSON.stringify(alias.specifier)}: [${JSON.stringify(alias.source)}]`)
    }
  }
  // The region closes `paths`, so the last member carries no trailing comma.
  return lines.join(',\n')
}

/**
 * Replace the generated region of a config's text.
 * @param text - current `tsconfig.base.json` contents.
 * @param body - rendered alias lines.
 * @returns The updated contents.
 * @throws When the markers are missing or out of order.
 */
export function writeRegion(text: string, body: string): string {
  const begin = text.indexOf(BEGIN)
  const end = text.indexOf(END)
  if (begin < 0 || end < begin) {
    throw new Error(`gen-tsconfig-paths: ${CONFIG} is missing the generated-region markers.`)
  }
  return `${text.slice(0, begin)}${BEGIN}\n${body}\n${END}${text.slice(end + END.length)}`
}

/**
 * Parse the config's `paths` keys, ignoring the generated region.
 * @param text - current `tsconfig.base.json` contents.
 * @returns Specifiers mapped by hand.
 */
function handWrittenSpecifiers(text: string): Set<string> {
  const begin = text.indexOf(BEGIN)
  const end = text.indexOf(END)
  const outside = begin < 0 || end < begin ? text : text.slice(0, begin) + text.slice(end)
  const keys = new Set<string>()
  for (const match of outside.matchAll(/^\s*"(@deepseek-ai\/[^"]+)":/gm)) {
    const key = match[1]
    if (key !== undefined) keys.add(key)
  }
  return keys
}

/** Everything one generator run judges. */
export interface GeneratorRun {
  /** Absolute path of the config to judge and, unless checking, rewrite. */
  readonly config: string
  /** Whether to report drift instead of writing it. */
  readonly check: boolean
  /** Every workspace package that needs an alias, generated or hand-written. */
  readonly packages: readonly string[]
  /** Specifiers of the export subpaths the run collected aliases for. */
  readonly subpaths: readonly string[]
  /** Aliases the run would write into the generated region. */
  readonly aliases: readonly PackageAlias[]
}

/** What one generator run decided. */
export interface GeneratorOutcome {
  /** The single message the run reports. */
  readonly message: string
  /** Zero when the config is current or was written; 1 when the run reported a problem. */
  readonly exitCode: number
}

/**
 * Judge one config against the aliases a run collected, and repair it when the
 * run may write.
 *
 * A package can still stop a run: its name does not match its directory, so no
 * generated alias covers it and writing would not help. An export subpath
 * cannot, because every specifier in `subpaths` was collected alongside the
 * alias that maps it — a subpath the committed config leaves out is drift, and
 * the write is what repairs it. `--check` therefore names the subpaths a
 * regeneration would add, which plain drift output would not.
 *
 * @param run - config path, mode, and the packages and aliases to judge.
 * @returns The message and exit code the run reports.
 * @throws When the config is unreadable or lacks the generated-region markers.
 */
export function runGenerator(run: GeneratorRun): GeneratorOutcome {
  const current = readFileSync(run.config, 'utf8')
  const next = writeRegion(current, renderAliases(run.aliases, handWrittenSpecifiers(current)))
  // Judged against the config this run would write, because a package the
  // generator cannot map needs a hand-written alias, not a rewrite.
  const uncovered = uncoveredPackages(run.packages, mappedSpecifiers(next))
  if (uncovered.length > 0) {
    return {
      exitCode: 1,
      message: 'gen-tsconfig-paths: no alias maps '
        + `${uncovered.join(', ')}; add a hand-written entry, because a package named after `
        + 'something other than its directory cannot be generated.',
    }
  }
  if (current === next) {
    return { exitCode: 0, message: 'gen-tsconfig-paths: tsconfig.base.json package aliases are current.' }
  }
  if (run.check) {
    // Judged against the committed config, so the report names the subpaths a
    // regeneration would add instead of only that something drifted.
    const missingSubpaths = uncoveredSubpaths(run.subpaths, mappedSpecifiers(current))
    return {
      exitCode: 1,
      message: missingSubpaths.length === 0
        ? 'gen-tsconfig-paths: tsconfig.base.json is stale; run `pnpm run gen-tsconfig-paths`.'
        : 'gen-tsconfig-paths: tsconfig.base.json is stale, and no alias maps the export subpaths '
          + `${missingSubpaths.join(', ')}; run \`pnpm run gen-tsconfig-paths\`, because a subpath `
          + 'without one resolves to built output that a clean checkout does not have.',
    }
  }
  writeFileSync(run.config, next)
  return { exitCode: 0, message: 'gen-tsconfig-paths: rewrote tsconfig.base.json package aliases.' }
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const subpathAliases = collectSubpathAliases()
  const outcome = runGenerator({
    config: CONFIG,
    check: process.argv.includes('--check'),
    packages: collectPackageNames(),
    subpaths: subpathAliases.map(({ specifier }) => specifier),
    aliases: [...collectPackageAliases(), ...subpathAliases],
  })
  if (outcome.exitCode === 0) console.log(outcome.message)
  else console.error(outcome.message)
  process.exitCode = outcome.exitCode
}
