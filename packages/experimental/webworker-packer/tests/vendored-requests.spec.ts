/**
 * A request the image cannot resolve fails the pack for a package this
 * repository owns, and stays a loud runtime failure for vendored third-party
 * code, whose platform branches the worker may never evaluate.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, type TestContext } from 'vitest'
import { packVfsImage, type PackOptions } from '../src/pack.ts'

const SUBJECT = '@deepseek-ai/dsh-image-vendored-fixture'

/** One workspace package whose entry asks for a Node builtin the worker never registers. */
function fixture(test: TestContext): PackOptions {
  const root = mkdtempSync(join(tmpdir(), 'dsh-image-vendored-'))
  test.onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const directory = join(root, 'package')
  mkdirSync(join(directory, 'lib'), { recursive: true })
  writeFileSync(join(directory, 'package.json'), JSON.stringify({
    name: SUBJECT,
    type: 'module',
    files: ['lib'],
    exports: { '.': { types: './lib/index.d.ts', default: './lib/index.js' } },
  }))
  writeFileSync(join(directory, 'lib/index.js'), "import process from 'node:process'\nexport const pid = process.pid\n")
  writeFileSync(join(directory, 'lib/index.d.ts'), 'export declare const pid: number')
  return {
    profile: 'vendored-check',
    roster: [SUBJECT],
    workspaces: new Map([[SUBJECT, directory]]),
    resolveFrom: root,
    entries: [],
  }
}

it('fails the pack on an unresolvable request from a workspace package this repository owns', (test) => {
  expect(() => packVfsImage(fixture(test))).toThrow(/1 unresolvable module request\(s\)/u)
})

it('tolerates the same request from a vendored package', (test) => {
  const result = packVfsImage({ ...fixture(test), vendored: new Set([SUBJECT]) })
  expect(result.unresolvedExternalRequests).toEqual([`node_modules/${SUBJECT}/lib/index.js: "node:process"`])
})
