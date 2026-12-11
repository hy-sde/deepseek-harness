/**
 * The browser plugin follows the accounts a connector registers, shows one Settings page per account and one notice
 * entry for the operations this browser started, and withdraws all three with the account or the plugin.
 */
import assert from 'node:assert/strict'
import { Context, Service } from '@deepseek-ai/cordis'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { RemoteError, type RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { expect, it, onTestFinished, vi } from 'vitest'
import { ConnectorAccountSectionEntry, ConnectorAccountToastEntry } from '../src/client/components.ts'
import { NS } from '../src/client/locales.ts'
import { apply, inject } from '../src/client/index.ts'
import type { ConnectorAccountFace, ConnectorBundleAccountFace } from '../src/client/types.ts'
import type { ConnectorAccountEntry, ConnectorAccountsView, ConnectorOperationId } from '../src/types.ts'

function isFace(value: Record<string, unknown>): asserts value is Record<string, unknown> & ConnectorAccountFace {
  assert(typeof value.resolveText === 'function' && typeof value.follow === 'function')
  assert(typeof value.start === 'function' && typeof value.cancel === 'function')
  assert(typeof value.sources === 'object' && value.sources !== null)
}

/** Read the face a slot entry injects. */
function faceOf(item: { readonly inject?: (() => Record<string, unknown>) | undefined }): ConnectorAccountFace {
  assert(item.inject !== undefined)
  const face = item.inject()
  isFace(face)
  return face
}

/** Read the face a Settings page injects, which names the account it shows. */
function pageFaceOf(item: { readonly inject?: (() => Record<string, unknown>) | undefined }): ConnectorBundleAccountFace {
  const face = faceOf(item)
  assert('account' in face && typeof face.account === 'string')
  return face as ConnectorBundleAccountFace
}

const FIXTURE = '@acme/fixture'
const OTHER = '@acme/other'
const OP = 'op-1' as ConnectorOperationId

/** Stand-in for the shell that declares the seats these entries fill: declares them and renders nothing. */
const StubFrame = Html.component({
  name: 'ConnectorAccountStubFrame',
  model: Schema.Struct({}),
  message: Schema.Struct({}),
}).make({ init: () => ({}), update: {}, view: h => h.el('div') })

function entry(key: string, packageName: string | null = key): ConnectorAccountEntry {
  return {
    key, ...packageName === null ? {} : { packageName },
    copy: { title: 'Fixture account', hint: 'Shared.' },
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
    'settings.section': { kind: 'list', scope: 'root' },
  } } as never, StubFrame as never)
  /** Each Settings page's id and the account its face shows. */
  const sections = () => ctx.slots.entries('settings.section').map(item => [item.options.id, pageFaceOf(item).account])
  return {
    ctx, locale, start, cancel, closeStream, sections,
    mount: () => ctx.plugin({ inject: [...inject], apply }),
    async publish(...entries: ConnectorAccountEntry[]) {
      const target = accepted + 1
      queue.push({ accounts: entries })
      wake?.()
      await vi.waitFor(() => { expect(accepted).toBe(target) })
    },
  }
}

it('shows one Settings page per account and one notice entry under the shared dictionary', async () => {
  const b = await bench()
  await b.mount()
  expect(b.locale.bind(NS)('action.cancel')).toBe('Cancel')
  expect(b.ctx.slots.entries('shell.overlay').map(item => [item.options.id, item.component])).toEqual([
    ['connector-account.notice', ConnectorAccountToastEntry],
  ])
  expect(b.sections()).toEqual([])
  await b.publish(entry(FIXTURE), entry(OTHER), entry('mcp:custom', null))
  expect(b.sections()).toEqual([
    [`connector-account:${FIXTURE}`, FIXTURE],
    [`connector-account:${OTHER}`, OTHER],
    ['connector-account:mcp:custom', 'mcp:custom'],
  ])
  const [page] = b.ctx.slots.entries('settings.section')
  assert(page !== undefined)
  expect(page).toMatchObject({ locale: NS, component: ConnectorAccountSectionEntry })
  const label = page.options.label
  expect(typeof label === 'function' ? label() : label).toBe('Fixture account')
  const [toast] = b.ctx.slots.entries('shell.overlay')
  assert(toast !== undefined)
  const face = faceOf(toast)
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
  // A withdrawn account takes its Settings page with it; the others stay.
  await b.publish(entry(FIXTURE), entry(OTHER))
  expect(b.sections()).toEqual([
    [`connector-account:${FIXTURE}`, FIXTURE],
    [`connector-account:${OTHER}`, OTHER],
  ])
})

it('withdraws the Settings pages, the notice surface, the dictionary, and the stream when the plugin unloads', async () => {
  const b = await bench()
  const fiber = b.mount()
  await fiber
  expect(b.ctx.slots.entries('shell.overlay')).toHaveLength(1)
  await b.publish(entry(FIXTURE), entry(OTHER))
  expect(b.sections()).toHaveLength(2)
  await fiber.dispose()
  expect(b.ctx.slots.entries('shell.overlay')).toEqual([])
  expect(b.ctx.slots.entries('settings.section')).toEqual([])
  expect(b.locale.bind(NS)('action.cancel')).toBe('action.cancel')
  expect(b.closeStream).toHaveBeenCalledOnce()
})
