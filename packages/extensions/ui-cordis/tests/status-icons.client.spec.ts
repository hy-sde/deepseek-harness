// @vitest-environment jsdom
/** Cordis card glyphs, lifecycles, and lazy reads through the native Tool slot. */
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { UseDisclosure } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { CordisDynamicPackageId, CordisDynamicPluginId, CordisDynamicPluginRunId, SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import type { CordisInventory, CordisInventorySnapshot } from '../src/client/inventory.ts'
import type { CordisRunCardStore } from '../src/client/run-card-index.ts'
import type { CordisCardFace, CordisRunCardFace } from '../src/client/slots.ts'
import type { CordisRunActivity, DynamicCordisLivePackage } from '@deepseek-ai/dsh-cordis-client-runner/client'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CordisActionRow } from '../src/client/CordisActionRow.ts'
import { CordisDefineRow } from '../src/client/CordisDefineRow.ts'
import { CordisRunRow } from '../src/client/CordisRunRow.ts'
import { en, ja, es, fr, de, ru, pt, NS, zh } from '../src/client/locales.ts'

const runtimes: SlotTestRuntime[] = []

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

function failed(name: string): ToolResultNode {
  return {
    kind: 'tool-result', seq: 2, time: 2, callId: `call-${name}`,
    name, args: PartialArguments.fromText('{}'),
    call: { name, argsRaw: '{}' }, callTime: 1,
    content: [{ type: 'text', text: 'failed' }], isError: true, subCalls: [],
  }
}

function interrupted(name: string): ToolResultNode {
  return { ...failed(name), error: { name: 'InterruptedError', code: 'interrupted' } }
}

function inventoryOf(snapshot: CordisInventorySnapshot): CordisInventory {
  const store = createSnapshotStore(snapshot)
  return {
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    refresh: () => {},
    retire: () => {},
    reset: () => {},
  }
}

/** An inventory whose every read fails: a preparation row must never touch it. */
function throwingInventory(): CordisInventory {
  return {
    getSnapshot: () => { throw new Error('preparation must not read execution details') },
    subscribe: () => () => {},
    refresh: () => {},
    retire: () => {},
    reset: () => {},
  }
}

const emptyInventory = inventoryOf({ rows: [], removed: new Set(), read: true })
const emptyEvolve = createSnapshotStore<readonly never[]>([])
const emptyRuns = createSnapshotStore<ReadonlyMap<CordisDynamicPluginId, CordisRunActivity>>(new Map())
const noCards: CordisRunCardStore = {
  getSnapshot: () => new Map(),
  subscribe: () => () => {},
  observe: () => {},
}

const useDisclosure: UseDisclosure = () => ({ expanded: false, setExpanded: vi.fn(), toggle: vi.fn() })

interface BenchSources {
  readonly inventory?: CordisInventory
  readonly loaded?: ObservableSnapshot<readonly DynamicCordisLivePackage[]>
  readonly activeRuns?: ObservableSnapshot<ReadonlyMap<CordisDynamicPluginId, CordisRunActivity>>
  readonly runCards?: CordisRunCardStore
}

async function bench(sources: BenchSources = {}) {
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  const { ctx } = runtime
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  locale.setLocale('en')
  ctx.effect(() => locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }))
  await runtime.declare({ 'tool.call.toolview': { kind: 'keyed', scope: 'session' } })
  const sessionId = await runtime.sessions.add({ id: 'cordis-card' })
  const reference = runtime.sessions.retainFor(ctx, sessionId)
  await reference.ready
  const inventory = sources.inventory ?? emptyInventory
  const loaded = sources.loaded ?? emptyEvolve
  const activeRuns = sources.activeRuns ?? emptyRuns
  const runCards = sources.runCards ?? noCards
  const face: CordisCardFace = { sources: { inventory, loaded } }
  const runFace: CordisRunCardFace = {
    sources: { inventory, loaded, activeRuns, runCards },
    onObserveRunCard: vi.fn(),
  }
  const actionOwner = (toolName: string, block: ToolResultNode, callId = `call-${toolName}`) => ({
    useDisclosure, openFile: vi.fn(), loadImage: vi.fn(), inspect: undefined,
    callId, toolName, phase: 'result' as const, block,
  })
  const runOwner = (block: ToolResultNode, toolName = 'cordis_run') => ({
    ...actionOwner(toolName, block),
    renderSlot: () => null,
  })
  return { runtime, reference, face, runFace, actionOwner, runOwner }
}

describe('Cordis tool failure icons', () => {
  it.each([
    ['cordis_define', CordisDefineRow, 'define'],
    ['cordis_run', CordisRunRow, 'run'],
    ['cordis_stop', CordisActionRow, 'action'],
    ['cordis_undefine', CordisActionRow, 'action'],
  ] as const)('%s prepares without invoking its inventory or execution reads', async (toolName, Component, kind) => {
    const b = await bench({
      inventory: throwingInventory(),
      loaded: {
        getSnapshot: () => { throw new Error('preparation must not read execution details') },
        subscribe: () => () => {},
      },
    })
    const inject = kind === 'action' ? undefined : kind === 'run' ? () => b.runFace : () => b.face
    b.runtime.slots.register({
      name: 'tool.call.toolview',
      key: toolName,
      locale: NS,
      ...(inject === undefined ? {} : { inject }),
      ...(kind === 'run' ? { children: { 'tool.view.cordis': { kind: 'keyed', scope: 'session' } } } : {}),
    }, Component)
    const view = b.runtime.renderSlot('tool.call.toolview', {
      useDisclosure, openFile: vi.fn(), loadImage: vi.fn(), inspect: undefined,
      callId: 'call', toolName, phase: 'preparing',
      block: { phase: 'preparing', args: PartialArguments.EMPTY, name: toolName, callId: 'call', turn: 1, step: 1, time: 1, subCalls: [] },
    }, { entryKey: toolName, session: b.reference })
    expect(view.container.querySelector('[data-state="preparing"] svg')).not.toBeNull()
    expect(view.container.querySelector('button')).toBeNull()
  })

  it('retains the code glyph for define and run failures', async () => {
    const b = await bench()
    b.runtime.slots.register({ name: 'tool.call.toolview', key: 'cordis_define', locale: NS, inject: () => b.face }, CordisDefineRow)
    const define = b.runtime.renderSlot('tool.call.toolview', b.actionOwner('cordis_define', failed('cordis_define')), {
      entryKey: 'cordis_define', session: b.reference,
    })
    expect(define.container.querySelector('[data-tool="cordis_define"] [data-disclosure-row] > :first-child svg')).not.toBeNull()
    expect(define.container.querySelector('[data-tool="cordis_define"] [data-state]')).toBeNull()

    b.runtime.slots.register({
      name: 'tool.call.toolview', key: 'cordis_run', locale: NS, inject: () => b.runFace,
      children: { 'tool.view.cordis': { kind: 'keyed', scope: 'session' } },
    }, CordisRunRow)
    const run = b.runtime.renderSlot('tool.call.toolview', b.runOwner(failed('cordis_run')), {
      entryKey: 'cordis_run', session: b.reference,
    })
    expect(run.container.querySelector('[data-tool="cordis_run"] > div:first-child > span:first-child svg')).not.toBeNull()
    expect(run.container.querySelector('[data-tool="cordis_run"] [data-state]')).toBeNull()
  })

  it('retains the code glyph for interrupted define and run calls', async () => {
    const b = await bench()
    b.runtime.slots.register({ name: 'tool.call.toolview', key: 'cordis_define', locale: NS, inject: () => b.face }, CordisDefineRow)
    const define = b.runtime.renderSlot('tool.call.toolview', b.actionOwner('cordis_define', interrupted('cordis_define')), {
      entryKey: 'cordis_define', session: b.reference,
    })
    expect(define.container.querySelector('[data-tool="cordis_define"] [data-disclosure-row] > :first-child svg')).not.toBeNull()
    expect(define.container.querySelector('[data-tool="cordis_define"] [data-state]')).toBeNull()

    b.runtime.slots.register({
      name: 'tool.call.toolview', key: 'cordis_run', locale: NS, inject: () => b.runFace,
      children: { 'tool.view.cordis': { kind: 'keyed', scope: 'session' } },
    }, CordisRunRow)
    const run = b.runtime.renderSlot('tool.call.toolview', b.runOwner(interrupted('cordis_run')), {
      entryKey: 'cordis_run', session: b.reference,
    })
    expect(run.container.querySelector('[data-tool="cordis_run"] > div:first-child > span:first-child svg')).not.toBeNull()
    expect(run.container.querySelector('[data-tool="cordis_run"] [data-state]')).toBeNull()
  })

  it('uses the dashed code glyph when a successful run receipt later reports activation failure', async () => {
    const pluginId = 'plugin-1' as CordisDynamicPluginId
    const packageId = 'package-1' as CordisDynamicPackageId
    const pluginRunId = 'run-1' as CordisDynamicPluginRunId
    const block: ToolResultNode = {
      kind: 'tool-result', seq: 3, time: 3, callId: 'call-cordis_run', callTime: 2,
      name: 'cordis_run', args: PartialArguments.fromText(JSON.stringify({ pluginId, packageId, mode: 'run' })),
      call: { name: 'cordis_run', argsRaw: JSON.stringify({ pluginId, packageId, mode: 'run' }) },
      content: [], isError: false, subCalls: [], meta: { pluginId, packageId, pluginRunId },
    }
    const b = await bench({
      inventory: inventoryOf({
        rows: [{
          pluginId, agentId: 'session-1' as SessionId, packages: [{
            packageId, name: 'Plugin', purpose: 'test', hasHostHalf: true, hasClientHalf: false,
          }],
          latestRun: {
            pluginRunId, packageId, mode: 'run', status: 'failed',
            host: { status: 'failed', waitingFor: [] }, client: { status: 'absent', waitingFor: [] },
            error: { phase: 'host-apply', message: 'boom', pluginId, packageId, pluginRunId },
          },
        }],
        removed: new Set<CordisDynamicPluginId>(), read: true,
      }),
    })
    b.runtime.slots.register({
      name: 'tool.call.toolview', key: 'cordis_run', locale: NS, inject: () => b.runFace,
      children: { 'tool.view.cordis': { kind: 'keyed', scope: 'session' } },
    }, CordisRunRow)
    const view = b.runtime.renderSlot('tool.call.toolview', b.runOwner(block), {
      entryKey: 'cordis_run', session: b.reference,
    })
    expect(view.container.querySelector('[data-cordis-status="failed"]')).not.toBeNull()
    expect(view.container.querySelector('[data-state="ok"] svg')).not.toBeNull()
  })

  it.each(['cordis_stop', 'cordis_undefine'] as const)('%s retains its action icon on failure', async (toolName) => {
    const b = await bench()
    b.runtime.slots.register({ name: 'tool.call.toolview', key: toolName, locale: NS }, CordisActionRow)
    const view = b.runtime.renderSlot('tool.call.toolview', b.actionOwner(toolName, failed(toolName)), {
      entryKey: toolName, session: b.reference,
    })
    expect(view.container.querySelector('[data-state="error"] svg')).not.toBeNull()
    expect(view.container.querySelector('[data-state="error"] [data-state]')).toBeNull()
  })

  it.each(['cordis_stop', 'cordis_undefine'] as const)('%s retains its action icon when interrupted', async (toolName) => {
    const b = await bench()
    b.runtime.slots.register({ name: 'tool.call.toolview', key: toolName, locale: NS }, CordisActionRow)
    const view = b.runtime.renderSlot('tool.call.toolview', b.actionOwner(toolName, interrupted(toolName)), {
      entryKey: toolName, session: b.reference,
    })
    expect(view.container.querySelector('[data-state="stopped"] svg')).not.toBeNull()
    expect(view.container.querySelector('[data-state="stopped"] [data-state]')).toBeNull()
  })
})
