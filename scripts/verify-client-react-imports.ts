/**
 * Fail when new React imports appear under the client source tree
 * (packages/client package src directories, packages/client/web/src, and
 * apps/web/src). The Effect UI migration
 * (docs/effect-ui-migration/MIGRATION-MAP.md) removes React from the client
 * tree; this gate keeps the tree from backsliding between waves.
 *
 * Baseline: scripts/react-import-baseline.json (per-file import-line counts at
 * the close-out start; regenerate only when a wave intentionally moves it —
 *   node scripts/gen-react-import-baseline.mjs
 * rewrites the baseline file in place).
 *
 * Run: pnpm exec tsx scripts/verify-client-react-imports.ts
 */
import { readFileSync, globSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import process from 'node:process'

interface BaselineFile {
  readonly files: Readonly<Record<string, number>>
}

const roots = ['packages/client', 'apps/web']
const baselinePath = resolve(import.meta.dirname, 'react-import-baseline.json')
const baseline = (JSON.parse(readFileSync(baselinePath, 'utf8')) as BaselineFile).files

const REACT_IMPORT =
  /\bimport\s[^;]*from\s+['"](?:react|react\/jsx-runtime|react-dom|react-dom\/client)['"]|\bimport\s[^;]*['"]@tanstack\/react-virtual['"]/

interface Violation {
  file: string
  found: number
  baseline: number
}

function countReactImports(file: string): number {
  const source = readFileSync(file, 'utf8')
  return source.split('\n').filter(line => REACT_IMPORT.test(line)).length
}

const violations: Violation[] = []
for (const root of roots) {
  const files = globSync(`${root}/**/src/**/*.{ts,tsx}`, { exclude: d => String(d).split(sep).includes('node_modules') })
  for (const raw of files) {
    const file = raw.split(sep).join('/')
    if (file.includes('.legacy.')) continue
    const found = countReactImports(file)
    const allowed = baseline[file] ?? 0
    if (found > allowed) violations.push({ file, found, baseline: allowed })
  }
}

if (violations.length === 0) {
  console.log(`verify-client-react-imports: OK (${Object.keys(baseline).length} baseline files)`)
} else {
  console.error('verify-client-react-imports: new React imports beyond the baseline:')
  for (const v of violations) {
    console.error(`  ${v.file}: ${v.found} React import line(s), baseline ${v.baseline}`)
  }
  console.error(`  ${violations.length} file(s) over baseline. Port the file to Effect UI and drop its baseline row, or (wave-authorized) regenerate the baseline.`)
  process.exitCode = 1
}
