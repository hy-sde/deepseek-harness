// @vitest-environment jsdom
/** Copy outcomes rendered through the real native shell overlay. */
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionMarkdownCopyState } from '../src/client/copy-controller.ts'
import { SessionMarkdownCopyToast } from '../src/client/CopyToast.ts'
import type { SessionMarkdownCopyToastInjected } from '../src/client/CopyToast.ts'
import { en, ja, es, fr, de, ru, pt, NS, zh } from '../src/client/locales.ts'

const runtimes: SlotTestRuntime[] = []

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
  vi.useRealTimers()
})

// The same six language packs the client plugin adds at boot; the runtime alone ships zh and en.
const LANGUAGES = [
  ['ja', '日本語'], ['es', 'Español'], ['fr', 'Français'],
  ['de', 'Deutsch'], ['ru', 'Русский'], ['pt', 'Português'],
] as const

async function bench(
  notice: SessionMarkdownCopyState['notice'], localeId: string = 'en', dictionary: typeof en = en,
) {
  const store = createSnapshotStore<SessionMarkdownCopyState>({ copying: false, notice })
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  runtime.ctx.effect(() => locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }))
  for (const [id, label] of LANGUAGES) {
    runtime.ctx.effect(() => locale.addLanguage({ id, label, fallback: 'en' }))
  }
  locale.setLocale(localeId)
  await runtime.declare({ 'shell.overlay': { kind: 'list', scope: 'root' } })
  const dismiss = vi.fn()
  runtime.slots.register({
    name: 'shell.overlay',
    id: 'session-log-download.copy-toast',
    locale: NS,
    inject: (): SessionMarkdownCopyToastInjected => ({ sources: { sessionMarkdownCopy: store }, dismiss }),
  }, SessionMarkdownCopyToast)
  const view = runtime.renderSlot('shell.overlay', {})
  await runtime.flush()
  return { runtime, view, store, dismiss, dictionary }
}

describe('Session Markdown copy toast', () => {
  it('shows the success outcome and dismisses after the banner completes', async () => {
    vi.useFakeTimers()
    const b = await bench({ kind: 'success', seq: 1 })
    const alert = b.view.container.querySelector('[role="alert"]')
    expect(alert?.textContent).toBe(b.dictionary['toast.copied'])
    vi.advanceTimersByTime(4_000)
    await b.runtime.flush()
    expect(b.dismiss).toHaveBeenCalledOnce()
  })

  it('shows separate preparation and clipboard failure copy', async () => {
    const preparation = await bench({ kind: 'preparationFailed', seq: 2 })
    expect(preparation.view.container.querySelector('[role="alert"]')?.textContent)
      .toBe(en['toast.preparationFailed'])
    await preparation.runtime.dispose()
    const clipboard = await bench({ kind: 'clipboardFailed', seq: 3 })
    expect(clipboard.view.container.querySelector('[role="alert"]')?.textContent)
      .toBe(en['toast.clipboardFailed'])
  })

  it('renders nothing while no notice shows', async () => {
    const b = await bench(null)
    expect(b.view.container.querySelector('[role="alert"]')).toBeNull()
  })

  it.each([
    ['en', en], ['zh', zh], ['ja', ja], ['es', es],
    ['fr', fr], ['de', de], ['ru', ru], ['pt', pt],
  ] as const)('localizes the failure copy: %s', async (localeId, dictionary) => {
    const b = await bench({ kind: 'clipboardFailed', seq: 4 }, localeId, dictionary)
    expect(b.view.container.querySelector('[role="alert"]')?.textContent)
      .toBe(dictionary['toast.clipboardFailed'])
  })
})
