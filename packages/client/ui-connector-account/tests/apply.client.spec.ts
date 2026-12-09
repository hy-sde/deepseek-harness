/**
 * The browser plugin follows the accounts a connector registers and shows one notice entry for the operations this
 * browser started, withdrawing both the surface and the dictionary with the plugin.
 */
import assert from 'node:assert/strict'
import { Context, Service } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { RemoteError, type RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ConnectorAccountToastEntry } from '../src/client/components.ts'
import { NS } from '../src/client/locales.ts'
import { apply, inject } from '../src/client/index.ts'
import type { ConnectorAccountEntry, ConnectorAccountsView, ConnectorOperationId } from '../src/types.ts'

const FIXTURE = '@acme/fixture'
const OTHER = '@acme/other'
const OP = 'op-1' as ConnectorOperationId

function entry(key: string, packageName: string | null = key): ConnectorAccountEntry {
  return {
    key, ...packageName === null ? {} : { packageName },
    copy: { title: 'Fixture account', hint: 'Shared.', activation: { title: 'Connect', body: 'On.', connect: 'Connect' } },
    display: { phase: 'disconnected', status: 'Not connected', buttons: [], notes: [] },
  }
}

async function bench() {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  const queue: ConnectorAccountsView[] = []
  let wake: (() => void) | undefined, closed = false, accepted = 0
  const closeStream = vi.fn(async () => { closed = true; wake?.() })
  const start = vi.fn(async (_key: string, _operation: string): Promise<RemoteResult<ConnectorOperationId>> => ({ ok: true, value: OP }))
  const cancel = vi.fn(async (_key: string, _id: ConnectorOperationId): Promise<RemoteResult<void>> => ({ ok: true, value: undefined }))
  class Remote extends Service {
    constructor() { super(ctx, 'remote') }
    $stream() {
      return {
        async *[Symbol.asyncIterator]() {
          for (;;) {
            const next = queue.shift()
            if (next !== undefined) { yield { value: next, accept: () => { accepted++ } }; continue }
            if (closed) return
            await new Promise<void>((resolve) => { wake = resolve })
          }
        },
        dispose: closeStream,
      }
    }
  }
  new Remote()
  ctx.provide('remote.connectorAccounts', { watch: vi.fn(), start, cancel })
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  await ctx.plugin(SlotRegistry)
  ctx.slots.register({ name: 'root', children: {
    'shell.overlay': { kind: 'list', scope: 'root' },
  } } as never, () => null)
  return {
    ctx, locale, start, cancel, closeStream,
    mount: () => ctx.plugin({ inject: [...inject], apply }),
    async publish(...entries: ConnectorAccountEntry[]) {
      const target = accepted + 1
      queue.push({ accounts: entries })
      wake?.()
      await vi.waitFor(() => { expect(accepted).toBe(target) })
    },
  }
}

it('shows one notice entry and follows the registered accounts under the shared dictionary', async () => {
  const b = await bench()
  await b.mount()
  expect(b.locale.bind(NS)('action.cancel')).toBe('Cancel')
  expect(b.ctx.slots.entries('shell.overlay').map(item => [item.options.id, item.component])).toEqual([
    ['connector-account.notice', ConnectorAccountToastEntry],
  ])
  const [toast] = b.ctx.slots.entries('shell.overlay')
  assert(toast !== undefined && toast.inject !== undefined)
  const face = toast.inject()
  await b.publish(entry(FIXTURE), entry(OTHER), entry('mcp:custom', null))
  expect([...face.sources.connectorAccounts.getSnapshot().accounts.keys()]).toEqual([FIXTURE, OTHER, 'mcp:custom'])
  expect(face.resolveText({ en: 'Connected', zh: '已连接' })).toBe('Connected')
  expect(await face.start(FIXTURE, 'connect')).toEqual({ ok: true, value: OP })
  expect(b.start).toHaveBeenCalledWith(FIXTURE, 'connect')
  expect(await face.cancel(FIXTURE, OP)).toEqual({ ok: true, value: undefined })
  expect(b.cancel).toHaveBeenCalledWith(FIXTURE, OP)
  // A refusal reaches the buttons as the Remote's result.
  const refused: RemoteResult<ConnectorOperationId> = { ok: false, error: new RemoteError('gateway/internal', 'offline', {}) }
  b.start.mockResolvedValueOnce(refused)
  expect(await face.start(FIXTURE, 'connect')).toBe(refused)
  face.follow(FIXTURE, OP)
  face.failed()
  expect(face.sources.connectorAccounts.getSnapshot().notice).toEqual({ seq: 1, kind: 'action-failed' })
  face.dismissNotice()
  expect(face.sources.connectorAccounts.getSnapshot().notice).toBeUndefined()
})

it('withdraws the notice surface, the dictionary, and the stream when the plugin unloads', async () => {
  const b = await bench()
  const fiber = b.mount()
  await fiber
  expect(b.ctx.slots.entries('shell.overlay')).toHaveLength(1)
  await fiber.dispose()
  expect(b.ctx.slots.entries('shell.overlay')).toEqual([])
  expect(b.locale.bind(NS)('action.cancel')).toBe('action.cancel')
  expect(b.closeStream).toHaveBeenCalledOnce()
})
