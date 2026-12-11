// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PaneId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { createBrowserControllers, type BrowserInjected } from '../src/client/BrowserController.ts'
import { createBrowserStore } from '../src/client/store.ts'
import { BrowserBody } from '../src/client/view/BrowserBody.ts'
import { WEB_BROWSER_SANDBOX } from '../src/client/browser/IframePresentation.ts'
import { createIframePage } from '../src/client/browser/pages.ts'
import { zh } from '../src/client/locales.ts'
import { browserAddressCheckpoint, type BrowserTabState } from '../src/client/BrowserPersistence.ts'
import type { BrowserPageFactory, BrowserPageOptions } from '../src/client/contract/BrowserPage.ts'
import { emptyBrowserFrame, type BrowserFrameState } from '../src/client/BrowserFrame.ts'
import { mountNative, settle, type NativeMount } from './native-harness.ts'

const SESSION = brandString<SessionId>('session')
const TAB = brandString<TabId>('tab')
const messages: Readonly<Record<string, string>> = zh
const lifetimes = new Set<AbortController>()
const controllers: BrowserInjected[] = []
const mounts: NativeMount[] = []
let mountSequence = 0

afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  await Promise.all(controllers.splice(0).map(controller => controller.dispose()))
  for (const lifetime of lifetimes) lifetime.abort()
  lifetimes.clear()
  localStorage.clear()
  vi.restoreAllMocks()
})

function info(navigation?: { readonly url?: string }, refreshShortcut?: SidebarRightTabInfo['tab']['refreshShortcut']): SidebarRightTabInfo {
  return {
    sidebar: { expanded: true, fullscreen: false },
    panel: { id: brandString<PaneId>('pane'), isFloating: false },
    tab: {
      id: TAB, kind: 'browser', title: 'Browser', contentId: 'sidebar://browser/1', visible: true,
      navigation: { address: 'sidebar://browser/1', params: navigation, revision: 0 },
      signal: new AbortController().signal,
      actions: { bindCommands: vi.fn(() => vi.fn()) as never, openTab: vi.fn(), openResource: vi.fn(), close: vi.fn() },
      refreshShortcut,
    },
  }
}

async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (check()) return
    await settle()
  }
  throw new Error('condition not met')
}

function role(container: HTMLElement, name: string): HTMLElement {
  const found = [...container.querySelectorAll<HTMLElement>('button, [role]')].find(element =>
    (element.getAttribute('aria-label') ?? element.textContent) === name)
  if (found === undefined) throw new Error(`no control "${name}"`)
  return found
}

function text(container: HTMLElement, value: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('*')].find(element => element.children.length === 0 && element.textContent === value)
}

async function setValue(input: HTMLInputElement, value: string): Promise<void> {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  // The renderer applies the input message on its own schedule, and the form's submit
  // handler reads the draft from the render that follows it.
  await settle()
}

function submit(input: HTMLInputElement): void {
  input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

async function mountBrowser(navigation?: { readonly url?: string },
  options: { initial?: BrowserTabState; createPage?: BrowserPageFactory; refreshShortcut?: SidebarRightTabInfo['tab']['refreshShortcut'] } = {}) {
  const store = createBrowserStore().create(`browser-body-test-${String(++mountSequence)}`)
  if (options.initial !== undefined) store.actions.replace(TAB, options.initial)
  const lifetime = new AbortController()
  lifetimes.add(lifetime)
  const injected = createBrowserControllers(store.actions, options.createPage ?? createIframePage, () => true)
  controllers.push(injected)
  const { keyedSources, ...commands } = injected
  const tab = info(navigation, options.refreshShortcut)
  const tabInfo = createSnapshotStore(tab)
  const tabActions = tab.tab.actions
  const props = {
    sessionId: SESSION,
    t: (key: string, params?: Record<string, string>) => {
      const template = messages[key] ?? key
      return params === undefined ? template : template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name]))
    },
    sources: { tabInfo },
    keyedSources,
    store,
    actions: store.actions,
    ...commands,
    tabActions,
  }
  const make = async () => {
    const mounted = await mountNative(BrowserBody as never, props as never)
    mounts.push(mounted)
    return mounted
  }
  const mount = await make()
  return {
    mount, view: mount, store, injected, tabActions, lifetime,
    remount: async () => {
      await mount.dispose()
      return make()
    },
  }
}

describe('BrowserBody', () => {
  it('displays the effective browser refresh accelerator', async () => {
    const mounted = await mountBrowser(undefined, { refreshShortcut: { id: 'page.refresh' as never,
      label: 'Refresh', aliases: [], binding: null, keys: ['Ctrl', 'R'], aria: 'Control+R',
      modified: true, conflicts: [], issue: null } })
    expect(role(mounted.view.container, zh.reload).getAttribute('aria-keyshortcuts')).toBe('Control+R')
  })

  it('shows the saved title and URL without loading until Restore is clicked', async () => {
    const target = { kind: 'https' as const, url: 'https://saved.example/page', title: 'Saved title' }
    const mounted = await mountBrowser(undefined, { initial: browserAddressCheckpoint(target, 1) })
    expect(text(mounted.view.container, target.title)).toBeDefined()
    expect(text(mounted.view.container, target.url)).toBeDefined()
    expect(mounted.view.container.querySelector('iframe')).toBeNull()
    expect((role(mounted.view.container, zh.reload) as HTMLButtonElement).disabled).toBe(false)
    role(mounted.view.container, zh['restore.action']).click()
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('src') !== null)
    expect(mounted.view.container.querySelector('iframe')?.getAttribute('src')).toBe(target.url)
    expect(text(mounted.view.container, target.title)).toBeUndefined()
  })

  it('renders native error details and routes provider open requests through the source tab', async () => {
    const frameState = createSnapshotStore<BrowserFrameState>({ ...emptyBrowserFrame(), error: { code: -105, description: 'DNS failure' } })
    const providers: BrowserPageOptions[] = []
    const mounted = await mountBrowser(undefined, { createPage: (options) => {
      providers.push(options)
      return {
        presentation: { mount: () => () => {} },
        frame: { getSnapshot: () => frameState.getSnapshot(), subscribe: listener => frameState.subscribe(listener),
          loadUrl: vi.fn(), goBack: vi.fn(), goForward: vi.fn(), reload: vi.fn(), dispose: async () => {} },
      }
    } })
    const status = mounted.view.container.querySelector('[role="status"]')!
    expect(status.textContent).toContain('DNS failure')
    expect(status.textContent).toContain('-105')
    frameState.set({ ...frameState.getSnapshot(), error: { code: -105, description: undefined } })
    await settle()
    expect(mounted.view.container.querySelector('[role="status"]')?.textContent).toBe(zh['load.failed'])
    providers[0]!.openRequested('https://new.example/')
    expect(mounted.tabActions.openTab).toHaveBeenCalledExactlyOnceWith('browser', {
      params: { url: 'https://new.example/' }, revealIfOpened: false,
    })
  })

  it('routes address input to the controller and renders parser failures', async () => {
    const mounted = await mountBrowser()
    const input = mounted.view.container.querySelector<HTMLInputElement>('input')!
    await setValue(input, 'javascript:alert(1)')
    submit(input)
    await waitFor(() => mounted.view.container.querySelector('[role="alert"]') !== null)
    expect(mounted.view.container.querySelector('[role="alert"]')?.textContent).toBe(zh['error.protocol'])
    expect(input.value).toBe('javascript:alert(1)')
    expect(mounted.view.container.querySelector('iframe')).toBeNull()
    await setValue(input, 'file:///work/index.html')
    submit(input)
    await settle()
    expect(mounted.view.container.querySelector('[role="alert"]')?.textContent).toBe(zh['error.protocol'])
  })

  it('renders HTTPS in the fixed sandbox and follows controller history', async () => {
    const mounted = await mountBrowser()
    const input = mounted.view.container.querySelector<HTMLInputElement>('input')!
    await setValue(input, 'example.com/one')
    submit(input)
    await waitFor(() => mounted.view.container.querySelector('iframe') !== null)
    expect(input.value).toBe('https://example.com/one')
    let frame = mounted.view.container.querySelector('iframe')!
    expect(frame.getAttribute('src')).toBe('https://example.com/one')
    expect(frame.getAttribute('sandbox')).toBe(WEB_BROWSER_SANDBOX)
    expect(frame.getAttribute('allow')).toBeNull()
    expect(frame.referrerPolicy).toBe('no-referrer')
    const disableSandbox = role(mounted.view.container, zh['sandbox.disable'])
    const protectedMark = disableSandbox.querySelector('svg path:last-child')?.getAttribute('d')
    disableSandbox.click()
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('sandbox') === null)
    expect(mounted.view.container.querySelector('[role="status"]')?.textContent).toBe(zh['sandbox.warning'])
    const enableSandbox = role(mounted.view.container, zh['sandbox.enable'])
    expect(enableSandbox.querySelector('svg path:last-child')?.getAttribute('d')).not.toBe(protectedMark)
    enableSandbox.click()
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('sandbox') === WEB_BROWSER_SANDBOX)
    expect(role(mounted.view.container, zh['sandbox.disable']).querySelector('svg path:last-child')?.getAttribute('d')).toBe(protectedMark)

    await setValue(input, 'https://example.com/two')
    submit(input)
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('src') === 'https://example.com/two')
    role(mounted.view.container, zh.back).click()
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('src') === 'https://example.com/one')
    expect(input.value).toBe('https://example.com/one')
    frame = mounted.view.container.querySelector('iframe')!
    expect(frame.getAttribute('src')).toBe('https://example.com/one')
    expect(mounted.store.getSnapshot().byTab[TAB]?.index).toBe(0)
    role(mounted.view.container, zh.forward).click()
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('src') === 'https://example.com/two')
    expect(input.value).toBe('https://example.com/two')

    const beforeReload = mounted.store.getSnapshot().byTab[TAB]!.request!.revision
    role(mounted.view.container, zh.reload).click()
    expect(mounted.store.getSnapshot().byTab[TAB]!.request?.revision).toBe(beforeReload + 1)
    submit(input)
    expect(mounted.store.getSnapshot().byTab[TAB]!.request?.revision).toBe(beforeReload + 2)
    vi.mocked(mounted.tabActions.bindCommands).mock.calls.at(-1)![0].refresh!()
    expect(mounted.store.getSnapshot().byTab[TAB]!.request?.revision).toBe(beforeReload + 3)
  })

  it('marks later frame loads unknown and limits unsafe toolbar actions', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const mounted = await mountBrowser()
    const input = mounted.view.container.querySelector<HTMLInputElement>('input')!
    await setValue(input, 'https://example.com/one')
    submit(input)
    await waitFor(() => mounted.view.container.querySelector('iframe') !== null)
    await setValue(input, 'https://example.com/two')
    submit(input)
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('src') === 'https://example.com/two')
    const frame = mounted.view.container.querySelector('iframe')!
    const revision = mounted.store.getSnapshot().byTab[TAB]!.request!.revision

    frame.dispatchEvent(new Event('load'))
    expect(mounted.store.getSnapshot().byTab[TAB]?.navigation).toEqual({ status: 'known', revision })
    await settle()
    expect((role(mounted.view.container, zh.back) as HTMLButtonElement).disabled).toBe(false)
    frame.dispatchEvent(new Event('load'))
    expect(mounted.store.getSnapshot().byTab[TAB]?.navigation).toEqual({ status: 'unknown', revision })
    await settle()
    expect(text(mounted.view.container, zh['address.changed'])).toBeDefined()
    expect((role(mounted.view.container, zh.back) as HTMLButtonElement).disabled).toBe(true)
    expect((role(mounted.view.container, zh.forward) as HTMLButtonElement).disabled).toBe(true)
    expect((role(mounted.view.container, zh.external) as HTMLButtonElement).disabled).toBe(true)
    expect((role(mounted.view.container, zh.reload) as HTMLButtonElement).disabled).toBe(false)
    role(mounted.view.container, zh.external).click()
    expect(open).not.toHaveBeenCalled()

    role(mounted.view.container, zh.reload).click()
    expect(mounted.store.getSnapshot().byTab[TAB]?.navigation).toEqual({ status: 'loading', revision: revision + 1 })
  })

  it('shows a best-effort iframe error notice until the next controlled load', async () => {
    const mounted = await mountBrowser()
    const input = mounted.view.container.querySelector<HTMLInputElement>('input')!
    await setValue(input, 'https://example.com/one')
    submit(input)
    await waitFor(() => mounted.view.container.querySelector('iframe') !== null)
    const failedFrame = mounted.view.container.querySelector('iframe')!

    failedFrame.dispatchEvent(new Event('error'))
    expect(mounted.injected.keyedSources.browserState(TAB)?.getSnapshot().frame.error).toBeDefined()
    await waitFor(() => text(mounted.view.container, zh['load.failed']) !== undefined)
    role(mounted.view.container, zh.reload).click()
    await waitFor(() => text(mounted.view.container, zh['load.failed']) === undefined)
    failedFrame.dispatchEvent(new Event('error'))
    expect(text(mounted.view.container, zh['load.failed'])).toBeUndefined()
  })

  it('loads loopback under the default sandbox and keeps it across sandbox changes', async () => {
    const mounted = await mountBrowser()
    const input = mounted.view.container.querySelector<HTMLInputElement>('input')!
    await setValue(input, 'http://localhost:5173/')
    submit(input)
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('src') === 'http://localhost:5173/')
    expect(mounted.view.container.querySelector('iframe')?.getAttribute('sandbox')).toBe(WEB_BROWSER_SANDBOX)

    role(mounted.view.container, zh['sandbox.disable']).click()
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('sandbox') === null)
    role(mounted.view.container, zh['sandbox.enable']).click()
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('sandbox') === WEB_BROWSER_SANDBOX)
    expect(mounted.view.container.querySelector('iframe')?.getAttribute('src')).toBe('http://localhost:5173/')
  })

  it('opens known Web targets externally and consumes an initial typed navigation', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const mounted = await mountBrowser({ url: 'https://initial.example/path' })
    const input = mounted.view.container.querySelector<HTMLInputElement>('input')!
    await waitFor(() => input.value === 'https://initial.example/path')
    await waitFor(() => mounted.view.container.querySelector('iframe') !== null)
    role(mounted.view.container, zh.external).click()
    expect(open).toHaveBeenCalledWith('https://initial.example/path', '_blank', 'noopener,noreferrer')
  })

  it('keeps a rejected initial URL in the address input for editing', async () => {
    const mounted = await mountBrowser({ url: 'file:/work/index.html' })
    const input = mounted.view.container.querySelector<HTMLInputElement>('input')!
    await waitFor(() => mounted.view.container.querySelector('[role="alert"]')?.textContent === zh['error.protocol'])
    expect(input.value).toBe('file:/work/index.html')
    expect(mounted.view.container.querySelector('iframe')).toBeNull()
  })

  it('reloads the latest controlled URL instead of replaying the initial URL after a remount', async () => {
    const mounted = await mountBrowser({ url: 'https://initial.example/path' })
    const input = mounted.view.container.querySelector<HTMLInputElement>('input')!
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('src') === 'https://initial.example/path')
    await setValue(input, 'https://latest.example/path')
    submit(input)
    await waitFor(() => mounted.view.container.querySelector('iframe')?.getAttribute('src') === 'https://latest.example/path')

    const remounted = await mounted.remount()
    await waitFor(() => remounted.container.querySelector('iframe')?.getAttribute('src') === 'https://latest.example/path')
    expect(remounted.container.querySelector<HTMLInputElement>('input')!.value).toBe('https://latest.example/path')
    expect(mounted.store.getSnapshot().byTab[TAB]?.entries.at(-1)?.url).toBe('https://latest.example/path')
  })
})
