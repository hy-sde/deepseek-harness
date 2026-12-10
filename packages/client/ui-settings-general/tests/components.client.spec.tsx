// @vitest-environment jsdom
/**
 * Ownerless General Settings components: the copy each renders, the sources
 * its owner binds, and every action it reports back to the owner.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { makeTranslate, mountComponent, RemoteError, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { SettingsDescribeMirror } from '@deepseek-ai/dsh-client-ui-settings/src/client/settings-mirror.ts'
import { DesktopUpdateBadge } from '../src/client/DesktopUpdateIndicator.ts'
import { DeveloperToolsRow } from '../src/client/DeveloperToolsRow.ts'
import { CloseLabel, HeaderContent, TriggerContent } from '../src/client/chrome.ts'
import { GeneralSection } from '../src/client/GeneralSection.ts'
import { SettingsDocumentAction } from '../src/client/SettingsDocumentAction.ts'
import { CurrentVersionRow } from '../src/client/CurrentVersionRow.ts'
import { HostReleasePrompt } from '../src/client/HostReleasePrompt.ts'
import { DesktopChannelRow, DesktopChannelToast } from '../src/client/DesktopChannelRow.ts'
import { DesktopChannelSource } from '../src/client/desktop-channel-source.ts'
import type { DesktopChannelSnapshot } from '../src/client/desktop-channel-source.ts'
import { SettingsDocumentStore } from '../src/client/settings-document-store.ts'
import { en, zh } from '../src/client/locales.ts'
import type { DesktopUpdateView } from '../src/types.ts'

const t = makeTranslate(en)

const mounts: ComponentMount[] = []
beforeEach(() => {
  // jsdom ships no CSS.escape; the tooltip id resolver needs one.
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

/**
 * Mount one component with the props its owner hands it.
 * @param component - the native component under test.
 * @param props - its complete data props.
 * @returns the mount handle.
 */
async function mount(component: unknown, props: object): Promise<ComponentMount> {
  const handle = await mountComponent(component as never, props)
  mounts.push(handle)
  await settle()
  return handle
}

/** Store over a real mirror derived from the same scripted context. */
function derivedDocumentStore(remote: object) {
  const ctx = { remote } as never
  return new SettingsDocumentStore(ctx, new SettingsDescribeMirror(ctx))
}

/**
 * Find the element whose whole text is one string.
 * @param root - subtree to search.
 * @param value - exact text.
 * @returns the matching element, if rendered.
 */
function textIn(root: ParentNode, value: string): Element | undefined {
  return [...root.querySelectorAll('*')].find(element => element.textContent === value)
}

/**
 * Find a button by its accessible name.
 * @param root - subtree to search.
 * @param name - aria-label or text.
 * @returns the matching button, if rendered.
 */
function buttonNamed(root: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')]
    .find(button => button.getAttribute('aria-label') === name || button.textContent === name)
}

describe('Desktop collapsed update badge', () => {
  it('shows update and retry status and yields to connection feedback', async () => {
    let view: DesktopUpdateView = { failed: false, opening: false }
    const update = createSnapshotStore(view)
    const connection = createSnapshotStore<'connected' | 'connecting' | 'disconnected'>('connected')
    const m = await mount(DesktopUpdateBadge, { t, sources: { desktopUpdate: update, connectionState: connection } })
    const badge = () => m.container.querySelector('[role="img"]')
    const paint = async (next: DesktopUpdateView) => { view = next; update.set(view); await settle() }
    expect(badge()).toBeNull()
    await paint({ ...view, presentation: { phase: 'available', version: '1.0.1' } })
    expect(badge()?.getAttribute('aria-label')).toBe('Update')
    expect(m.container.querySelector('button')).toBeNull()
    await paint({ ...view, failed: true })
    expect(badge()?.getAttribute('aria-label')).toBe(en['desktop.update.retry'])
    await paint({ failed: true, opening: false })
    expect(badge()?.getAttribute('aria-label')).toBe(en['desktop.update.retry'])
    await paint({ failed: false, opening: false, presentation: { phase: 'error', failure: 'install' } })
    expect(badge()?.getAttribute('aria-label')).toBe(en['desktop.update.retry'])
    await paint({ failed: false, opening: false, presentation: { phase: 'idle', configurationError: 'format' } })
    expect(badge()?.getAttribute('aria-label')).toBe(en['desktop.channel.unavailable'])
    await paint({ failed: false, opening: false, presentation: { phase: 'idle' } })
    expect(badge()).toBeNull()
    for (const value of ['connecting', 'disconnected'] as const) {
      connection.set(value)
      await settle()
      expect(badge()).toBeNull()
    }
  })
})

describe('Developer tools row', () => {
  it('toggles developer tools using the accepted setting and disables duplicate writes', async () => {
    const enabled = createSnapshotStore(false)
    let finish!: () => void
    const setEnabled = vi.fn((next: boolean) => new Promise<void>((resolve) => {
      finish = () => { enabled.set(next); resolve() }
    }))
    const m = await mount(DeveloperToolsRow, { t, sources: { developerTools: enabled }, setEnabled })
    const toggle = () => m.container.querySelector('button[role="switch"]')
    expect(toggle()?.getAttribute('aria-checked')).toBe('false')
    ;(toggle() as HTMLElement).click()
    await settle()
    expect(setEnabled).toHaveBeenCalledWith(true)
    expect(toggle()?.hasAttribute('disabled')).toBe(true)
    finish()
    await vi.waitFor(() => { expect(toggle()?.getAttribute('aria-checked')).toBe('true') })
    expect(toggle()?.hasAttribute('disabled')).toBe(false)
  })

  it('reports a failed developer-tool write and allows retry', async () => {
    const enabled = createSnapshotStore(false)
    const setEnabled = vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (next: boolean) => { enabled.set(next) })
    const m = await mount(DeveloperToolsRow, { t, sources: { developerTools: enabled }, setEnabled })
    const toggle = () => m.container.querySelector('button[role="switch"]')
    ;(toggle() as HTMLElement).click()
    await vi.waitFor(() => { expect(m.container.querySelector('[role="alert"]')?.textContent).toBe('Could not save. Please try again.') })
    expect(toggle()?.hasAttribute('disabled')).toBe(false)
    expect(toggle()?.getAttribute('aria-checked')).toBe('false')
    ;(toggle() as HTMLElement).click()
    await vi.waitFor(() => { expect(toggle()?.getAttribute('aria-checked')).toBe('true') })
    expect(m.container.querySelector('[role="alert"]')).toBeNull()
  })
})

describe('chrome content', () => {
  it('TriggerContent renders the icon with the label in the wide column', async () => {
    const m = await mount(TriggerContent, { t, wide: true })
    expect(m.container.querySelector('svg')).toBeTruthy()
    expect(textIn(m.container, 'Settings')).toBeTruthy()
  })

  it('TriggerContent drops the label in the rail state', async () => {
    const m = await mount(TriggerContent, { t, wide: false })
    expect(m.container.querySelector('svg')).toBeTruthy()
    expect(textIn(m.container, 'Settings')).toBeUndefined()
  })

  it('HeaderContent and CloseLabel render their translated text', async () => {
    const header = await mount(HeaderContent, { t })
    const close = await mount(CloseLabel, { t })
    expect(header.container.textContent).toBe('Settings')
    expect(close.container.textContent).toBe('Close')
  })
})

describe('GeneralSection', () => {
  it('renders the item slot as the section body', async () => {
    const renderSlot = vi.fn((h: { div: { attr(key: string, value: string): unknown } }) => h.div.attr('data-testid', 'slot-settings.general.item'))
    const m = await mount(GeneralSection, { t, close: vi.fn(), renderSlot })
    expect(renderSlot).toHaveBeenCalledWith(expect.anything(), 'settings.general.item', {})
    expect(m.container.querySelector('[data-testid="slot-settings.general.item"]')).toBeTruthy()
  })
})

describe('SettingsDocumentAction', () => {
  it('appears only for a file-backed provider and requests its Host-owned document', async () => {
    const openDocument = vi.fn(() => Promise.resolve({ ok: true as const, value: { opened: true as const } }))
    const controller = derivedDocumentStore({
      settings: {
        describe: vi.fn(() => Promise.resolve({
          ok: true as const,
          value: { writable: true, hasDocument: true, namespaces: [] },
        })),
        openSettingsDocument: openDocument,
      },
    })
    const m = await mount(SettingsDocumentAction, { t, controller, sources: { snapshot: controller.store } })
    const action = await vi.waitFor(() => {
      const found = buttonNamed(m.container, 'Open configuration file')
      if (found === undefined) throw new Error('the action never became available')
      return found
    })
    action.click()
    await vi.waitFor(() => { expect(openDocument).toHaveBeenCalledWith() })
  })

  it('stays absent without a document and follows a mirror refresh to available', async () => {
    const describe = vi.fn()
      .mockResolvedValueOnce({ ok: true as const, value: { writable: true, hasDocument: false, namespaces: [] } })
      .mockResolvedValueOnce({ ok: true as const, value: { writable: true, hasDocument: true, namespaces: [] } })
    const ctx = { remote: { settings: { describe, openSettingsDocument: vi.fn() } } } as never
    const mirror = new SettingsDescribeMirror(ctx)
    const controller = new SettingsDocumentStore(ctx, mirror)
    const first = await mount(SettingsDocumentAction, { t, controller, sources: { snapshot: controller.store } })
    await vi.waitFor(() => { expect(controller.store.getSnapshot().status).toBe('unavailable') })
    expect(buttonNamed(first.container, 'Open configuration file')).toBeUndefined()
    await mount(SettingsDocumentAction, { t, controller, sources: { snapshot: controller.store } })
    // A remount alone re-reads nothing; availability moves with the mirror's
    // own refresh (a document commit or reconnect in production).
    await vi.waitFor(() => { expect(controller.store.getSnapshot().status).toBe('unavailable') })
    expect(describe).toHaveBeenCalledTimes(1)
    await mirror.load()
    await vi.waitFor(() => { expect(controller.store.getSnapshot().status).toBe('ready') })
    const second = mounts.at(-1)!
    expect(await vi.waitFor(() => {
      const found = buttonNamed(second.container, 'Open configuration file')
      if (found === undefined) throw new Error('the action never became available')
      return found
    })).toBeTruthy()
    expect(describe).toHaveBeenCalledTimes(2)
  })

  it('keeps the action available and reports a native-open failure', async () => {
    const controller = derivedDocumentStore({
      settings: {
        describe: vi.fn(() => Promise.resolve({
          ok: true as const,
          value: { writable: true, hasDocument: true, namespaces: [] },
        })),
        openSettingsDocument: vi.fn(() => Promise.resolve({
          ok: false as const,
          error: new RemoteError('gateway/internal', 'xdg-open missing', {}),
        })),
      },
    })
    const m = await mount(SettingsDocumentAction, { t, controller, sources: { snapshot: controller.store } })
    await vi.waitFor(() => {
      const found = buttonNamed(m.container, 'Open configuration file')
      if (found === undefined) throw new Error('the action never became available')
      return found
    })
    buttonNamed(m.container, 'Open configuration file')!.click()
    await vi.waitFor(() => { expect(m.container.querySelector('[role="alert"]')?.textContent).toBe('Could not open configuration file') })
    expect(buttonNamed(m.container, 'Open configuration file')).toBeTruthy()
  })
})

describe('current version', () => {
  it.each([
    ['Current version: 1.2.3-rc.4', en],
    ['当前版本：1.2.3-rc.4', zh],
  ])('renders the localized release label %s', async (expected, dictionary) => {
    vi.stubEnv('DSH_CLIENT_VERSION', '1.2.3-rc.4')
    const m = await mount(CurrentVersionRow, { t: makeTranslate(dictionary) })
    expect(m.container.textContent).toBe(expected)
    expect(m.container.querySelector('button')).toBeNull()
  })

  it('omits the row when a partial build has no version metadata', async () => {
    vi.stubEnv('DSH_CLIENT_VERSION', undefined)
    const m = await mount(CurrentVersionRow, { t })
    expect(m.container.textContent).toBe('')
  })
})

describe('Host release change confirmation', () => {
  type Release = { version: string; commit?: string }
  type Change = { page: Release | undefined; previous: Release | undefined; host: Release | undefined } | undefined

  async function prompt(change: Change, dictionary: typeof en | typeof zh = en) {
    const dismissRelease = vi.fn()
    const reloadPage = vi.fn()
    const releaseChange = createSnapshotStore<Change>(change)
    const m = await mount(HostReleasePrompt, {
      t: makeTranslate(dictionary), dismissRelease, reloadPage, sources: { releaseChange },
    })
    return { dismissRelease, reloadPage, m, dialog: () => document.querySelector('[role="dialog"]') }
  }

  it('stays hidden while no release change is announced', async () => {
    const { dialog } = await prompt(undefined)
    expect(dialog()).toBeNull()
  })

  it('shows the service and page transitions and either reloads or keeps the page', async () => {
    const { dismissRelease, reloadPage, dialog } = await prompt({
      page: { version: '0.2.1' }, previous: { version: '0.2.2' }, host: { version: '0.2.3', commit: 'abc1234' },
    })
    expect(dialog()).toBeTruthy()
    // Changed versions show only the versions.
    expect(dialog()?.textContent).toContain('Service0.2.20.2.3Page0.2.10.2.3')
    expect(dialog()?.textContent).toContain(en['hostRelease.description'])
    // The dialog opens without a user gesture; initial focus keeps the page.
    expect(document.activeElement?.textContent).toBe('Not now')
    buttonNamed(document, 'Reload to load the new version')!.click()
    expect(reloadPage).toHaveBeenCalledOnce()
    expect(dismissRelease).not.toHaveBeenCalled()
    const keep = [...document.querySelectorAll('button')]
      .filter(button => button.textContent === 'Not now' || button.getAttribute('aria-label') === 'Not now')
    // The footer action and the dialog's close control both keep the page.
    // Escape dismissal belongs to the dialog's popover host, which jsdom does
    // not implement, so it is asserted where the host owns it.
    expect(keep).toHaveLength(2)
    for (const button of keep) button.click()
    expect(dismissRelease).toHaveBeenCalledTimes(2)
  })

  it('shows commits for a transition within one version and labels what the Host did not publish', async () => {
    const first = await prompt({
      page: { version: '0.2.0' },
      previous: { version: '0.2.1', commit: 'aaaaaaa' },
      host: { version: '0.2.1', commit: 'bbbbbbb' },
    })
    expect(first.dialog()?.textContent).toContain('Serviceaaaaaaabbbbbbb' + 'Page0.2.00.2.1')
    await mount(HostReleasePrompt, {
      t: makeTranslate(zh), dismissRelease: vi.fn(), reloadPage: vi.fn(),
      sources: { releaseChange: createSnapshotStore({ page: { version: '0.2.1' }, previous: { version: '0.2.1' }, host: { version: '0.2.1', commit: 'bbbbbbb' } }) },
    })
    const chinese = [...document.querySelectorAll('[role="dialog"]')].at(-1)
    expect(chinese?.textContent).toContain('服务未解析bbbbbbb页面未解析bbbbbbb')
    await mount(HostReleasePrompt, {
      t, dismissRelease: vi.fn(), reloadPage: vi.fn(),
      sources: { releaseChange: createSnapshotStore({ page: undefined, previous: undefined, host: { version: '0.2.1' } }) },
    })
    expect([...document.querySelectorAll('[role="dialog"]')].at(-1)?.textContent)
      .toContain('ServiceUnknown0.2.1PageUnknown0.2.1')
    await mount(HostReleasePrompt, {
      t, dismissRelease: vi.fn(), reloadPage: vi.fn(),
      sources: { releaseChange: createSnapshotStore({ page: { version: '0.2.1' }, previous: { version: '0.2.1' }, host: undefined }) },
    })
    expect([...document.querySelectorAll('[role="dialog"]')].at(-1)?.textContent)
      .toContain('Service0.2.1UnknownPage0.2.1Unknown')
  })
})

describe('Desktop channel row', () => {
  it('shows channel load errors and waits for an explicit selection to settle', async () => {
    let state: DesktopChannelSnapshot = { failed: false }
    const channel = createSnapshotStore(state)
    const select = vi.fn(() => Promise.resolve())
    const m = await mount(DesktopChannelRow, { t, sources: { channel }, select })
    const control = () => buttonNamed(m.container, en['desktop.channel.title'])
    expect(control()?.hasAttribute('disabled')).toBe(true)
    const paint = async (next: DesktopChannelSnapshot) => { state = next; channel.set(next); await settle() }
    await paint({ failed: true })
    expect(m.container.querySelector('[role="alert"]')?.textContent).toBe(en['desktop.channel.readError'])
    await paint({ failed: false, state: { channel: null, packagedChannel: 'nightly', changing: false, error: 'format' } })
    expect(control()?.textContent).toContain('Configuration unavailable')
    control()!.click()
    await settle()
    const stable = [...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === 'Stable')
    expect(stable).toBeTruthy()
    ;(stable as HTMLElement).click()
    await settle()
    expect(select).toHaveBeenCalledWith('stable')
    await paint({ ...state, pending: 'stable' })
    expect(control()?.textContent).toBe('Stable')
    expect(control()?.getAttribute('aria-busy')).toBe('true')
    await paint({ failed: false, state: { channel: 'stable', packagedChannel: 'nightly', changing: false } })
    expect(control()?.textContent).toBe('Stable')
    control()!.click()
    await settle()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await vi.waitFor(() => { expect(document.querySelector('[role="menu"]')).toBeNull() })
    control()!.click()
    await settle()
    const nightly = [...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === 'Development')
    expect(nightly).toBeTruthy()
    ;(nightly as HTMLElement).click()
    await vi.waitFor(() => { expect(select).toHaveBeenLastCalledWith('nightly') })
    await paint({ failed: false, state: { channel: 'nightly', packagedChannel: 'nightly', changing: true } })
    expect(control()?.hasAttribute('disabled')).toBe(true)
    await paint({ failed: false, state: { channel: 'nightly', packagedChannel: 'nightly', changing: false } })
    await vi.waitFor(() => { expect(control()?.textContent).toBe('Development') })
  })

  it('keeps the failure toast after Settings unmounts and rolls back the remounted selector', async () => {
    const state = { channel: 'nightly' as const, packagedChannel: 'nightly' as const, changing: false }
    const reply = Promise.withResolvers<{ kind: 'failed'; state: typeof state; reason: 'permission' }>()
    const source = new DesktopChannelSource({ get: async () => state, set: () => reply.promise, subscribe: () => () => {} })
    const select = (channel: 'nightly' | 'stable') => source.select(channel)
    const row = await mount(DesktopChannelRow, { t, sources: { channel: source.store }, select })
    const toast = await mount(DesktopChannelToast, {
      t, sources: { channel: source.store }, openConfiguration: () => {},
      dismiss: (sequence: number) => { source.dismissNotice(sequence) },
    })
    try {
      const control = () => buttonNamed(row.container, en['desktop.channel.title'])
      await vi.waitFor(() => { expect(control()?.textContent).toBe('Development') })
      control()!.click()
      await settle()
      const stable = [...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === 'Stable')
      ;(stable as HTMLElement).click()
      await settle()
      expect(control()?.textContent).toBe('Stable')
      expect(control()?.getAttribute('aria-busy')).toBe('true')
      await row.dispose()
      reply.resolve({ kind: 'failed', state, reason: 'permission' })
      await vi.waitFor(() => { expect(toast.container.querySelector('[role="alert"]')?.textContent).toBe('Could not save: permission denied') })
      const remounted = await mount(DesktopChannelRow, { t, sources: { channel: source.store }, select })
      expect(buttonNamed(remounted.container, en['desktop.channel.title'])?.textContent).toBe('Development')
    } finally { source.dispose() }
  })

  it('dismisses a successful channel toast after its display lifetime', async () => {
    vi.useFakeTimers()
    const dismiss = vi.fn()
    const channel = createSnapshotStore<DesktopChannelSnapshot>({
      failed: false, notice: { sequence: 7, outcome: 'applied' },
    })
    const m = await mount(DesktopChannelToast, { t, sources: { channel }, dismiss, openConfiguration: () => {} })
    expect(m.container.querySelector('[role="alert"]')?.textContent).toBe('Update channel changed')
    await vi.advanceTimersByTimeAsync(4000)
    await settle()
    expect(dismiss).toHaveBeenCalledWith(7)
  })

  it('keeps the settings-file notification for ten seconds with a details action', async () => {
    vi.useFakeTimers()
    const dismiss = vi.fn()
    const openConfiguration = vi.fn()
    const channel = createSnapshotStore<DesktopChannelSnapshot>({
      failed: false, notice: { sequence: 8, outcome: 'configuration' },
    })
    const m = await mount(DesktopChannelToast, { t, sources: { channel }, dismiss, openConfiguration })
    expect(m.container.querySelector('[role="alert"]')?.querySelector('svg')).not.toBeNull()
    buttonNamed(m.container, 'View details')!.click()
    expect(openConfiguration).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(10_000)
    await settle()
    expect(dismiss).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    await settle()
    expect(dismiss).toHaveBeenCalledWith(8)
  })
})

it('uses the concise Chinese configuration error for the settings notification', () => {
  expect(zh['desktop.channel.result.configuration']).toBe('配置文件异常，更新已暂停')
})

it('labels uncertain settings saves without claiming they were not written', () => {
  expect(zh['desktop.channel.result.uncertain']).toBe('设置保存异常')
})

it('does not describe a saved selection that failed to apply as unsaved', () => {
  expect(zh['desktop.channel.result.apply']).toBe('设置保存异常')
  expect(en['desktop.channel.result.apply']).toBe('Settings save error')
})
