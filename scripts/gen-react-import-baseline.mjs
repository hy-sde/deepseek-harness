/**
 * Generate scripts/react-import-baseline.json: per-file React import-line
 * counts over the client source tree (packages/client package src
 * directories, packages/client/web/src, apps/web/src). The count gate
 * `verify-client-react-imports` fails on files whose count grows past the
 * baseline; regenerate only when a wave intentionally moves it.
 *
 * Run: node scripts/gen-react-import-baseline.mjs            (rewrite the baseline file in place)
 *      node scripts/gen-react-import-baseline.mjs --check    (diff vs baseline)
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const baselinePath = resolve(here, 'react-import-baseline.json')
const check = process.argv.includes('--check')
const pattern = String.raw`from ['"](?:react|react/jsx-runtime|react-dom|react-dom/client)['"]|@tanstack/react-virtual`

const out = execFileSync('rg', ['-l', pattern, 'packages/client', 'apps/web', '--glob', '**/src/**', '--glob', '!**/tests/**', '--glob', '!**/*.css'], { encoding: 'utf8' })
const files = out.trim().split('\n').filter(Boolean)
const counts = {}
for (const file of files) {
  counts[file] = Number(execFileSync('rg', ['-c', pattern, file], { encoding: 'utf8' }).trim())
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
  console.log(`wrote ${baselinePath} (${Object.keys(counts).length} files)`)
  process.exit(0)
}

const current = readFileSync(baselinePath, 'utf8')
if (current === next) {
  console.log('react-import baseline up to date')
  process.exit(0)
}
console.error('react-import baseline is stale; run `pnpm run gen-react-import-baseline` after a wave-authorized change')
process.exit(1)
