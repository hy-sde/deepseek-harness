// @vitest-environment jsdom
/** The root export overlay follows real Session rebinding, independent of the displayed conversation. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { MenuRegistry } from '@deepseek-ai/dsh-client-ui-context-menu/src/client/registry.ts'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { apply, inject } from '../src/client/index.ts'

// The test frame changes a real Session binding without depending on a feature Header.
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'test.sessionLogExport.session': { kind: 'single'; scope: 'session' }
  }
}

const SessionView = Html.component({
  name: 'test/SessionLogExportSession',
  props: componentProps<ComposedProps<'test.sessionLogExport.session', string, never, undefined, object>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.article.children(String(h.props.sessionId)),
})

const runtimes: SlotTestRuntime[] = []

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function dialogs(container: HTMLElement = document.body): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[role="dialog"]')]
}

it('keeps the export overlay across real Session rebinding and removes it when its plugin unloads', async () => {
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  const { ctx } = runtime
  ctx.provide('locale', new LocaleRuntime(ctx))
  runtime.slots.installLocale(ctx.locale)
  ctx.locale.setLocale('en')
  const registry = new MenuRegistry(vi.fn())
  onTestFinished(() => { registry.dispose() })
  ctx.provide('contextMenus', {
    active: createSnapshotStore<ContextMenuTarget | null>(null),
    open: vi.fn(), close: vi.fn(), register: registry.register.bind(registry),
  } as never)
  await runtime.declare({
    'shell.overlay': { kind: 'list', scope: 'root' },
    'test.sessionLogExport.session': { kind: 'single', scope: 'session' },
  })
  await runtime.mount({
    inject: ['slots'],
    apply(scope) { scope.slots.register({ name: 'test.sessionLogExport.session' }, SessionView) },
  })
  const plugin = await runtime.mount({ apply, inject: [...inject] })
  const firstId = await runtime.sessions.add({ id: 'first-export-session' })
  const secondId = await runtime.sessions.add({ id: 'second-export-session' })
  const first = runtime.sessions.retainFor(ctx, firstId)
  const second = runtime.sessions.retainFor(ctx, secondId)
  await Promise.all([first.ready, second.ready])
  const session = runtime.renderSlot('test.sessionLogExport.session', {}, { session: first })
  runtime.renderSlot('shell.overlay', {})
  const gates = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()]
  const signals: AbortSignal[] = []
  vi.stubGlobal('fetch', vi.fn((_input: string | URL, init?: RequestInit) => {
    const gate = gates[signals.length]
    if (gate === undefined || init?.signal == null) throw new Error('Unexpected preflight')
    const signal = init.signal
    signals.push(signal)
    const abort = () => { gate.reject(signal.reason) }
    signal.addEventListener('abort', abort, { once: true })
    return gate.promise.finally(() => { signal.removeEventListener('abort', abort) })
  }))
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const menu = registry.resolve({ kind: 'sessionHeader', value: { sessionId: firstId } })
  menu.select('session-log-download.export/download')
  await runtime.flush()
  const modal = dialogs()[0]
  expect(modal?.getAttribute('aria-label')).toBe('Exporting Session')
  expect(modal?.textContent).toContain(firstId)
  await session.update({}, { session: second })
  expect(session.container.querySelector('article')?.textContent).toBe(secondId)
  expect(dialogs()[0]).toBe(modal)
  expect(modal?.textContent).not.toContain(secondId)
  ctx.emit('command/executed', secondId, 'export', { kind: 'success' })
  await runtime.flush()
  expect(signals).toHaveLength(2)
  expect(dialogs()).toHaveLength(1)
  const close = [...document.querySelectorAll<HTMLButtonElement>('button')]
    .find(button => button.textContent === 'Close')
  close?.click()
  await runtime.flush()
  expect(signals[0]?.aborted).toBe(false)
  expect(dialogs()[0]?.textContent).toContain(secondId)
  const pendingFirst = ctx.sessionLogDownload.download(firstId)
  gates[0]!.resolve(new Response('zip'))
  await pendingFirst
  await runtime.flush()
  expect(save).toHaveBeenCalledOnce()
  expect(dialogs()[0]?.textContent).toContain(secondId)
  await plugin.dispose()
  await runtime.flush()
  expect(signals[1]?.aborted).toBe(true)
  expect(dialogs()).toHaveLength(0)
  expect(menu.source.getSnapshot()).toEqual([])
  expect(runtime.slots.entries('shell.overlay')).toEqual([])
  expect(save).toHaveBeenCalledOnce()
})
