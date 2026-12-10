// @vitest-environment jsdom
/** Mobile handoff feedback and native-open failures rendered outside the initiating panel. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import {
  OpenInAppToast, type OpenInAppToastProps, type OpenInAppToastState,
} from '../src/client/open-toast.ts'
import { en, ja, es, fr, de, ru, pt, zh } from '../src/client/locales.ts'

const mounts: ComponentMount[] = []

async function dispose(...views: ComponentMount[]): Promise<void> {
  for (const view of views) {
    mounts.splice(mounts.indexOf(view), 1)
    await view.dispose()
  }
}

afterEach(async () => {
  await dispose(...mounts.splice(0).reverse())
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** The announcement atom a mounted overlay entry reads; each mount reads one fixed notice. */
function notice(state: OpenInAppToastState | null): OpenInAppToastProps['sources']['toast'] {
  return Atom.make(state)
}

async function mount(state: OpenInAppToastState | null, dictionary: typeof en | typeof zh = en) {
  const dismiss = vi.fn()
  const props = {
    sources: { toast: notice(state) },
    dismiss,
    t: makeTranslate(dictionary),
  } as OpenInAppToastProps
  const view = await mountComponent(OpenInAppToast as never, props as never)
  mounts.push(view)
  return { view, dismiss }
}

/** The banner's text, or undefined while it draws none. */
const banner = (view: ComponentMount): string | undefined => view.container.querySelector('[role="alert"]')?.textContent ?? undefined

describe('open-in-app toast source', () => {
  it.each([
    ['iPhone', 'iPhone', 'iPhone', 5, 390, true],
    ['Android', 'Android', 'Linux armv8l', 5, 390, true],
    ['desktop-mode iPad', 'Macintosh', 'MacIntel', 5, 1024, true],
    ['desktop browser', 'Macintosh', 'MacIntel', 0, 1280, false],
    ['narrow desktop browser', 'Macintosh', 'MacIntel', 0, 390, false],
    ['touch Windows desktop', 'Windows NT', 'Win32', 10, 1280, false],
    ['Electron desktop', 'Macintosh Electron', 'MacIntel', 0, 1280, false],
  ] as const)('announces successes only for mobile devices: %s', async (_device, userAgent, platform, maxTouchPoints, width, mobile) => {
    vi.resetModules()
    vi.stubGlobal('navigator', { userAgent, platform, maxTouchPoints })
    vi.stubGlobal('innerWidth', width)
    const { createOpenInAppToastSource } = await import('../src/client/open-toast.ts')
    const source = createOpenInAppToastSource()
    const listener = vi.fn()
    const stop = source.sources.toast.subscribe(listener)
    expect(source.sources.toast.getSnapshot()).toBeNull()

    source.report({ kind: 'skipped' })
    expect(listener).not.toHaveBeenCalled()
    expect(source.sources.toast.getSnapshot()).toBeNull()

    source.report({ kind: 'opened' })
    expect(source.sources.toast.getSnapshot()).toEqual(mobile ? { kind: 'opened', seq: 1 } : null)
    source.report({ kind: 'revealed' })
    expect(source.sources.toast.getSnapshot()).toEqual(mobile ? { kind: 'revealed', seq: 2 } : null)
    const previous = source.sources.toast.getSnapshot()
    source.report({ kind: 'skipped' })
    expect(source.sources.toast.getSnapshot()).toBe(previous)

    source.report({ kind: 'failed', failure: 'openError' })
    expect(source.sources.toast.getSnapshot()).toEqual({ kind: 'failed', failure: 'openError', seq: mobile ? 3 : 1 })
    source.report({ kind: 'failed', failure: 'revealError' })
    expect(source.sources.toast.getSnapshot()).toEqual({ kind: 'failed', failure: 'revealError', seq: mobile ? 4 : 2 })
    if (!mobile) {
      source.report({ kind: 'opened' })
      expect(source.sources.toast.getSnapshot()).toEqual({ kind: 'failed', failure: 'revealError', seq: 2 })
    }
    source.dismiss()
    expect(source.sources.toast.getSnapshot()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(mobile ? 5 : 3)

    stop()
    source.report({ kind: 'failed', failure: 'openError' })
    expect(listener).toHaveBeenCalledTimes(mobile ? 5 : 3)
  })
})

describe('OpenInAppToast', () => {
  it('renders nothing while no outcome shows', async () => {
    const { view } = await mount(null)
    expect(banner(view)).toBe(undefined)
  })

  it('shows where the acknowledged open happened and dismisses once it has faded', async () => {
    vi.useFakeTimers()
    const { view, dismiss } = await mount({ kind: 'opened', seq: 1 })
    expect(banner(view)).toBe('Opened on another device')
    vi.runAllTimers()
    await settle()
    expect(dismiss).toHaveBeenCalledOnce()
  })

  it('shows the other-device confirmation in Chinese', async () => {
    const { view } = await mount({ kind: 'opened', seq: 1 }, zh)
    expect(banner(view)).toBe('已在其它设备打开')
  })

  it.each([
    ['en', en], ['zh', zh], ['ja', ja], ['es', es],
    ['fr', fr], ['de', de], ['ru', ru], ['pt', pt],
  ] as const)('localizes the other-device file-location confirmation: %s', async (_locale, dictionary) => {
    const { view } = await mount({ kind: 'revealed', seq: 2 }, dictionary)
    expect(banner(view)).toBe(dictionary['path.revealed'])
  })

  it('shows the warning banner for a failed open and for a failed reveal', async () => {
    const failedOpen = await mount({ kind: 'failed', failure: 'openError', seq: 3 })
    expect(banner(failedOpen.view)).toBe(en['path.openError'])
    await dispose(failedOpen.view)
    const failedReveal = await mount({ kind: 'failed', failure: 'revealError', seq: 4 }, zh)
    expect(banner(failedReveal.view)).toBe(zh['path.revealError'])
  })
})
