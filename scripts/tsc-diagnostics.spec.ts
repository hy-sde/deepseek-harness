import { describe, expect, it } from 'vitest'
import { packageOfPath, readTscDiagnostics } from './tsc-diagnostics.ts'

const cwd = '/repo'

describe('readTscDiagnostics', () => {
  it('keeps a diagnostic whole with the file it was reported in', () => {
    const output = [
      ".node-next-types-ab12/node_modules/@deepseek-ai/dsh-client-ui-slots/lib/types/index.d.ts(3,1): error TS2307: Cannot find module 'x'.",
      '.node-next-types-ab12/node_modules/@deepseek-ai/dsh-client-ui-slots/node_modules/@effect/ui/src/Component.ts(13,3): error TS2589: Type instantiation is excessively deep.',
      '  The expected type comes from property \'props\' declared here on type \'IntrinsicAttributes\'.',
      '',
    ].join('\n')

    const diagnostics = readTscDiagnostics(output, cwd)

    expect(diagnostics).toHaveLength(2)
    expect(diagnostics[0]?.file).toBe(`${cwd}/.node-next-types-ab12/node_modules/@deepseek-ai/dsh-client-ui-slots/lib/types/index.d.ts`)
    expect(diagnostics[0]?.text).toBe(".node-next-types-ab12/node_modules/@deepseek-ai/dsh-client-ui-slots/lib/types/index.d.ts(3,1): error TS2307: Cannot find module 'x'.")
    expect(diagnostics[1]?.text).toBe([
      '.node-next-types-ab12/node_modules/@deepseek-ai/dsh-client-ui-slots/node_modules/@effect/ui/src/Component.ts(13,3): error TS2589: Type instantiation is excessively deep.',
      '  The expected type comes from property \'props\' declared here on type \'IntrinsicAttributes\'.',
    ].join('\n'))
  })

  it('reports a diagnostic about the project itself without a file', () => {
    const diagnostics = readTscDiagnostics('error TS5083: Cannot read file tsconfig.json.\n', cwd)

    expect(diagnostics).toEqual([{ file: undefined, text: 'error TS5083: Cannot read file tsconfig.json.' }])
  })

  it('reads no diagnostics from an empty run', () => {
    expect(readTscDiagnostics('', cwd)).toEqual([])
  })
})

describe('packageOfPath', () => {
  it('names the innermost installed package of a nested install', () => {
    expect(packageOfPath('/repo/.node-next-types-ab12/node_modules/@deepseek-ai/dsh-api-remote-access/node_modules/@deepseek-ai/dsh-client-ui-slots/node_modules/@effect/ui/src/html/Markdown.ts'))
      .toBe('@effect/ui')
  })

  it('names an unscoped package beside a scoped one under the same spelling', () => {
    expect(packageOfPath('/repo/node_modules/effect/dist/index.d.ts')).toBe('effect')
    expect(packageOfPath('/repo/node_modules/@types/node/index.d.ts')).toBe('@types/node')
  })

  it('has no package for a path outside node_modules', () => {
    expect(packageOfPath('/repo/packages/client/ui-slots/lib/types/index.d.ts')).toBeUndefined()
    expect(packageOfPath('/repo/node_modules')).toBeUndefined()
  })
})
