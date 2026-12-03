/**
 * Generate scripts/react-import-baseline.json: per-file React import-line
 * counts over the client source tree (packages/client package src
 * directories, packages/client/web/src, apps/web/src). The count gate
 * `verify-client-react-imports` fails on files whose count grows past the
 * baseline; regenerate only when a wave intentionally moves it.
 *
 * File discovery and counting mirror scripts/verify-client-react-imports.ts
 * (pure node:fs/globSync — no external tools).
 *
 * Run: node scripts/gen-react-import-baseline.mjs            (rewrite the baseline file in place)
 *      node scripts/gen-react-import-baseline.mjs --check    (diff vs baseline)
 */
import { readFileSync, writeFileSync, globSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const baselinePath = resolve(here, 'react-import-baseline.json')
const check = process.argv.includes('--check')
const pattern = String.raw`\bimport\s[^;]*from ['"](?:react|react/jsx-runtime|react-dom|react-dom/client)['"]|\bimport\s[^;]*['"]@tanstack/react-virtual['"]`
const REACT_IMPORT = new RegExp(pattern)

const counts = {}
for (const root of ['packages/client', 'apps/web']) {
  const files = globSync(`${root}/**/src/**/*.{ts,tsx}`, { nodir: true })
  for (const raw of files) {
    const file = raw.split(sep).join('/')
    if (file.includes('.legacy.')) continue
    const found = readFileSync(file, 'utf8').split('\n').filter(line => REACT_IMPORT.test(line)).length
    if (found > 0) counts[file] = found
  }
}
const keys = Object.keys(counts).sort()
const body = keys.map(key => `    ${JSON.stringify(key)}: ${counts[key]}`).join(',\n')
const next = `{
  "files": {
${body}
  }
}
`

if (!check) {
  writeFileSync(baselinePath, next)
  console.log(`gen-react-import-baseline: wrote ${baselinePath} (${Object.keys(counts).length} files)`)
  process.exit(0)
}

const current = readFileSync(baselinePath, 'utf8')
if (current === next) {
  console.log('gen-react-import-baseline: react-import-baseline.json is current.')
  process.exit(0)
}

console.error('gen-react-import-baseline: react-import-baseline.json is stale; changes beyond the recomputed counts:')
const currentFiles = JSON.parse(current)
for (const file of Object.keys({ ...currentFiles.files, ...counts })) {
  const before = currentFiles.files[file]
  const after = counts[file]
  if (before === after) continue
  if (before === undefined) console.error(`  ${file}: added row (${after} import line(s))`)
  else if (after === undefined) console.error(`  ${file}: row removed`)
  else console.error(`  ${file}: ${before} -> ${after} import line(s)`)
}
console.error('  run `node scripts/gen-react-import-baseline.mjs` to regenerate, then commit the result.')
process.exitCode = 1
