/**
 * Read the diagnostics a `tsc --pretty false` run printed, keeping each one whole with the file it
 * was reported in, so a gate can tell a fault in the repository's own files from a fault inside a
 * dependency's sources.
 *
 * `skipLibCheck` excludes third-party declarations from a check, yet a dependency that publishes
 * TypeScript sources escapes it: TypeScript checks `.ts` files under `node_modules` whatever that
 * option says. A gate that type-checks built declarations therefore reads diagnostics through this
 * module and keeps only the ones its own files raised.
 * @module tsc-diagnostics
 */

import { resolve } from 'node:path'

/** One printed compiler diagnostic. */
export interface TscDiagnostic {
  /** File the compiler reported, resolved against the directory the compiler ran in; absent for a diagnostic about the project itself. */
  readonly file: string | undefined
  /** Every printed line of the diagnostic, its own line first and any message continuation after it. */
  readonly text: string
}

const locationPattern = /^(.+)\(\d+,\d+\): (?:error|warning) TS\d+: /u
const projectPattern = /^(?:error|warning) TS\d+: /u
const nodeModulesSegment = 'node_modules'

/**
 * Split a compiler run's output into diagnostics.
 * @param output - Standard output and standard error of the run, as `--pretty false` printed them.
 * @param cwd - Directory the compiler ran in; printed relative file paths resolve against it.
 * @returns One entry per diagnostic, in printed order.
 */
export function readTscDiagnostics(output: string, cwd: string): TscDiagnostic[] {
  const diagnostics: { file: string | undefined; lines: string[] }[] = []
  for (const line of output.split('\n')) {
    if (line.trim() === '') continue
    const located = locationPattern.exec(line)
    if (located !== null) {
      diagnostics.push({ file: resolve(cwd, located[1] ?? ''), lines: [line] })
      continue
    }
    if (projectPattern.test(line)) {
      diagnostics.push({ file: undefined, lines: [line] })
      continue
    }
    diagnostics.at(-1)?.lines.push(line)
  }
  return diagnostics.map(diagnostic => ({ file: diagnostic.file, text: diagnostic.lines.join('\n') }))
}

/**
 * Name the package a path inside an installed `node_modules` belongs to.
 * @param file - Absolute path of a file the compiler reported.
 * @returns The package name after the innermost `node_modules` directory, or undefined when the path holds none.
 */
export function packageOfPath(file: string): string | undefined {
  const segments = file.split(/[\\/]/u)
  const anchor = segments.lastIndexOf(nodeModulesSegment)
  if (anchor === -1) return undefined
  const [first, second] = segments.slice(anchor + 1)
  if (first === undefined) return undefined
  return first.startsWith('@') && second !== undefined ? `${first}/${second}` : first
}
