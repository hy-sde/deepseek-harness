// @vitest-environment jsdom
/** One FIFO export modal over the real native slot outlet. */
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { SessionLogDownloadController } from '../src/client/controller.ts'
import { SessionLogDownloadDialog } from '../src/client/Dialog.ts'
import type { SessionLogDownloadDialogInjected } from '../src/client/Dialog.ts'
import { en, ja, es, fr, de, ru, pt, NS, zh } from '../src/client/locales.ts'

const SID = 'session-export-dialog' as SessionId
const OTHER = 'other-session' as SessionId

const runtimes: SlotTestRuntime[] = []

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

async function bench(
  controller = new SessionLogDownloadController(async () => new Response('zip'), vi.fn()),
  releasePending: () => void = () => {},
) {
  onTestFinished(async () => { releasePending(); await controller.dispose() })
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  locale.setLocale('en')
  runtime.ctx.effect(() => locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }))
  await runtime.declare({ 'shell.overlay': { kind: 'list', scope: 'root' } })
  const dismiss = vi.fn((sessionId: SessionId) => { controller.dismiss(sessionId) })
  runtime.slots.register({
    name: 'shell.overlay',
    id: 'session-log-download',
    locale: NS,
    inject: (): SessionLogDownloadDialogInjected => ({ sources: { sessionLogDownload: controller.store }, dismiss }),
  }, SessionLogDownloadDialog)
  const view = runtime.renderSlot('shell.overlay', {})
  return { runtime, locale, controller, dismiss, view }
}

function closeButtons(container: HTMLElement): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>('button')]
    .filter(button => button.textContent === 'Close')
}

function dialog(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('[role="dialog"]')
}

describe('SessionLogDownloadDialog', () => {
  it('shows a controller failure with the exported Session identity and closes it', async () => {
    const b = await bench(new SessionLogDownloadController(async () => { throw new Error('transport failed') }, vi.fn()))
    await b.controller.download(SID)
    await b.runtime.flush()
    const shown = dialog(b.view.container)
    expect(shown?.getAttribute('aria-label')).toBe('Session export failed')
    expect(shown?.textContent).toContain(`Session: ${SID}`)
    expect(shown?.textContent).toContain('transport failed')
    closeButtons(b.view.container)[0]?.click()
    await b.runtime.flush()
    expect(b.dismiss).toHaveBeenCalledWith(SID)
    expect(dialog(b.view.container)).toBeNull()
  })

  it('keeps one FIFO modal while Sessions download in parallel and settle out of order', async () => {
    const first = Promise.withResolvers<Response>(), second = Promise.withResolvers<Response>()
    const save = vi.fn()
    const fetcher = vi.fn((input: string | URL) => String(input).includes(OTHER) ? second.promise : first.promise)
    const b = await bench(new SessionLogDownloadController(fetcher, save), () => {
      first.resolve(new Response('zip'))
      second.resolve(new Response('zip'))
    })
    const a = b.controller.download(SID)
    const other = b.controller.download(OTHER)
    const duplicate = b.controller.download(SID)
    await b.runtime.flush()
    expect(duplicate).toBe(a)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(b.view.container.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    expect(dialog(b.view.container)?.textContent).toContain(SID)
    second.resolve(new Response('zip'))
    await other
    await b.runtime.flush()
    expect(dialog(b.view.container)?.getAttribute('aria-label')).toBe('Exporting Session')
    expect(dialog(b.view.container)?.textContent).toContain(SID)
    closeButtons(b.view.container)[0]?.click()
    await b.runtime.flush()
    expect(dialog(b.view.container)?.getAttribute('aria-label')).toBe('Session download started')
    expect(dialog(b.view.container)?.textContent).toContain(OTHER)
    first.resolve(new Response('zip'))
    await a
    await b.runtime.flush()
    expect(save).toHaveBeenCalledTimes(2)
    expect(dialog(b.view.container)?.textContent).toContain(OTHER)
    closeButtons(b.view.container)[0]?.click()
    await b.runtime.flush()
    expect(dialog(b.view.container)).toBeNull()
  })

  it('orders a new operation after existing open exports rather than historical Record insertion', async () => {
    const b = await bench()
    await b.controller.download(SID)
    await b.runtime.flush()
    closeButtons(b.view.container)[0]?.click()
    await b.runtime.flush()
    await b.controller.download(OTHER)
    await b.controller.download(SID)
    await b.runtime.flush()
    expect(dialog(b.view.container)?.textContent).toContain(OTHER)
    closeButtons(b.view.container)[0]?.click()
    await b.runtime.flush()
    expect(dialog(b.view.container)?.textContent).toContain(SID)
    expect(b.controller.store.getSnapshot().bySession[SID]?.order).toBe(2)
  })

  it('retains the root modal independently of the displayed conversation and identifies errors in FIFO order', async () => {
    const b = await bench(new SessionLogDownloadController(async () => { throw new Error('offline') }, vi.fn()))
    await b.controller.download(SID)
    await b.runtime.flush()
    const shown = dialog(b.view.container)
    expect(shown?.textContent).toContain(SID)
    expect(shown?.textContent).not.toContain(OTHER)
    await b.controller.download(OTHER)
    await b.runtime.flush()
    expect(dialog(b.view.container)).toBe(shown)
    closeButtons(b.view.container)[0]?.click()
    await b.runtime.flush()
    expect(dialog(b.view.container)?.getAttribute('aria-label')).toBe('Session export failed')
    expect(dialog(b.view.container)?.textContent).toContain(OTHER)
    expect(dialog(b.view.container)?.textContent).toContain('offline')
  })

  it('does not reopen a dismissed in-flight operation for repeated requests or failure', async () => {
    const gate = Promise.withResolvers<Response>()
    const b = await bench(new SessionLogDownloadController(() => gate.promise, vi.fn()), () => {
      gate.resolve(new Response('zip'))
    })
    const pending = b.controller.download(SID)
    await b.runtime.flush()
    closeButtons(b.view.container)[0]?.click()
    await b.runtime.flush()
    expect(b.controller.download(SID)).toBe(pending)
    expect(dialog(b.view.container)).toBeNull()
    gate.reject(new Error('offline'))
    await pending.catch(() => {})
    await b.runtime.flush()
    expect(dialog(b.view.container)).toBeNull()
    expect(b.controller.store.getSnapshot().bySession[SID]).toMatchObject({ status: 'error', open: false })
  })

  it('uses localized fallback copy and ignores absent entries', async () => {
    const b = await bench()
    b.controller.store.set({ bySession: {
      missing: undefined,
      [SID]: { order: 0, open: true, status: 'error', error: '' },
    } })
    await b.runtime.flush()
    expect(dialog(b.view.container)?.textContent).toContain('Could not start the Session export.')
    b.locale.setLocale('zh')
    await b.runtime.flush()
    expect(dialog(b.view.container)?.textContent).toContain(`Session：${SID}`)
    expect(dialog(b.view.container)?.textContent).toContain(zh['dialog.commandFailed'])
  })
})
