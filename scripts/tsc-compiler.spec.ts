import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, onTestFinished } from 'vitest'
import { removeFixtureSafely } from './test-fixture-cleanup.ts'
import { consumerGateTscSpawn, crossCheckTscSelection, readTsforkStamp, resolveTscCompiler, tscSpawn } from './tsc-compiler.ts'

const root = resolve(import.meta.dirname, '..')
const stockEntry = fileURLToPath(import.meta.resolve('typescript/bin/tsc'))
const typescript7Entry = join(dirname(fileURLToPath(import.meta.resolve('typescript7/package.json'))), 'bin', 'tsc')

/** Create a throwaway home directory whose parked fork binary exists as described, or not. */
function fakeHome(fork: 'executable' | 'plain-file' | 'absent'): string {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tsc-compiler-home-'))
  onTestFinished(() => { removeFixtureSafely(home) })
  if (fork !== 'absent') {
    mkdirSync(join(home, '.dsh', 'tsfork'), { recursive: true })
    writeFileSync(join(home, '.dsh', 'tsfork', 'tsc'), '#!/bin/sh\nexit 0\n')
    chmodSync(join(home, '.dsh', 'tsfork', 'tsc'), fork === 'executable' ? 0o755 : 0o644)
  }
  return home
}

describe('resolveTscCompiler', () => {
  it('selects the tsrs compiler by default even when a parked fork is present', () => {
    const compiler = resolveTscCompiler({ env: {}, home: fakeHome('executable') })
    expect(compiler.kind).toBe('tsrs')
    expect(compiler.command).toBe(process.execPath)
    expect(compiler.args).toHaveLength(1)
    expect(compiler.args[0]).toMatch(/[\\/]tsrs[\\/]bin[\\/]tsrs$/u)
    expect(resolveTscCompiler({ env: {}, home: fakeHome('absent') }).kind).toBe('tsrs')
  })

  it('requires an explicit DSH_TSC=tsfork to name a runnable fork binary', () => {
    const plainFile = fakeHome('plain-file')
    expect(() => { resolveTscCompiler({ env: { DSH_TSC: 'tsfork' }, home: plainFile }) })
      .toThrow(`tsc-compiler: DSH_TSC=tsfork requires the parked fork binary at ${join(plainFile, '.dsh', 'tsfork', 'tsc')}`)
    const directory = fakeHome('absent')
    mkdirSync(join(directory, '.dsh', 'tsfork', 'tsc'), { recursive: true })
    expect(() => { resolveTscCompiler({ env: { DSH_TSC: 'tsfork' }, home: directory }) })
      .toThrow('tsc-compiler: DSH_TSC=tsfork requires the parked fork binary at')
  })

  it.each(['stock', 'typescript'] as const)('forces the pinned stock compiler under DSH_TSC=%s even with a fork present', (selection) => {
    const compiler = resolveTscCompiler({ env: { DSH_TSC: selection }, home: fakeHome('executable') })
    expect(compiler).toEqual({ kind: 'typescript', command: process.execPath, args: [stockEntry] })
  })

  it('requires the parked fork under DSH_TSC=tsfork and never silently degrades', () => {
    expect(resolveTscCompiler({ env: { DSH_TSC: 'tsfork' }, home: fakeHome('executable') }).kind).toBe('tsfork')
    const absent = fakeHome('absent')
    expect(() => { resolveTscCompiler({ env: { DSH_TSC: 'tsfork' }, home: absent }) })
      .toThrow(`tsc-compiler: DSH_TSC=tsfork requires the parked fork binary at ${join(absent, '.dsh', 'tsfork', 'tsc')}`)
  })

  it('resolves DSH_TSC paths with ~ expansion and rejects missing binaries', () => {
    const home = fakeHome('executable')
    expect(resolveTscCompiler({ env: { DSH_TSC: '~/.dsh/tsfork/tsc' }, home }).command).toBe(join(home, '.dsh', 'tsfork', 'tsc'))
    expect(() => { resolveTscCompiler({ env: { DSH_TSC: join(home, 'nope', 'tsc') }, home }) })
      .toThrow(`tsc-compiler: DSH_TSC names a missing binary: ${join(home, 'nope', 'tsc')}`)
  })

  it('resolves the installed tsrs launcher under DSH_TSC=tsrs', () => {
    const compiler = resolveTscCompiler({ env: { DSH_TSC: 'tsrs' }, home: fakeHome('absent') })
    expect(compiler.kind).toBe('tsrs')
    expect(compiler.command).toBe(process.execPath)
    expect(compiler.args).toHaveLength(1)
    expect(compiler.args[0]).toMatch(/[\\/]tsrs[\\/]bin[\\/]tsrs$/u)
  })

  it('resolves the official TypeScript 7 launcher under DSH_TSC=typescript7', () => {
    expect(resolveTscCompiler({ env: { DSH_TSC: 'typescript7' }, home: fakeHome('absent') })).toEqual({
      kind: 'typescript7',
      command: process.execPath,
      args: [typescript7Entry],
    })
  })

  it('treats an empty DSH_TSC like the tsrs default', () => {
    expect(resolveTscCompiler({ env: { DSH_TSC: '' }, home: fakeHome('executable') }).kind).toBe('tsrs')
    expect(resolveTscCompiler({ env: { DSH_TSC: '' }, home: fakeHome('absent') }).kind).toBe('tsrs')
  })
})

describe('tscSpawn', () => {
  it('prepends the Node heap budget and stock entry for the stock compiler', () => {
    const spawn = tscSpawn(['-p', 'tsconfig.host.json'], { env: { DSH_TSC: 'stock' }, heapOldSpaceMb: 8192, home: fakeHome('absent') })
    expect(spawn).toEqual({
      kind: 'typescript',
      command: process.execPath,
      args: ['--max-old-space-size=8192', stockEntry, '-p', 'tsconfig.host.json'],
    })
  })

  it('prepends the tsrs launcher without Node heap flags', () => {
    const spawn = tscSpawn(['-b', 'tsconfig.host.json'], { env: { DSH_TSC: 'tsrs' }, heapOldSpaceMb: 8192, home: fakeHome('absent') })
    expect(spawn.kind).toBe('tsrs')
    expect(spawn.command).toBe(process.execPath)
    expect(spawn.args.slice(1)).toEqual(['-b', 'tsconfig.host.json'])
  })

  it('omits the heap flag for tsrs and never flags the fork', () => {
    const tsrs = tscSpawn(['-b', 'tsconfig.client.json'], { env: {}, home: fakeHome('absent') })
    expect(tsrs.kind).toBe('tsrs')
    expect(tsrs.args.slice(1)).toEqual(['-b', 'tsconfig.client.json'])
    const spawn = tscSpawn(['-b', 'tsconfig.client.json'], { env: { DSH_TSC: 'tsfork' }, heapOldSpaceMb: 8192, home: fakeHome('executable') })
    expect(spawn.kind).toBe('tsfork')
    expect(spawn.args).toEqual(['-b', 'tsconfig.client.json'])
  })

  it('omits the heap flag for the official TypeScript 7 compiler', () => {
    const spawn = tscSpawn(['-b', 'tsconfig.client.json'], { env: { DSH_TSC: 'typescript7' }, heapOldSpaceMb: 8192, home: fakeHome('absent') })
    expect(spawn).toEqual({ kind: 'typescript7', command: process.execPath, args: [typescript7Entry, '-b', 'tsconfig.client.json'] })
  })
})

describe('crossCheckTscSelection', () => {
  it('selects the official TypeScript 7 compiler when stock TypeScript 6 builds', () => {
    expect(crossCheckTscSelection({ env: { DSH_TSC: 'stock' }, home: fakeHome('absent') })).toBe('typescript7')
  })

  it.each([
    { name: 'default tsrs', env: {} },
    { name: 'tsrs', env: { DSH_TSC: 'tsrs' } },
    { name: 'typescript7', env: { DSH_TSC: 'typescript7' } },
    { name: 'parked fork', env: { DSH_TSC: 'tsfork' } },
  ] as const)('selects stock TypeScript 6 when %s builds', ({ env }) => {
    expect(crossCheckTscSelection({ env, home: fakeHome('executable') })).toBe('stock')
  })

  it('rejects a missing explicit compiler instead of silently falling back', () => {
    expect(() => crossCheckTscSelection({ env: { DSH_TSC: join(fakeHome('absent'), 'missing', 'tsc') }, home: fakeHome('absent') }))
      .toThrow('tsc-compiler: DSH_TSC names a missing binary')
  })
})

describe('consumerGateTscSpawn', () => {
  // A consumer-type gate compiles a temporary project that links every workspace package, which the
  // native compilers resolve link by link; the gate therefore keeps the JavaScript compiler whatever
  // the rest of the machine selects, and bounds it by a heap that fails instead of growing.
  it('starts the pinned JavaScript compiler under 8 GiB whatever DSH_TSC selects', () => {
    const previous = process.env.DSH_TSC
    process.env.DSH_TSC = 'tsrs'
    onTestFinished(() => {
      if (previous === undefined) delete process.env.DSH_TSC
      else process.env.DSH_TSC = previous
    })
    expect(consumerGateTscSpawn(['-p', 'tsconfig.json', '--pretty', 'false'])).toEqual({
      kind: 'typescript',
      command: process.execPath,
      args: ['--max-old-space-size=8192', stockEntry, '-p', 'tsconfig.json', '--pretty', 'false'],
    })
  })
})

describe('readTsforkStamp', () => {
  it('reads the first line of the VERSION stamp next to the binary', () => {
    const home = fakeHome('executable')
    const binary = join(home, '.dsh', 'tsfork', 'tsc')
    expect(readTsforkStamp(binary)).toBeNull()
    writeFileSync(join(home, '.dsh', 'tsfork', 'VERSION'), 'binary: tsc-v4 (Go TS 7.1.0-dev)\nbuilt: 2026-10-25\n')
    expect(readTsforkStamp(binary)).toBe('binary: tsc-v4 (Go TS 7.1.0-dev)')
  })

  it('treats an empty or absent stamp as null', () => {
    const home = fakeHome('executable')
    writeFileSync(join(home, '.dsh', 'tsfork', 'VERSION'), '\n')
    expect(readTsforkStamp(join(home, '.dsh', 'tsfork', 'tsc'))).toBeNull()
    expect(readTsforkStamp(join(home, 'elsewhere', 'tsc'))).toBeNull()
  })
})

describe('tsc-compiler CLI', () => {
  it('prints the selection notice and forwards the compiler exit status', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx/esm', resolve(root, 'scripts', 'tsc-compiler.ts'), '--version'], {
      encoding: 'utf8',
      env: { ...process.env, DSH_TSC: 'stock' },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toContain('tsc-compiler: stock typescript (node_modules/typescript)')
  })

  it('selects tsrs by default', () => {
    const environment: NodeJS.ProcessEnv = { ...process.env }
    delete environment.DSH_TSC
    const result = spawnSync(process.execPath, ['--import', 'tsx/esm', resolve(root, 'scripts', 'tsc-compiler.ts'), '--version'], {
      encoding: 'utf8',
      env: environment,
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toContain('tsc-compiler: tsrs (node_modules/tsrs)')
  })

  it('prints the typescript7 selection notice', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx/esm', resolve(root, 'scripts', 'tsc-compiler.ts'), '--version'], {
      encoding: 'utf8',
      env: { ...process.env, DSH_TSC: 'typescript7' },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toContain('tsc-compiler: typescript7 (node_modules/typescript7)')
  })

  it('fails when an explicit DSH_TSC selection is missing', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx/esm', resolve(root, 'scripts', 'tsc-compiler.ts'), '--version'], {
      encoding: 'utf8',
      env: { ...process.env, DSH_TSC: join(root, 'no-such-compiler') },
    })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('tsc-compiler: DSH_TSC names a missing binary')
  })
})
