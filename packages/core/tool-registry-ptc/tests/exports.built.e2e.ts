/** The published entry loads the PTC root plugin, whose run_code entry shares configuration and error identities with it. */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'

const packageRoot = fileURLToPath(new URL('..', import.meta.url))
const entryBundle = fileURLToPath(new URL('../lib/index.js', import.meta.url))
const execFileAsync = promisify(execFile)
const probe = String.raw`
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import * as ptc from '@deepseek-ai/dsh-tool-registry-ptc'
import { PtcRuntime } from '@deepseek-ai/dsh-ptc-runtime'
import Tools, { RUN_CODE_NAME, defineTool } from '@deepseek-ai/dsh-tools'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'

await assert.rejects(import('@deepseek-ai/dsh-tool-registry-ptc/run-code'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
assert.equal(Object.hasOwn(ptc, 'PtcToolRegistry'), false)
assert.equal(Object.hasOwn(ptc, 'createRunCodeTool'), false)
assert.equal(Object.hasOwn(ptc, 'jsonSchemaToPy'), false)
assert.equal(Object.hasOwn(ptc, 'renderToolsSdkPy'), false)
assert.deepEqual(ptc.Config({}), { maxSubCallsPerMinute: 1024, maxParallelSubCalls: 10 })

let behavior = async () => ({ output: [], error: { kind: 'exception', message: 'probe failure' } })
class ProbeRuntime extends PtcRuntime {
  language = 'typescript'
  isolation = 'probe'
  programFormat = 'repl'
  resolve(request) { return { ...request, cwd: process.cwd(), timeoutMs: 60000 } }
  async run(spec) { return behavior(spec) }
}

const ctx = new Context()
try {
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(ProbeRuntime)
  await ctx.plugin(ptc)
  // A registration becomes a program binding, never a directly callable entry.
  const capability = defineTool({
    name: 'private_probe', description: 'Probe private binding.', parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute() { return 'private result' },
  })
  ctx.tools.register(capability)
  const definition = ctx.tools.get(RUN_CODE_NAME)
  assert.equal(definition.name, RUN_CODE_NAME)
  assert.deepEqual(ctx.tools.getAll(), [definition])
  assert.equal(ctx.tools.get('private_probe'), undefined)
  const execution = {
    name: RUN_CODE_NAME, callId: 'probe', rootCallId: 'probe', token: Symbol('probe'),
    signal: new AbortController().signal, deferContext() {}, concludeTurn() {},
  }
  await assert.rejects(definition.execute({ code: 'probe', description: 'Check shared error identity' }, execution),
    error => error instanceof ptc.CodeRunFailedError && error.code === 'CODE_RUN_FAILED')
  behavior = async () => ({ output: [], outputTruncated: true })
  assert.deepEqual(await definition.execute({ code: 'probe', description: 'Check successful truncated output' }, execution),
    { logs: [], outputTruncated: true })
  behavior = async (spec) => {
    assert.deepEqual(Object.keys(spec.bindings[0].functions), ['private_probe'])
    assert.equal(spec.discardCompletion, true)
    assert.equal(await spec.bindings[0].functions.private_probe({}), 'private result')
    return { output: [{ type: 'text', text: 'private result' }] }
  }
  const result = await definition.execute({ code: 'probe', description: 'Check the private binding' }, execution)
  assert.deepEqual(result, { logs: ['private result'] })
  assert.equal(ctx.tools.get('private_probe'), undefined)
} finally {
  await ctx.fiber.dispose()
}
console.log('shared program entries verified')
`

it.skipIf(!existsSync(entryBundle))('loads the PTC root with private bindings through published exports with shared errors', { retry: 0 }, async ({ signal }) => {
  const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', probe], { cwd: packageRoot, signal })
  expect(stdout.trim()).toBe('shared program entries verified')
})
