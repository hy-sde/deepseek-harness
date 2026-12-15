/**
 * Resolve the TypeScript compiler behind the repository's type-check gates. The default
 * is tsrs, the Rust port of TypeScript 7.1, installed from `node_modules/tsrs` and
 * spawned through Node. The pinned stock `typescript` 6 package remains selectable for
 * the JavaScript API consumers (`scripts/compile-referenced-projects.ts`, Typert, and
 * declaration tooling) and for debugging a tsrs mismatch; it spawns through Node and
 * honors `--max-old-space-size`. A Go-native tsfork binary (the can1357 perf fork,
 * parked at `~/.dsh/tsfork/tsc`) may also be selected explicitly and spawns without
 * Node flags.
 *
 * `DSH_TSC` selects the compiler: unset, empty, or `tsrs` uses tsrs; `stock` or
 * `typescript` forces the pinned TypeScript 6 compiler; `typescript7` uses the official
 * TypeScript 7 compiler; `tsfork` requires the parked binary; any other value names a
 * fork binary path directly. An explicit selection never silently degrades — a missing
 * forced compiler is an error. Keep one compiler selection per `.tsbuildinfo` directory:
 * the builder tags its incremental state with the compiler version, so alternating
 * selections make every run cold.
 *
 * A gate that compiles a temporary consumer project of the workspace's own packages
 * does not follow the selection: it starts the pinned compiler by name through
 * {@link consumerGateTscSpawn}, because the native compilers resolve every symlinked
 * path of such a project.
 * @module tsc-compiler
 */

import { spawnSync } from 'node:child_process'
import { constants as fsConstants, accessSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Spawn specification of one resolved TypeScript compiler. */
export interface TscCompiler {
  /** Which compiler family the spawn runs. */
  readonly kind: 'tsfork' | 'tsrs' | 'typescript' | 'typescript7'
  /** Executable to spawn: the Go binary itself, or Node running the stock JS entry. */
  readonly command: string
  /** Arguments before the caller's tsc arguments: Node flags and the JS entry for stock, empty for tsfork. */
  readonly args: readonly string[]
}

/** Optional inputs of the compiler search; every field defaults to the live process value. */
export interface TscSpawnOptions {
  /** Node `--max-old-space-size` applied to the stock compiler; tsfork ignores Node heap flags. */
  readonly heapOldSpaceMb?: number | undefined
  /** Environment read for `DSH_TSC`; defaults to `process.env`. */
  readonly env?: NodeJS.ProcessEnv | undefined
  /** Home directory searched for the parked fork and `~` expansion; defaults to `os.homedir()`. */
  readonly home?: string | undefined
}

/**
 * Search for the TypeScript compiler without composing arguments.
 * @param options - Environment and home-directory overrides for the search.
 * @returns The resolved compiler kind, executable, and argument prefix.
 * @throws If `DSH_TSC` names `tsfork` or a path whose binary is missing or not executable.
 */
export function resolveTscCompiler(options: TscSpawnOptions = {}): TscCompiler {
  const home = options.home ?? homedir()
  const selection = (options.env ?? process.env).DSH_TSC
  if (selection === 'stock' || selection === 'typescript') return stockCompiler()
  if (selection === 'typescript7') return typescript7Compiler()
  if (selection === undefined || selection === '' || selection === 'tsrs') return tsrsCompiler()
  const fork = selection === 'tsfork' ? join(home, '.dsh', 'tsfork', 'tsc') : expandHome(selection, home)
  if (isExecutableFile(fork)) return { kind: 'tsfork', command: fork, args: [] }
  if (selection === 'tsfork') {
    throw new Error(`tsc-compiler: DSH_TSC=tsfork requires the parked fork binary at ${fork}`)
  }
  throw new Error(`tsc-compiler: DSH_TSC names a missing binary: ${fork}`)
}

/**
 * Compose the full spawn specification for one compiler invocation.
 * @param tscArgs - Arguments handed to the compiler itself, in `-b`/`-p` argument order.
 * @param options - Heap size for the stock compiler, plus the search overrides.
 * @returns The spawn specification; the caller spawns `command` with the joined arguments.
 * @throws If `DSH_TSC` names a compiler that is missing.
 */
export function tscSpawn(tscArgs: readonly string[], options: TscSpawnOptions = {}): TscCompiler {
  const compiler = resolveTscCompiler(options)
  if (compiler.kind === 'tsfork' || compiler.kind === 'tsrs' || compiler.kind === 'typescript7') {
    return { ...compiler, args: [...compiler.args, ...tscArgs] }
  }
  const heap = options.heapOldSpaceMb === undefined ? [] : [`--max-old-space-size=${String(options.heapOldSpaceMb)}`]
  return { ...compiler, args: [...heap, ...compiler.args, ...tscArgs] }
}

/**
 * Read the build stamp parked next to a tsfork binary (`<dir>/VERSION`), if any.
 * @param binary - Path of the tsfork binary.
 * @returns The stamp's first line, or `null` when the stamp is absent or empty.
 */
export function readTsforkStamp(binary: string): string | null {
  try {
    const stamp = readFileSync(join(dirname(binary), 'VERSION'), 'utf8').trim()
    return stamp === '' ? null : stamp.split('\n')[0]?.trim() || null
  } catch {
    return null
  }
}

/**
 * Compose the spawn of a gate's consumer-project compilation, which always runs the pinned
 * JavaScript compiler whatever `DSH_TSC` selects elsewhere: a temporary project that links
 * every workspace package as a symlink, as a consumer-type gate builds, makes each of the
 * native compilers resolve a path per link and grow past the memory of a development
 * machine, where the JavaScript compiler deduplicates packages by name and version. The
 * 8 GiB heap stops an exhausted compile loudly instead of letting it grow.
 * @param tscArgs - Arguments handed to the compiler, in `-p`/`-b` argument order.
 * @returns The stock spawn specification, run under the 8 GiB Node old-space limit.
 */
export function consumerGateTscSpawn(tscArgs: readonly string[]): TscCompiler {
  return tscSpawn(tscArgs, { env: { DSH_TSC: 'stock' }, heapOldSpaceMb: 8192 })
}

/**
 * Select the official compiler of the other TypeScript major than the one that builds on this
 * machine: the official TypeScript 7 compiler when stock TypeScript 6 builds, and TypeScript 6 for
 * the TypeScript 7 implementations (`typescript7`, `tsrs`, `tsfork`, and a fork path).
 * @param options - Environment and home-directory overrides for the compiler that builds.
 * @returns The `DSH_TSC` selection a cross-check command writes into its environment before it
 *   resolves its steps.
 * @throws If `DSH_TSC` names a compiler that is missing.
 */
export function crossCheckTscSelection(options: TscSpawnOptions = {}): 'stock' | 'typescript7' {
  return resolveTscCompiler(options).kind === 'typescript' ? 'typescript7' : 'stock'
}

function typescript7Compiler(): TscCompiler {
  const manifest = fileURLToPath(import.meta.resolve('typescript7/package.json'))
  return { kind: 'typescript7', command: process.execPath, args: [join(dirname(manifest), 'bin', 'tsc')] }
}

function tsrsCompiler(): TscCompiler {
  const manifest = fileURLToPath(import.meta.resolve('tsrs/package.json'))
  return { kind: 'tsrs', command: process.execPath, args: [join(dirname(manifest), 'bin', 'tsrs')] }
}

function stockCompiler(): TscCompiler {
  return { kind: 'typescript', command: process.execPath, args: [fileURLToPath(import.meta.resolve('typescript/bin/tsc'))] }
}

function expandHome(path: string, home: string): string {
  if (path === '~') return home
  if (path.startsWith('~/')) return join(home, path.slice(2))
  return path
}

function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

if (import.meta.main) {
  // The CLI replaces the direct `node --max-old-space-size=… typescript/bin/tsc` script
  // segments; 8192 matches the heap every current caller passed to the stock compiler.
  const invocation = tscSpawn(process.argv.slice(2), { heapOldSpaceMb: 8192 })
  console.error(selectionNotice(invocation))
  const result = spawnSync(invocation.command, [...invocation.args], { stdio: 'inherit' })
  if (result.error !== undefined) throw result.error
  process.exitCode = result.status ?? 1
}

function selectionNotice(compiler: TscCompiler): string {
  if (compiler.kind === 'typescript') return 'tsc-compiler: stock typescript (node_modules/typescript)'
  if (compiler.kind === 'typescript7') return 'tsc-compiler: typescript7 (node_modules/typescript7)'
  if (compiler.kind === 'tsrs') return 'tsc-compiler: tsrs (node_modules/tsrs)'
  const stamp = readTsforkStamp(compiler.command)
  return `tsc-compiler: tsfork${stamp === null ? '' : ` ${stamp}`} (${compiler.command})`
}
