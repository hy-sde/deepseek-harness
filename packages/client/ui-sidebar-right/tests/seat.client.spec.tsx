// @vitest-environment jsdom
import { syncedConfig } from '@deepseek-ai/dsh-client-test-runtime'
import { apply as applyMenus, inject as injectMenus } from '@deepseek-ai/dsh-client-ui-context-menu/client'
/** Sidebar presentation and tab subscriptions through the production slot renderer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Atom } from 'effect/reactivity'
import { settle, SlotTestRuntime, type SlotView } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { ShortcutCatalogEntry, ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { MainPanelId, PanelInfo } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { PaneId, SplitId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { dockPaneIds, getPane } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { apply, inject } from '../src/client/index.ts'
import { intentsFor } from '../src/client/shell/SidebarRight.ts'
import { registerSidebarShortcuts } from '../src/client/shortcuts.ts'
import { ShortcutRegistry } from '@deepseek-ai/dsh-client-shortcuts/src/client/registry.ts'
import type { SidebarRightTabInfo, SidebarRightTabMenuOwnerProps } from '../src/client/contract/slots.ts'
import type { createSidebarRightStore } from '../src/client/stores.ts'

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    'transient-view': { text: string }
  }
}

declare module '../src/client/contract/params.ts' {
  interface SidebarRightResourceParamsMap {
    test: { line?: number; x?: number }
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** A Conversation-column stand-in rendered before the seat, opening a resource as soon as a seat is mounted. */
    'sidebar-right.test.opener': { kind: 'single'; scope: 'session'; owner: { armed: boolean } }
  }
}

const SESSION = 's-test' as SessionId
const OTHER = 's-other' as SessionId
const runtimes: SlotTestRuntime[] = []
let getAnimationsDescriptor: PropertyDescriptor | undefined

beforeEach(() => {
  getAnimationsDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations')
  Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, writable: true, value: () => [] })
})

afterEach(async () => {
  try {
    for (const runtime of runtimes.splice(0)) await runtime.dispose()
  } finally {
    vi.restoreAllMocks()
    // `CSS` and `ResizeObserver` stand-ins installed by one case never outlive it.
    vi.unstubAllGlobals()
    if (getAnimationsDescriptor === undefined) Reflect.deleteProperty(Element.prototype, 'getAnimations')
    else Object.defineProperty(Element.prototype, 'getAnimations', getAnimationsDescriptor)
  }
})

/** Run one mutation, then drain the native renderer's flush. */
async function act(fn: () => void | Promise<void>): Promise<void> {
  await fn()
  await settle()
}

/** Click one element and drain the render. */
async function click(target: Element | null | undefined): Promise<void> {
  if (target === null || target === undefined) throw new Error('expected a clickable element')
  target.dispatchEvent(Object.assign(new Event('click', { bubbles: true, cancelable: true }), { button: 0 }))
  await settle()
}

/** Dispatch one DOM event and drain the render. */
async function raise(target: Element, type: string, init: Record<string, unknown> = {}): Promise<void> {
  target.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), init))
  await settle()
}

/** Wait for a product timer to finish its work, then drain the render it scheduled. */
async function until(done: () => boolean, timeoutMs = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!done() && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5))
    await settle()
  }
  await settle()
}

/** Browser-owned animation completion controlled independently of the test clock. */
function transition(property = 'transform') {
  const done = Promise.withResolvers<Animation>()
  let state: AnimationPlayState = 'running'
  const animation = {
    transitionProperty: property,
    get playState() { return state },
    finished: done.promise,
  } as CSSTransition
  return {
    animation,
    finish: () => { state = 'finished'; done.resolve(animation) },
    cancel: () => { state = 'idle'; done.reject(new DOMException('Transition canceled', 'AbortError')) },
  }
}

/** The panel's own placement, read by the Opener's panel guard. */
const panelInfoRead = atomRead('TestOpener.panelInfo', (info: PanelInfo) => info)

/** The tab information a tab body or title seat reads. */
const tabInfoRead = atomRead('TestTabSeat.tabInfo', (info: SidebarRightTabInfo | undefined) => info)

/** Props every tab probe declares: the bound tab-information source. */
type TabProbeProps = { readonly sources: { readonly tabInfo: Atom.Atom<SidebarRightTabInfo | undefined> } }

/** The Conversation column's own placement, read by the opener's panel guard. */
type OpenerProps = TabProbeProps & { readonly sources: { readonly panelInfo: Atom.Atom<PanelInfo> }; readonly armed: boolean }



/** A page body the docking kit moves between panes; its element identity is the assertion. */
const InputBody = Html.component({
  name: 'TestInputBody',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.input.attr('data-page-input', ''),
})

/** A retained body that reports the tab information the seat bound to it. */
function retentionBody() {
  const seen: { info: SidebarRightTabInfo | undefined } = { info: undefined }
  const Body = Html.component({
    name: 'TestRetentionBody',
    props: componentProps<TabProbeProps>(),
    model: Schema.Struct({}),
    message: Schema.Never,
    reads: { tabInfo: { owner: tabInfoRead, select: (_model, props) => props.sources.tabInfo } },
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: (h) => {
      seen.info = h.reads.tabInfo
      return h.input.attr('data-retention-parity', '')
    },
  })
  return { Body, seen }
}

/** A restored body whose own model survives only while its mount does. */
function restoredBody(reported: { lifetime: AbortSignal | undefined }) {
  const Body = Html.component({
    name: 'TestRestoredBody',
    props: componentProps<TabProbeProps>(),
    model: Schema.Struct({ count: Schema.Number }),
    message: Schema.Literal('Bump'),
    reads: { tabInfo: { owner: tabInfoRead, select: (_model, props) => props.sources.tabInfo } },
  }).make({
    init: () => ({ count: 0 }),
    update: $ => ({ count: $.model.count + 1 }),
    view: (h, model) => {
      reported.lifetime = h.reads.tabInfo?.tab.signal
      return h.button
        .attr('type', 'button')
        .attr('data-restored-tab', '')
        .on('click', () => 'Bump' as const)
        .children(`${model.count}`)
    },
  })
  return Body
}

/** A page body that keeps one embedded element inside the node it mounts. */
function webviewHost(webview: HTMLElement) {
  const Attach = Mount.make('TestWebviewHost.attach', {}, (node: HTMLElement) =>
    Effect.acquireRelease(
      Effect.sync(() => { if (!node.contains(webview)) node.append(webview) }),
      () => Effect.void,
    ).pipe(Effect.as(Component.noop)))
  return Html.component({
    name: 'TestWebviewHost',
    model: Schema.Struct({}),
    message: Schema.Never,
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: h => h.div.attr('data-webview-host', '').onMount(Attach()),
  })
}

/** A guide replacement selecting for every guide, reporting the tab information it read. */
function guideReplacement(reported: { info: SidebarRightTabInfo | undefined }) {
  const Replacement = Html.component({
    name: 'TestGuideReplacement',
    props: componentProps<TabProbeProps>(),
    model: Schema.Struct({}),
    message: Schema.Never,
    reads: { tabInfo: { owner: tabInfoRead, select: (_model, props) => props.sources.tabInfo } },
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: (h) => {
      reported.info = h.reads.tabInfo
      return h.span.attr('data-guide-replacement', `${h.reads.tabInfo?.tab.navigation.revision ?? ''}`)
    },
  })
  return Replacement
}

/** A tab body drawn by the extension that replaced the builtin type. */
const ExtensionBody = Html.component({
  name: 'TestExtensionBody',
  props: componentProps<TabProbeProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: { tabInfo: { owner: tabInfoRead, select: (_model, props) => props.sources.tabInfo } },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.el('b').attr('data-extension', '').children(h.reads.tabInfo?.tab.title ?? ''),
})

/** One tab-menu row that records the owner props the seat handed it. */
function menuItem(capture: (props: SidebarRightTabMenuOwnerProps) => void) {
  return Html.component({
    name: 'TestMenuItem',
    model: Schema.Struct({}),
    message: Schema.Never,
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: (h) => {
      capture(h.props as SidebarRightTabMenuOwnerProps)
      return h.el('span')
    },
  })
}

async function mountSeat(viewportWidth = 1440, canShow = true, entryCount = 0, opener = false, keepMounted = false) {
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  const frame = { openRightbar: vi.fn(), closeRightbar: vi.fn(), panelInfo: runtime.panelInfo }
  const pin = vi.fn<(address: string, signal: AbortSignal) => void>()
  runtime.ctx.provide('layout', frame as never)
  runtime.ctx.provide('resources', { pin } as never)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  const catalog = createSnapshotStore<readonly ShortcutCatalogEntry[]>([])
  runtime.ctx.provide('shortcuts', { register: () => () => {}, catalog } as never)
  runtime.slots.installLocale(locale)
  await runtime.mount({ inject: [...injectMenus], apply: applyMenus }, syncedConfig({ resolutionTimeoutMs: 1000 }))
  await runtime.declare({
    'sidebar-right.test.opener': { kind: 'single', scope: 'session' },
    'rightbar': { kind: 'single', scope: 'root' },
    'shell.overlay': { kind: 'list', scope: 'root' },
    'conversation.session.header.corner': { kind: 'single', scope: 'session' },
  })
  await runtime.sessions.add({ id: SESSION })
  let reference = runtime.sessions.retainFor(runtime.ctx, SESSION, { source: 'mainView', facets: { conversation: true } })
  const feature = await runtime.mount({ inject: [...inject], apply })
  // The frame mounts the Conversation column before the right column, so a
  // Conversation component's mount effect runs before the seat's. The opener
  // stands in for one that opens a resource as soon as a seat is mounted — it
  // reads the published Session the way a Conversation seat does — and shows
  // only while the Conversation is selected, as the main panel does.
  const opened: string[] = []
  // A snapshot store notifies on every commit, not only on change, and the
  // opener's mount can re-acquire across renders: the probe acts once per
  // Session arriving on screen, as a Conversation seat's commit effect does.
  let arrived: string | undefined
  const TrackMounted = Mount.make('TestOpener.trackMounted', {}, () =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const sidebarRight = runtime.ctx.sidebarRight
        const openOnArrival = (): void => {
          const onScreen = sidebarRight.mounted.getSnapshot()
          const next = onScreen === undefined ? undefined : String(onScreen)
          if (next === arrived) return
          arrived = next
          // The probe stands in for a seat that acts for its own Session only:
          // the departing Session still on screen when it arms is not its arrival.
          if (next !== SESSION) return
          const address = `dsh-resource://file/session/s-test/arrival-${opened.length + 1}.txt`
          sidebarRight.openResource(address)
          opened.push(address)
        }
        const stop = sidebarRight.mounted.subscribe(openOnArrival)
        openOnArrival()
        return stop
      }),
      stop => Effect.sync(stop),
    ).pipe(Effect.as(Component.noop)))
  const Opener = Html.component({
    name: 'TestOpener',
    props: componentProps<OpenerProps>(),
    model: Schema.Struct({}),
    message: Schema.Never,
    reads: { panelInfo: { owner: panelInfoRead, select: (_model, props) => props.sources.panelInfo } },
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: h => !h.props.armed || h.reads.panelInfo.activePanelId !== null
      ? h.text('')
      : h.span.style({ display: 'contents' }).onMount(TrackMounted()),
  })
  let arm = (_armed: boolean): void => { throw new Error('mountSeat(opener = true) renders the opener') }
  let openerView: SlotView<'sidebar-right.test.opener'> | undefined
  if (opener) {
    await act(async () => { runtime.slots.register({ name: 'sidebar-right.test.opener' } as never, Opener as never) })
    const view = runtime.renderSlot('sidebar-right.test.opener', { armed: false }, { session: reference })
    openerView = view
    arm = (armed) => { void view.update({ armed }) }
  }
  const bodies = new Map<string, SidebarRightTabInfo>()
  const titles = new Map<string, SidebarRightTabInfo>()
  const bound = new Map<string, Atom.Atom<SidebarRightTabInfo | undefined>>()
  let mounts = 0
  const Body = Html.component({
    name: 'TestTabBody',
    props: componentProps<TabProbeProps>(),
    model: Schema.Struct({ instance: Schema.Number }),
    message: Schema.Never,
    reads: { tabInfo: { owner: tabInfoRead, select: (_model, props) => props.sources.tabInfo } },
  }).make({
    init: () => ({ instance: ++mounts }),
    update: $ => $.model,
    view: (h, model) => {
      const info = h.reads.tabInfo
      if (info === undefined) return h.text('')
      bodies.set(info.tab.id, info)
      bound.set(info.tab.id, h.props.sources.tabInfo)
      // The seat hands the body bound sources, never the retired hook faces.
      expect(Object.keys(h.props).filter(key => key.startsWith('use'))).toEqual([])
      return h.span
        .attr('data-tab-body', info.tab.id)
        .attr('data-instance', `${model.instance}`)
        .attr('data-revision', `${info.tab.navigation.revision}`)
    },
  })
  const Title = Html.component({
    name: 'TestTabTitle',
    props: componentProps<TabProbeProps>(),
    model: Schema.Struct({}),
    message: Schema.Never,
    reads: { tabInfo: { owner: tabInfoRead, select: (_model, props) => props.sources.tabInfo } },
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: (h) => {
      const info = h.reads.tabInfo
      if (info === undefined) return h.text('')
      titles.set(info.tab.id, info)
      return h.span.attr('data-tab-title', info.tab.id).children(info.tab.title)
    },
  })
  await act(async () => {
    runtime.ctx.sidebarRightTabs.register({
      id: 'test/text', kind: 'text', priority: 'builtin', patterns: ['dsh-resource://file/**'],
      title: address => address.slice(address.lastIndexOf('/') + 1),
      keepMounted,
      guide: Array.from({ length: entryCount }, (_, order) => ({ id: String(order), order, title: () => 'Test', description: () => 'Test page' })),
    })
    runtime.slots.register({ name: 'sidebar.right.pane.tab', key: 'test/text' } as never, Body as never)
    runtime.slots.register({ name: 'sidebar.right.pane.tab.title', key: 'test/text' } as never, Title as never)
  })
  const view = runtime.renderSlot('rightbar', { width: 420, viewportWidth, canShow })
  const registerPage = (kind: string, multiple = false): void => {
    runtime.ctx.sidebarRightTabs.register({ id: `test/${kind}`, kind, multiple, title: () => kind })
    runtime.slots.register({ name: 'sidebar.right.pane.tab', key: `test/${kind}` } as never, Body as never)
  }
  const instance = runtime.storeOf('rightbar.session', reference) as ReturnType<ReturnType<typeof createSidebarRightStore>['create']>
  const controller = runtime.ctx.sidebarRight
  const layout = () => instance.getSnapshot().bySession[SESSION]!.layout
  const open = async (name = 'a.txt', options?: Parameters<typeof controller.openResource>[1]) => {
    await act(() => { controller.openResource(`dsh-resource://file/session/s-test/${name}`, options) })
    return controller.active()!
  }
  const selectSession = async (id: SessionId): Promise<void> => {
    const next = runtime.sessions.retainFor(runtime.ctx, id, { source: 'mainView', facets: { conversation: true } })
    await act(() => {})
    await act(() => { reference.release() })
    reference = next
  }
  return {
    runtime, feature, controller, instance, actions: instance.actions, layout,
    open, selectSession, frame, pin, bodies, titles, bound, view, arm, opened, registerPage, catalog,
    openerView: () => openerView!,
  }
}

it('keeps an openContent body and its navigation through tab and Session switches', async () => {
  const h = await mountSeat()
  await act(() => { h.registerPage('transient-view') })
  await act(() => { h.controller.openContent('transient-view', { text: 'In memory' }, { key: 'k' }) })
  const tab = h.controller.active()!
  const selector = `[data-tab-body="${tab.id}"]`
  const body = element(h.view.container, selector)
  await act(() => { h.controller.openTab('guide') })
  expect(body.isConnected).toBe(true)
  await act(async () => { await h.runtime.sessions.add({ id: OTHER }) })
  await h.selectSession(OTHER)
  expect(body.isConnected).toBe(true)
  await h.selectSession(SESSION)
  await act(() => { h.controller.focus(tab.id) })
  expect(element(h.view.container, selector)).toBe(body)
  expect(h.bodies.get(tab.id)?.tab.navigation.params).toEqual({ text: 'In memory' })
  await act(() => { h.controller.close(tab.id) })
  expect(body.isConnected).toBe(false)
})

it('keeps duplicate Session Tabs independent and preserves a body through docking and float focus', async () => {
  const h = await mountSeat()
  await act(async () => {
    h.runtime.ctx.sidebarRightTabs.register({ id: 'test/shared', kind: 'shared', keepMounted: true, title: () => 'Shared' })
    h.runtime.slots.register({ name: 'sidebar.right.pane.tab', key: 'test/shared' } as never, InputBody as never)
  })
  await act(() => { h.controller.openTab('shared') })
  const tab = h.controller.active()!
  const body = document.querySelector<HTMLInputElement>('[data-page-input]')!
  const cell = body.closest('[data-dockkit-host]')
  const close = vi.fn()
  h.runtime.ctx.effect(() => h.controller.registerCloseHandler('shared', close))
  await act(() => { h.controller.openTab('shared', { replaceTab: tab.id, revealIfOpened: false }) })
  expect(close).not.toHaveBeenCalled()
  let otherPane: PaneId | undefined
  await act(() => { otherPane = h.controller.split() })
  await click(body)
  expect(h.controller.active()?.id).toBe(tab.id)
  expect(otherPane).toBeDefined()
  await act(() => { h.controller.openTab('shared', { paneId: otherPane!, revealIfOpened: false, preferNewPane: true }) })
  expect(h.controller.tabsIn(SESSION).filter(tab => tab.kind === 'shared')).toHaveLength(2)
  const duplicate = h.controller.active()!
  expect(duplicate.id).not.toBe(tab.id)
  expect(document.querySelectorAll('[data-page-input]')).toHaveLength(2)
  await act(() => { h.controller.close(duplicate.id) })
  await act(() => { h.controller.float(tab.id) })
  expect(document.querySelector('[data-page-input]')).toBe(body)
  expect(body.closest('[data-dockkit-host]')).toBe(cell)
  const floating = h.controller.focusedTarget(body)!
  expect(floating.host).toBe('float')
  await act(() => { h.actions.setExpanded(SESSION, false) })
  expect(body.closest('[hidden]')).toBeNull()
  expect(body.closest('[aria-hidden="true"]')).toBeNull()
  await act(() => { body.focus() })
  expect(h.controller.focusedTarget()?.tabId).toBe(tab.id)
  await act(() => { h.controller.dock(floating.paneId) })
  expect(document.querySelector('[data-page-input]')).toBe(body)
  // Docking expands the collapsed column, which shows the same body.
  expect(h.controller.isExpanded()).toBe(true)
  expect(body.closest('[aria-hidden="true"]')).toBeNull()
  expect(body.closest('[data-dockkit-host]')).toBe(cell)
})

it('never detaches a retained page\'s embedded element across floating replacements, page opens, moves, and collapsing', async () => {
  const h = await mountSeat()
  // A Desktop browser page keeps its `webview` in the DOM; detaching it would reload the guest.
  const webview = document.createElement('webview')
  await act(async () => {
    h.runtime.ctx.sidebarRightTabs.register({ id: 'test/webapp', kind: 'webapp', keepMounted: true, title: () => 'Web app' })
    h.runtime.slots.register({ name: 'sidebar.right.pane.tab', key: 'test/webapp' } as never, webviewHost(webview) as never)
    h.registerPage('files')
  })
  await act(() => { h.controller.openTab('webapp') })
  const page = h.controller.active()!
  const parent = webview.parentElement
  expect(webview.isConnected).toBe(true)
  const observer = new MutationObserver(() => {})
  observer.observe(h.view.container, { childList: true, subtree: true })
  const detached = (): Node[] => observer.takeRecords()
    .flatMap(record => [...record.removedNodes]).filter(node => node === webview || node.contains(webview))
  const kept = (): void => {
    expect(detached()).toEqual([])
    expect(webview.isConnected).toBe(true)
    expect(webview.parentElement).toBe(parent)
  }

  // A floating tab is replaced in its panel by new content, then reveals content already open.
  const a = await h.open('a.txt')
  await act(() => { h.controller.float(a.id) })
  await h.open('b.txt', { replaceTab: a.id })
  kept()
  const floating = h.controller.active()!
  await h.open('c.txt')
  await h.open('c.txt', { replaceTab: floating.id })
  kept()
  // A page opens from a docked target and from a floating one.
  await act(() => { h.controller.openTabFromTarget('files', h.controller.commandTarget()!) })
  kept()
  const target = h.controller.focusedTarget(element(h.view.container, `[data-tab-body="${floating.id}"]`))!
  await act(() => { h.controller.openTabFromTarget('files', target) })
  kept()
  // The page itself floats, docks, and moves to another pane.
  await act(() => { h.controller.float(page.id) })
  kept()
  const float = h.layout().floats.find(id => getPane(h.layout(), id).tabs.includes(page.id))!
  await act(() => { h.controller.dock(float) })
  kept()
  let other: PaneId | undefined
  await act(() => { other = h.controller.split() })
  await act(() => { h.actions.placeTab(SESSION, page.id, other!, 0) })
  expect(getPane(h.layout(), other!).tabs).toContain(page.id)
  kept()
  await act(() => { h.controller.toggleExpanded() })
  expect(h.layout().expanded).toBe(false)
  await act(() => { h.controller.toggleExpanded() })
  kept()
  observer.disconnect()
})

it('retains a collapsed Session Tab and remounts an unretained hidden body', async () => {
  const h = await mountSeat()
  const { Body, seen } = retentionBody()
  await act(async () => {
    h.runtime.ctx.sidebarRightTabs.register({ id: 'test/retention', kind: 'retention', title: () => 'Retention' })
    h.runtime.slots.register({ name: 'sidebar.right.pane.tab', key: 'test/retention' } as never, Body as never)
  })
  await act(() => { h.controller.openTab('retention') })
  const tab = h.controller.active()!
  const body = document.querySelector('[data-retention-parity]')!
  const signal = seen.info!.tab.signal
  await act(() => { h.controller.toggleExpanded() })
  expect(body.isConnected).toBe(true)
  expect(seen.info!.sidebar.expanded).toBe(false)
  expect(seen.info!.tab.visible).toBe(false)
  await act(() => { h.controller.toggleExpanded() })
  expect(document.querySelector('[data-retention-parity]')).toBe(body)
  await act(() => { h.controller.openTab('guide') })
  expect(body.isConnected).toBe(false)
  expect(signal.aborted).toBe(false)
  await act(() => { h.controller.focus(tab.id) })
  expect(document.querySelector('[data-retention-parity]')).not.toBe(body)
  expect(seen.info!.tab.signal).toBe(signal)
})

it('rebinds a restored Session Tab lifetime even when close and undo share one render', async () => {
  const h = await mountSeat()
  const reported: { lifetime: AbortSignal | undefined } = { lifetime: undefined }
  const Body = restoredBody(reported)
  await act(async () => {
    h.runtime.ctx.sidebarRightTabs.register({ id: 'test/restored', kind: 'restored', keepMounted: true, title: () => 'Restored' })
    h.runtime.slots.register({ name: 'sidebar.right.pane.tab', key: 'test/restored' } as never, Body as never)
  })
  await act(() => { h.controller.openTab('restored') })
  const tab = h.controller.active()!
  const original = document.querySelector('[data-restored-tab]')!
  const before = reported.lifetime!
  await click(original)
  await act(() => { h.controller.close(tab.id); h.controller._undo() })
  expect(h.controller.active()?.id).toBe(tab.id)
  expect(before.aborted).toBe(true)
  expect(reported.lifetime).not.toBe(before)
  // The renderer reconciles the tab host in place, so one element and one body
  // model outlive the close and its undo while the lifetime is rebound.
  expect(document.querySelector('[data-restored-tab]')).toBe(original)
  expect(original.isConnected).toBe(true)
  expect(original.textContent).toBe('1')
})

function element(container: HTMLElement, selector: string): HTMLElement {
  const node = container.querySelector<HTMLElement>(selector)
  if (node === null) throw new Error(`expected ${selector}`)
  return node
}

describe('RightbarSeat presentation', () => {
  it('keeps a background retained body through standard-source registration and removal', async () => {
    const h = await mountSeat(1440, true, 0, false, true)
    const tab = await h.open('retained.txt')
    const body = element(h.view.container, `[data-tab-body="${tab.id}"]`)
    await act(async () => { await h.runtime.sessions.add({ id: OTHER }) })
    await h.selectSession(OTHER)
    expect(body.isConnected).toBe(true)
    let withdraw = () => {}
    await act(() => {
      withdraw = h.runtime.ctx.uiSession.provide({
        props: ['sidebarRetentionProbe'],
        resolve: () => ({ props: { sidebarRetentionProbe: true } }),
      })
    })
    expect(element(h.view.container, `[data-tab-body="${tab.id}"]`)).toBe(body)
    await act(withdraw)
    expect(element(h.view.container, `[data-tab-body="${tab.id}"]`)).toBe(body)
    await act(async () => { await h.selectSession(SESSION) })
    expect(element(h.view.container, `[data-tab-body="${tab.id}"]`)).toBe(body)
    expect(h.bodies.get(tab.id)?.tab.signal.aborted).toBe(false)
  })

  it('releases the departing editable selection while retaining its draft', async () => {
    const h = await mountSeat()
    await act(() => { h.registerPage('files') })
    const editor = document.createElement('div')
    editor.setAttribute('contenteditable', 'true')
    editor.tabIndex = 0
    editor.textContent = 'unsent draft'
    // jsdom does not implement the browser's inherited contenteditable flag.
    Object.defineProperty(editor, 'isContentEditable', { value: true })
    h.view.container.append(editor)
    editor.focus()
    const selection = document.getSelection()!
    selection.selectAllChildren(editor)
    selection.collapseToEnd()
    await act(() => { h.controller.openTabFromTarget('files', h.controller.commandTarget()!) })
    expect(document.activeElement?.hasAttribute('data-dockkit-pane')).toBe(true)
    expect(editor.contains(selection.anchorNode)).toBe(false)
    expect(editor.textContent).toBe('unsent draft')
  })

  it.each(['macos', 'windows'] as const)('keeps %s close commands on newly opened, revealed and replaced pages', async (platform) => {
    const h = await mountSeat()
    await act(() => { h.registerPage('browser', true); h.registerPage('files'); h.registerPage('terminal', true) })
    const registry = new ShortcutRegistry('desktop', platform)
    const closeWindow = vi.fn()
    h.runtime.ctx.effect(() => registerSidebarShortcuts({ register: command => registry.register(command),
      runtime: 'desktop' }, h.controller, h.runtime.ctx.locale.bind('sidebarRight'), closeWindow))
    const focusedPane = () => document.activeElement?.getAttribute('data-dockkit-pane')
      ?? document.activeElement?.getAttribute('data-dockkit-float')
    const close = async (): Promise<void> => {
      await act(() => { registry.dispatch({ code: 'KeyW', meta: platform === 'macos', control: platform === 'windows',
        alt: false, shift: false, repeat: false, composing: false, defaultPrevented: false },
      { target: document.activeElement, region: 'page', modal: null }, vi.fn()) })
    }
    const composer = document.createElement('textarea')
    h.view.container.append(composer)
    composer.focus()
    await act(() => { h.controller.toggleExpanded() })
    expect(focusedPane()).toBe(h.layout().activePaneId)
    await close()
    expect(h.layout().expanded).toBe(false)
    expect(closeWindow).not.toHaveBeenCalled()
    await act(() => { h.controller.toggleExpanded() })
    await act(() => { h.controller.openTabFromTarget('browser', h.controller.commandTarget()!) })
    expect(Object.values(h.layout().tabs).map(tab => tab.kind)).toEqual(['browser'])
    expect(focusedPane()).toBe(h.layout().activePaneId)
    const input = document.createElement('input')
    element(h.view.container, '[data-tab-body]').append(input)
    input.focus()
    await act(() => { h.controller.openTabFromTarget('browser', h.controller.commandTarget()!) })
    expect(input.isConnected).toBe(false)
    expect(focusedPane()).toBe(h.layout().activePaneId)
    await close()
    expect(Object.values(h.layout().tabs).map(tab => tab.kind)).toEqual(['browser'])
    await act(() => { h.controller.openTabFromTarget('files', h.controller.commandTarget()!) })
    const files = h.controller.active()!
    await act(() => { h.controller.openTabFromTarget('browser', h.controller.commandTarget()!) })
    await act(() => { h.controller.openTabFromTarget('files', h.controller.commandTarget()!) })
    expect(h.controller.active()?.id).toBe(files.id)
    expect(focusedPane()).toBe(h.layout().activePaneId)
    await act(() => { h.controller.float(files.id) })
    const float = document.querySelector<HTMLElement>('[data-dockkit-float]')!
    float.focus()
    await act(() => { h.controller.openTabFromTarget('files', h.controller.commandTarget()!) })
    expect(focusedPane()).toBe(float.dataset.dockkitFloat)
    await act(() => { h.controller.openTabFromTarget('terminal', h.controller.commandTarget()!) })
    expect(document.activeElement?.hasAttribute('data-dockkit-pane')).toBe(true)
    expect(h.controller.active()?.kind).toBe('terminal')
    await close()
    expect(h.layout().tabs[files.id]).toBeDefined()
    expect(closeWindow).not.toHaveBeenCalled()
    const outside = document.createElement('input')
    h.view.container.append(outside)
    outside.focus()
    await close()
    expect(closeWindow).toHaveBeenCalledOnce()
  })

  it('focuses the new pane after splitting replaces the focused pane DOM', async () => {
    const h = await mountSeat()
    await h.open()
    element(h.view.container, '[data-dockkit-tab]').focus()
    let created: PaneId | undefined
    await act(() => { created = h.controller.split() })
    expect(document.activeElement?.getAttribute('data-dockkit-pane')).toBe(created)
  })

  it('focuses the dock on expansion while leaving floating focus alone on collapse', async () => {
    const h = await mountSeat()
    const tab = await h.open()
    await act(() => { h.controller.float(tab.id) })
    const floating = element(h.view.container, '[data-dockkit-float]')
    floating.focus()
    await act(() => { h.controller.toggleExpanded() })
    expect(document.activeElement).toBe(floating)
    await act(() => { h.controller.toggleExpanded() })
    expect(document.activeElement?.getAttribute('data-dockkit-pane')).toBe(dockPaneIds(h.layout())[0])
  })

  it('retains the focused page when its body moves between docked and floating panes', async () => {
    const h = await mountSeat()
    const tab = await h.open()
    const input = document.createElement('input')
    document.querySelector<HTMLElement>('[data-tab-body]')!.append(input)
    input.focus()
    await act(async () => { h.controller.float(tab.id) })
    expect(document.activeElement).toBe(input)
    const paneId = input.closest<HTMLElement>('[data-dockkit-float]')?.dataset.dockkitFloat as PaneId | undefined
    expect(paneId).toBeDefined()
    await act(async () => { h.controller.dock(paneId!) })
    expect(document.activeElement).toBe(input)
    expect(input.closest<HTMLElement>('[data-dockkit-pane]')?.dataset.dockkitPane).toBe(h.layout().activePaneId)
  })

  it('hides for a global main panel and retains the Session sidebar state', async () => {
    const h = await mountSeat()
    await h.open('retained.txt')
    const retained = h.layout()
    await act(() => { h.runtime.panelInfo.set({ activePanelId: 'other-panel' as MainPanelId }) })
    expect(element(h.view.container, '[data-sidebar-right-session]').hidden).toBe(true)
    expect(h.frame.closeRightbar).toHaveBeenCalled()
    expect(h.layout()).toBe(retained)
    await act(() => { h.runtime.panelInfo.set({ activePanelId: null }) })
    expect(h.view.container.querySelector('[data-sidebar-right-panel]')).not.toBeNull()
    expect(h.layout()).toBe(retained)
  })

  it('names the on-screen Session before a Conversation opener acts in the commit that returns from a global panel', async () => {
    const h = await mountSeat(1440, true, 0, true)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(h.controller.mounted.getSnapshot()).toBe(SESSION)
    // Armed while the Session is already on screen: the ordinary case.
    await act(() => { h.arm(true) })
    expect(h.opened).toHaveLength(1)
    expect(Object.values(h.layout().tabs).map(tab => tab.contentId)).toEqual(h.opened)
    // A global panel takes the Conversation's place and hides the Sidebar.
    await act(() => { h.runtime.panelInfo.set({ activePanelId: 'other-panel' as MainPanelId }) })
    expect(element(h.view.container, '[data-sidebar-right-session]').hidden).toBe(true)
    expect(h.controller.mounted.getSnapshot()).toBeUndefined()
    // Returning names the Session before the Conversation renders, so the
    // opener's effect in that commit opens into the Session's store.
    await act(() => { h.runtime.panelInfo.set({ activePanelId: null }) })
    expect(h.controller.mounted.getSnapshot()).toBe(SESSION)
    expect(h.opened).toHaveLength(2)
    expect(Object.values(h.layout().tabs).map(tab => tab.contentId)).toEqual(h.opened)
    expect(h.controller.active()?.contentId).toBe(h.opened[1])
    expect(errors.mock.calls.map(call => String(call[0])).filter(text => text.includes('slot entry crashed'))).toEqual([])
    expect(document.querySelector('[data-slot-error]')).toBeNull()
  })

  it('keeps the on-screen Session through its own store commits', async () => {
    const h = await mountSeat(1440, true, 0, true)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const published: (SessionId | undefined)[] = []
    const stop = h.controller.mounted.subscribe(() => { published.push(h.controller.mounted.getSnapshot()) })
    try {
      // The opener mounts in the commit that also carries a store commit of the
      // seat, and its effect runs before the seat's own effects.
      await act(() => {
        h.actions.toggleExpanded(SESSION)
        h.arm(true)
      })
      expect(published).toEqual([])
      expect(h.opened).toHaveLength(1)
      expect(Object.values(h.layout().tabs).map(tab => tab.contentId)).toContain(h.opened[0])
      expect(errors.mock.calls.map(call => String(call[0])).filter(text => text.includes('slot entry crashed'))).toEqual([])
    } finally { stop() }
  })

  it('names the arriving Session before a Conversation opener acts in the commit that switches Sessions', async () => {
    const h = await mountSeat(1440, true, 0, true)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    // The opener holds its own reference, as the Conversation does for its Session.
    const conversation = h.runtime.sessions.retainFor(h.runtime.ctx, SESSION)
    await act(() => h.openerView().update({ armed: false }, { session: conversation }))
    await act(async () => { await h.runtime.sessions.add({ id: OTHER }) })
    await act(async () => { await h.selectSession(OTHER) })
    expect(h.controller.mounted.getSnapshot()).toBe(OTHER)
    // Switching back swaps the seats in the commit that mounts the opener: the
    // departing seat leaves, and the arriving one renders after the opener.
    await act(async () => {
      await h.selectSession(SESSION)
      await h.openerView().update({ armed: true }, { session: conversation })
    })
    expect(h.controller.mounted.getSnapshot()).toBe(SESSION)
    expect(h.opened).toHaveLength(1)
    expect(Object.values(h.layout().tabs).map(tab => tab.contentId)).toContain(h.opened[0])
    expect(errors.mock.calls.map(call => String(call[0])).filter(text => text.includes('slot entry crashed'))).toEqual([])
    conversation.release()
  })

  it.each([0, 1, 2])('selects the default from %i guide entries and protects only a sole guide', async (entryCount) => {
    const h = await mountSeat(1440, true, entryCount)
    await act(() => { h.controller.toggleExpanded() })
    const initial = Object.values(h.layout().tabs)[0]!
    expect(initial.kind).toBe(entryCount === 1 ? 'text' : 'guide')
    if (entryCount !== 1) {
      expect(h.view.container.querySelectorAll('[data-dockkit-tab-close]')).toHaveLength(0)
      const before = h.layout()
      await act(() => { h.controller.close(initial.id) })
      expect(h.layout()).toBe(before)
      await raise(element(h.view.container, '[data-dockkit-tab]'), 'contextmenu')
      expect(document.querySelector('[data-dockkit-tab-menu] [role^="menuitem"]')).toBeNull()
      expect(h.view.container.querySelector('[data-dockkit-add-tab]')).toBeNull()
      return
    }
    expect(h.view.container.querySelector(`[data-dockkit-tab-close="${initial.id}"]`)).not.toBeNull()
    await act(() => { h.controller.close(initial.id) })
    expect(h.layout().expanded).toBe(false)
    // The close leaves the layout empty; the next expansion reseeds.
    expect(Object.keys(h.layout().tabs)).toHaveLength(0)
    await act(() => { h.controller.toggleExpanded() })
    const reseeded = Object.values(h.layout().tabs)[0]!
    expect(reseeded.kind).toBe('text')
    expect(reseeded.id).not.toBe(initial.id)
    await click(element(h.view.container, '[data-dockkit-add-tab]'))
    const guide = Object.values(h.layout().tabs).find(tab => tab.kind === 'guide')!
    expect(h.view.container.querySelector('[data-dockkit-add-tab]')).toBeNull()
    expect(h.view.container.querySelector(`[data-dockkit-tab-close="${reseeded.id}"]`)).not.toBeNull()
    expect(h.view.container.querySelector(`[data-dockkit-tab-close="${guide.id}"]`)).not.toBeNull()
    await act(() => { h.controller.close(reseeded.id) })
    expect(h.layout().tabs[reseeded.id]).toBeUndefined()
    expect(h.view.container.querySelector(`[data-dockkit-tab-close="${guide.id}"]`)).toBeNull()
    const preview = await h.open('ordinary.txt')
    expect(h.view.container.querySelector(`[data-dockkit-tab-close="${preview.id}"]`)).not.toBeNull()
    await act(() => { h.controller.close(preview.id) })
    expect(h.layout().tabs[preview.id]).toBeUndefined()
    expect(Object.keys(h.layout().tabs)).toEqual([guide.id])
    expect(h.view.container.querySelectorAll('[data-dockkit-tab-close]')).toHaveLength(0)
    await act(() => { h.controller.split() })
    expect(Object.values(h.layout().tabs).map(tab => tab.kind)).toEqual(['guide', 'text'])
  })

  it('offers close for a floating tab while the docked pane keeps its sole tab', async () => {
    const h = await mountSeat()
    const floating = await h.open('floating.txt')
    await act(() => { h.controller.float(floating.id) })
    const paneId = getPane(h.layout(), h.layout().floats[0]!).id
    expect(h.view.container.querySelector('[data-dockkit-tab-close]')).toBeNull()
    const close = document.querySelector<HTMLButtonElement>(`[data-dockkit-float-close="${paneId}"]`)
    expect(close).not.toBeNull()

    await click(close)

    expect(h.layout().tabs[floating.id]).toBeUndefined()
    expect(h.layout().floats).toHaveLength(0)
    expect(getPane(h.layout(), h.layout().rootId).tabs).toHaveLength(1)
  })

  it('keeps the panel mounted while collapsed and releases the frame on unmount', async () => {
    const h = await mountSeat()
    const panel = element(h.view.container, '[data-sidebar-right-panel]')
    expect(panel.hasAttribute('data-sidebar-right-open')).toBe(false)
    expect(panel.getAttribute('aria-hidden')).toBe('true')
    expect(h.frame.closeRightbar).toHaveBeenCalled()
    await h.open()
    expect(element(h.view.container, '[data-sidebar-right-panel]')).toBe(panel)
    expect(panel.hasAttribute('data-sidebar-right-open')).toBe(true)
    expect(h.frame.openRightbar).toHaveBeenLastCalledWith(true, false)
    await h.runtime.dispose()
    expect(h.frame.closeRightbar).toHaveBeenCalled()
  })

  it('marks the panel as opening from the opening render until its slide ends', async () => {
    const h = await mountSeat()
    const panel = element(h.view.container, '[data-sidebar-right-panel]')
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(false)
    await h.open()
    // The tab the opening seeds mounts under the mark, so it starts at the closed position.
    const host = element(h.view.container, "[data-dockkit-host='dock']")
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(true)
    await raise(host, 'transitionend')
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(false)
    await act(() => { h.actions.splitPane(SESSION) })
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(false)
    await click(element(h.view.container, '[data-sidebar-right-toggle]'))
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(false)
    await act(() => { h.actions.setExpanded(SESSION, true) })
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(true)
    // Closing before the slide ends clears the mark.
    await click(element(h.view.container, '[data-sidebar-right-toggle]'))
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(false)
    // Leaving the screen cancels the slide, so returning shows the items in place.
    await act(() => { h.actions.setExpanded(SESSION, true) })
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(true)
    await act(() => { h.runtime.panelInfo.set({ activePanelId: 'other-panel' as MainPanelId }) })
    await act(() => { h.runtime.panelInfo.set({ activePanelId: null }) })
    expect(panel.hasAttribute('data-sidebar-right-opening')).toBe(false)
  })

  it('resizes the split panel without writing an inherited slide distance', async () => {
    const h = await mountSeat()
    await h.open()
    const panel = element(h.view.container, '[data-sidebar-right-panel]')
    await raise(element(panel, "[data-dockkit-host='dock']"), 'transitionend')
    await act(() => { h.actions.splitPane(SESSION) })
    expect(h.view.container.querySelectorAll('[data-dockkit-pane]')).toHaveLength(2)
    for (const width of [518, 620]) {
      await h.view.update({ width, viewportWidth: 1440, canShow: true })
      expect(panel.style.getPropertyValue('--dsh-sidebar-right-panel-width')).toBe(`${width}px`)
      expect(panel.style.getPropertyValue('--dsh-sidebar-width')).toBe('')
    }
    await act(() => { h.actions.setExpanded(SESSION, false) })
    expect(panel.style.getPropertyValue('--dsh-sidebar-right-panel-width')).toBe('620px')
  })

  it('fills the viewport without replacing the content tree or releasing the wide track', async () => {
    const h = await mountSeat()
    const tab = await h.open()
    const panel = element(h.view.container, '[data-sidebar-right-panel]')
    const body = element(h.view.container, '[data-tab-body]')
    expect(panel.style.getPropertyValue('--dsh-sidebar-right-panel-width')).toBe('420px')
    await click(element(h.view.container, '[data-sidebar-right-mode]'))
    expect(h.layout().mode).toBe('fullscreen')
    expect(panel.style.getPropertyValue('--dsh-sidebar-right-panel-width')).toBe('calc(100vw + 1px)')
    expect(panel.dataset['sidebarRightPanel']).toBe('fullscreen')
    expect(element(h.view.container, '[data-tab-body]')).toBe(body)
    expect(h.frame.openRightbar).toHaveBeenLastCalledWith(true, true)
    expect(h.bodies.get(tab.id)?.sidebar).toEqual({ expanded: true, fullscreen: true })
    await click(element(h.view.container, '[data-sidebar-right-mode]'))
    expect(panel.style.getPropertyValue('--dsh-sidebar-right-panel-width')).toBe('420px')
    expect(element(h.view.container, '[data-tab-body]')).toBe(body)
    expect(h.frame.openRightbar).toHaveBeenLastCalledWith(true, false)
    await click(element(h.view.container, '[data-sidebar-right-toggle]'))
    expect(h.layout().expanded).toBe(false)
    expect(h.frame.closeRightbar).toHaveBeenCalled()
  })

  it('derives narrow fullscreen without recording mode and returns to normal when widened', async () => {
    const h = await mountSeat(767, false)
    await h.open()
    expect(h.layout().mode).toBe('push')
    expect(h.frame.openRightbar).toHaveBeenLastCalledWith(false, true)
    const stored = h.instance.getSnapshot()
    const body = element(h.view.container, '[data-tab-body]')
    await h.view.update({ width: 420, viewportWidth: 768, canShow: true })
    expect(h.instance.getSnapshot()).toBe(stored)
    expect(element(h.view.container, '[data-tab-body]')).toBe(body)
    expect(h.frame.openRightbar).toHaveBeenLastCalledWith(true, false)
  })

  it('closes on automatic fullscreen exit and stays closed after widening', async () => {
    const h = await mountSeat(500, false)
    const tab = await h.open()
    const signal = h.bodies.get(tab.id)!.tab.signal
    await click(element(h.view.container, '[data-sidebar-right-mode]'))
    expect(h.layout().expanded).toBe(false)
    expect(h.layout().mode).toBe('push')
    const stored = h.instance.getSnapshot()
    await h.view.update({ width: 420, viewportWidth: 1440, canShow: true })
    expect(h.instance.getSnapshot()).toBe(stored)
    expect(h.layout().tabs[tab.id]).toBeDefined()
    expect(signal.aborted).toBe(false)
    expect(h.layout().expanded).toBe(false)
  })

  it('applies the automatic fullscreen rule of the width it renders at to the fullscreen command', async () => {
    const h = await mountSeat()
    await h.open()
    // Narrowed below the automatic fullscreen width, the command closes the panel.
    await h.view.update({ width: 420, viewportWidth: 700, canShow: false })
    await click(element(h.view.container, '[data-sidebar-right-mode]'))
    expect(h.layout().expanded).toBe(false)
    expect(h.layout().mode).toBe('push')
    // Widened again, the command switches the recorded mode.
    await h.view.update({ width: 420, viewportWidth: 1440, canShow: true })
    await act(() => { h.controller.toggleExpanded() })
    await click(element(h.view.container, '[data-sidebar-right-mode]'))
    expect(h.layout().expanded).toBe(true)
    expect(h.layout().mode).toBe('fullscreen')
  })

  it('preserves manual fullscreen through narrow and wide viewport changes', async () => {
    const h = await mountSeat()
    await h.open()
    await click(element(h.view.container, '[data-sidebar-right-mode]'))
    const stored = h.instance.getSnapshot()
    await h.view.update({ width: 420, viewportWidth: 500, canShow: false })
    expect(h.frame.openRightbar).toHaveBeenLastCalledWith(false, true)
    await h.view.update({ width: 420, viewportWidth: 1440, canShow: true })
    expect(h.frame.openRightbar).toHaveBeenLastCalledWith(true, true)
    expect(h.instance.getSnapshot()).toBe(stored)
  })

  it('collapses a normal panel that cannot fit without clearing records or reopening on growth', async () => {
    const h = await mountSeat()
    const tab = await h.open()
    const signal = h.bodies.get(tab.id)!.tab.signal
    await h.view.update({ width: 420, viewportWidth: 900, canShow: false })
    expect(h.layout().expanded).toBe(false)
    expect(h.layout().tabs[tab.id]).toBeDefined()
    expect(signal.aborted).toBe(false)
    const stored = h.instance.getSnapshot()
    await h.view.update({ width: 420, viewportWidth: 1440, canShow: true })
    expect(h.instance.getSnapshot()).toBe(stored)
    expect(h.layout().expanded).toBe(false)
  })
})

describe('RightbarSeat fullscreen entry', () => {
  it('retains the previous report until its transform finishes, then leaves the track in place on exit', async () => {
    const h = await mountSeat()
    await act(() => { h.actions.setMode(SESSION, 'fullscreen') })
    const panel = element(h.view.container, '[data-sidebar-right-panel]')
    const slide = transition()
    const unrelated = transition('opacity')
    vi.spyOn(panel, 'getAnimations').mockReturnValue([slide.animation, unrelated.animation])
    h.frame.closeRightbar.mockClear()
    await h.open()
    expect(panel.hasAttribute('data-sidebar-right-open')).toBe(true)
    expect(panel.dataset['sidebarRightPanel']).toBe('fullscreen')
    expect(h.frame.openRightbar).not.toHaveBeenCalled()
    expect(h.frame.closeRightbar).not.toHaveBeenCalled()
    await act(async () => { slide.finish(); await slide.animation.finished })
    expect(h.frame.openRightbar).toHaveBeenCalledExactlyOnceWith(true, true)
    await click(element(h.view.container, '[data-sidebar-right-mode]'))
    expect(h.frame.openRightbar).toHaveBeenLastCalledWith(true, false)
    unrelated.finish()
  })

  it('reports immediately without a transform transition, including zero-duration and reduced-motion entry', async () => {
    const h = await mountSeat()
    await act(() => { h.actions.setMode(SESSION, 'fullscreen') })
    const unrelated = transition('opacity')
    const ended = transition()
    ended.finish()
    vi.spyOn(element(h.view.container, '[data-sidebar-right-panel]'), 'getAnimations')
      .mockReturnValue([unrelated.animation, ended.animation])
    await h.open()
    expect(h.frame.openRightbar).toHaveBeenCalledExactlyOnceWith(true, true)
    unrelated.finish()
  })

  it('reports when reduced motion cancels the entering transition', async () => {
    const h = await mountSeat(767, false)
    const slide = transition()
    vi.spyOn(element(h.view.container, '[data-sidebar-right-panel]'), 'getAnimations').mockReturnValue([slide.animation])
    await h.open()
    expect(h.frame.openRightbar).not.toHaveBeenCalled()
    await act(async () => { slide.cancel(); await Promise.allSettled([slide.animation.finished]) })
    expect(h.frame.openRightbar).toHaveBeenCalledExactlyOnceWith(false, true)
  })

  it('waits for a replacement transform after cancellation', async () => {
    const h = await mountSeat(767, false)
    const first = transition()
    const replacement = transition()
    const animations = vi.spyOn(element(h.view.container, '[data-sidebar-right-panel]'), 'getAnimations')
      .mockReturnValue([first.animation])
    await h.open()
    animations.mockReturnValue([replacement.animation])
    await act(async () => { first.cancel(); await Promise.allSettled([first.animation.finished]) })
    expect(h.frame.openRightbar).not.toHaveBeenCalled()
    await act(async () => { replacement.finish(); await replacement.animation.finished })
    expect(h.frame.openRightbar).toHaveBeenCalledExactlyOnceWith(false, true)
  })

  it.each(['close', 'push', 'session', 'unmount'])('ignores a late completion after %s', async (change) => {
    const h = await mountSeat()
    await act(() => { h.actions.setMode(SESSION, 'fullscreen') })
    const slide = transition()
    vi.spyOn(element(h.view.container, '[data-sidebar-right-panel]'), 'getAnimations').mockReturnValue([slide.animation])
    await h.open()
    expect(h.frame.openRightbar).not.toHaveBeenCalled()
    if (change === 'close') await click(element(h.view.container, '[data-sidebar-right-toggle]'))
    else if (change === 'push') await click(element(h.view.container, '[data-sidebar-right-mode]'))
    else if (change === 'session') {
      await h.runtime.sessions.add({ id: OTHER })
      await h.selectSession(OTHER)
      await act(() => { h.controller.openResource('dsh-resource://file/session/s-other/b.txt') })
    } else await h.runtime.dispose()
    const openCalls = [...h.frame.openRightbar.mock.calls]
    const closeCalls = h.frame.closeRightbar.mock.calls.length
    await act(async () => { slide.finish(); await slide.animation.finished })
    expect(h.frame.openRightbar.mock.calls).toEqual(openCalls)
    expect(h.frame.closeRightbar).toHaveBeenCalledTimes(closeCalls)
  })

  it('uses the current viewport report when entry crosses the fullscreen breakpoint', async () => {
    const h = await mountSeat()
    await act(() => { h.actions.setMode(SESSION, 'fullscreen') })
    const slide = transition()
    vi.spyOn(element(h.view.container, '[data-sidebar-right-panel]'), 'getAnimations').mockReturnValue([slide.animation])
    await h.open()
    await h.view.update({ width: 420, viewportWidth: 500, canShow: false })
    expect(h.frame.openRightbar).not.toHaveBeenCalled()
    await act(async () => { slide.finish(); await slide.animation.finished })
    expect(h.frame.openRightbar).toHaveBeenCalledExactlyOnceWith(false, true)
  })

  it('does not delay normal presentation behind its slide', async () => {
    const h = await mountSeat()
    const slide = transition()
    const animations = vi.spyOn(element(h.view.container, '[data-sidebar-right-panel]'), 'getAnimations')
      .mockReturnValue([slide.animation])
    await h.open()
    expect(h.frame.openRightbar).toHaveBeenCalledExactlyOnceWith(true, false)
    expect(animations).not.toHaveBeenCalled()
    slide.finish()
  })
})

describe('slot-owned useTabInfo', () => {
  it('updates body and title navigation with no layout commit and retains the bound hook', async () => {
    const h = await mountSeat()
    const tab = await h.open('a.txt', { params: { line: 3 } })
    const stored = h.instance.getSnapshot()
    const bound = h.bound.get(tab.id)
    const signal = h.bodies.get(tab.id)!.tab.signal
    await act(() => { h.controller.tabDomain.navigate(SESSION, tab.id, { address: tab.contentId, params: { line: 7 } }) })
    expect(h.instance.getSnapshot()).toBe(stored)
    expect(h.bound.get(tab.id)).toBe(bound)
    expect(h.bodies.get(tab.id)?.tab.navigation).toEqual({ address: tab.contentId, params: { line: 7 }, revision: 2 })
    expect(h.titles.get(tab.id)?.tab.navigation).toBe(h.bodies.get(tab.id)?.tab.navigation)
    expect(h.bodies.get(tab.id)?.tab.signal).toBe(signal)
    expect(element(h.view.container, '[data-tab-body]').dataset['revision']).toBe('2')
  })

  it('isolates same-kind record state and reports inactive titles, hiding, floating and docking', async () => {
    const h = await mountSeat()
    const a = await h.open('a.txt')
    const b = await h.open('b.txt')
    const bodyB = element(h.view.container, '[data-tab-body]')
    expect(h.titles.get(a.id)?.tab.visible).toBe(true)
    await act(() => { h.actions.focusTab(SESSION, a.id) })
    const bodyA = element(h.view.container, '[data-tab-body]')
    expect(bodyA.dataset['instance']).not.toBe(bodyB.dataset['instance'])
    expect(bodyA.dataset['tabBody']).toBe(a.id)
    const signal = h.bodies.get(a.id)!.tab.signal
    const docked = h.bodies.get(a.id)!.panel.id
    expect(h.bodies.get(a.id)?.panel).toEqual({ id: docked, isFloating: false })
    expect(h.titles.get(a.id)?.panel).toEqual({ id: docked, isFloating: false })
    await act(() => { h.actions.setExpanded(SESSION, false) })
    expect(h.bodies.get(a.id)?.tab.visible).toBe(false)
    expect(h.titles.get(a.id)?.tab.visible).toBe(false)
    expect(h.titles.get(b.id)?.tab.visible).toBe(false)
    expect(element(h.view.container, '[data-tab-body]')).toBe(bodyA)
    expect(signal.aborted).toBe(false)
    await act(() => { h.controller.float(a.id) })
    expect(h.bodies.get(a.id)?.tab.visible).toBe(true)
    const paneId = h.bodies.get(a.id)!.panel.id
    expect(h.layout().floats).toContain(paneId)
    expect(h.bodies.get(a.id)?.panel).toEqual({ id: paneId, isFloating: true })
    expect(h.titles.get(a.id)?.panel).toEqual({ id: paneId, isFloating: true })
    expect(h.bodies.get(a.id)?.tab.id).toBe(a.id)
    await act(() => { h.controller.dock(paneId) })
    expect(h.layout().floats).toHaveLength(0)
    expect(h.bodies.get(a.id)?.panel).toEqual({ id: docked, isFloating: false })
    expect(h.titles.get(a.id)?.panel).toEqual({ id: docked, isFloating: false })
    expect(h.bodies.get(a.id)?.tab.id).toBe(a.id)
    expect(h.bodies.get(a.id)?.tab.signal).toBe(signal)
  })

  it('keeps session records and navigation while unmounted, aborting only removal and plugin unload', async () => {
    const h = await mountSeat()
    const own = await h.open()
    const info = h.bodies.get(own.id)!
    const stored = h.instance.getSnapshot()
    await h.runtime.sessions.add({ id: OTHER })
    expect(h.instance.getSnapshot()).toBe(stored)
    expect(info.tab.signal.aborted).toBe(false)
    await h.selectSession(OTHER)
    await act(() => { h.controller.openResource('dsh-resource://file/session/s-other/other.txt', { params: { line: 9 } }) })
    const otherTab = h.controller.active()!
    expect(otherTab.id).toBe(own.id)
    const otherInfo = h.bodies.get(otherTab.id)!
    expect(otherInfo.tab.signal).not.toBe(info.tab.signal)
    await act(() => { info.tab.actions.openResource('dsh-resource://file/session/s-test/b.txt') })
    expect(Object.values(h.layout().tabs).map(tab => tab.title)).toContain('b.txt')
    expect(h.controller.active()?.contentId).toBe(otherTab.contentId)
    expect(h.bodies.get(otherTab.id)?.tab.navigation.params).toEqual({ line: 9 })
    await act(() => { info.tab.actions.close() })
    expect(info.tab.signal.aborted).toBe(true)
    expect(otherInfo.tab.signal.aborted).toBe(false)
    const remaining = h.bodies.get(h.controller.active()!.id)!
    expect(remaining.tab.navigation.revision).toBe(1)
    await h.feature.dispose()
    expect(remaining.tab.signal.aborted).toBe(true)
    expect(otherInfo.tab.signal.aborted).toBe(true)
    expect(h.runtime.ctx.get('sidebarRight')).toBeUndefined()
  })

  it('updates guide replacements through the same hook and guide boxes through framework injection', async () => {
    const h = await mountSeat()
    // The first expansion seeds the guide the replacement renders over.
    await act(() => { h.controller.toggleExpanded() })
    const reported: { info: SidebarRightTabInfo | undefined } = { info: undefined }
    const Replacement = guideReplacement(reported)
    await act(async () => {
      h.runtime.ctx.sidebarRightTabs.register({
        id: 'test/files', kind: 'files', title: () => 'Files',
        guide: [{ id: 'default', order: 1, title: () => 'Files' }],
      })
    })
    expect(h.view.container.querySelector('[data-sidebar-right-guide-entry="files"]')).not.toBeNull()
    await act(async () => {
      h.runtime.slots.register({ name: 'sidebar.right.tab.guide', select: () => true } as never, Replacement as never)
    })
    const captured = (): SidebarRightTabInfo => {
      if (reported.info === undefined) throw new Error('the guide replacement read no tab information')
      return reported.info
    }
    expect(h.view.container.querySelector('[data-sidebar-right-guide]')).toBeNull()
    expect(captured().tab.kind).toBe('guide')
    await act(() => { h.controller.openTab('guide') })
    const stored = h.instance.getSnapshot()
    const guide = h.controller.active()!
    await act(() => { h.controller.tabDomain.navigate(SESSION, guide.id, { address: guide.contentId, params: undefined }) })
    expect(h.instance.getSnapshot()).toBe(stored)
    expect(captured().tab.navigation.revision).toBe(2)
    expect(element(h.view.container, '[data-guide-replacement]').dataset['guideReplacement']).toBe('2')
    expect(captured().sidebar.expanded).toBe(true)
  })

  it('follows type replacement and returns to the builtin when it leaves', async () => {
    const h = await mountSeat()
    await h.open()
    let release = () => {}
    await act(async () => {
      release = h.runtime.ctx.sidebarRightTabs.register({ id: 'extension/text', kind: 'text', title: () => 'Extension' })
      h.runtime.slots.register({ name: 'sidebar.right.pane.tab', key: 'extension/text' } as never, ExtensionBody as never)
    })
    expect(element(h.view.container, '[data-extension]').textContent).toBe('a.txt')
    await act(async () => { release() })
    expect(h.view.container.querySelector('[data-extension]')).toBeNull()
    expect(h.view.container.querySelector('[data-tab-body]')).not.toBeNull()
  })

  it('renders unavailable kinds and keeps menu tab/dismiss arguments', async () => {
    const h = await mountSeat()
    let menu: SidebarRightTabMenuOwnerProps | undefined
    const MenuItem = menuItem((props) => { menu = props })
    await act(async () => {
      h.runtime.slots.register({ name: 'sidebar.right.tab.menu.item', id: 'test' } as never, MenuItem as never)
      h.actions.openContent(SESSION, { kind: 'missing', contentId: 'missing://content', title: 'Missing' }, () => {})
    })
    expect(h.view.container.querySelector('[data-sidebar-right-unavailable]')).not.toBeNull()
    const chip = element(h.view.container, '[data-dockkit-tab]')
    h.runtime.renderSlot('shell.overlay', {})
    await raise(chip, 'contextmenu')
    // The menu prepares its rows on its own timer, then renders them.
    await until(() => menu !== undefined)
    expect(menu).toBeDefined()
    expect(menu?.tab.id).toBe(chip.getAttribute('data-dockkit-tab'))
    await act(() => { menu?.dismiss() })
    expect(document.querySelector('[data-dockkit-tab-menu]')).toBeNull()
  })

  it('keeps the current binding in the disabled split tooltip when it changes or is cleared', async () => {
    // jsdom ships no CSS.escape, which the tooltip's anchor lookup needs.
    vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
    const h = await mountSeat()
    const split: ShortcutCatalogEntry = {
      id: 'pane.split' as ShortcutCommandId, label: 'Split', aliases: [],
      binding: { code: 'Backslash', modifiers: ['meta'] }, modified: false, conflicts: [], issue: null,
      keys: ['⌘', '\\'], aria: 'Meta+\\',
    }
    await act(() => {
      h.runtime.ctx.locale.setLocale('en')
      h.catalog.set([split])
      h.controller.toggleExpanded()
      h.controller.split()
    })
    const anchor = element(h.view.container, '[data-dockkit-split-button]').parentElement!
    await raise(anchor, 'keydown', { key: 'Tab' })
    // The tooltip's anchor is the split control itself; the disabled tooltip
    // shows for a focused control, as a focus move from the keyboard reaches it.
    await raise(element(h.view.container, '[data-dockkit-split-button]'), 'focusin')
    expect(document.querySelector('[role="tooltip"]')?.getAttribute('aria-label')).toBe('Two panes is the limit ⌘ \\')
    await act(() => { h.catalog.set([{ ...split, binding: { code: 'KeyG', modifiers: ['control'] },
      keys: ['Ctrl', '+', 'G'], aria: 'Control+G' }]) })
    expect(document.querySelector('[role="tooltip"]')?.getAttribute('aria-label')).toBe('Two panes is the limit Ctrl + G')
    await act(() => { h.catalog.set([{ ...split, binding: null, keys: [], aria: undefined }]) })
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Two panes is the limit')
  })

  it('advertises configured pane and page-close controls', async () => {
    const h = await mountSeat()
    const entry = (id: string): ShortcutCatalogEntry => ({ id: id as ShortcutCommandId,
      label: id, aliases: [], binding: null, modified: true, conflicts: [], issue: null,
      keys: ['Ctrl', 'G'], aria: 'Control+G' })
    await act(() => {
      h.catalog.set(['page.close', 'pane.fullscreen.toggle', 'sidebar.right.toggle'].map(entry))
      h.controller.toggleExpanded()
    })
    for (const selector of ['[data-sidebar-right-mode]', '[data-sidebar-right-toggle]']) {
      expect(element(h.view.container, selector).getAttribute('aria-keyshortcuts')).toBe('Control+G')
    }
  })

  it('explains the two-pane limit and adds a guide only to a pane without one', async () => {
    const h = await mountSeat()
    // Expanding first seeds the left pane's guide; only the right pane will lack one.
    await act(() => { h.controller.toggleExpanded() })
    await h.open()
    const splitButtons = () => h.view.container.querySelectorAll<HTMLButtonElement>('[data-dockkit-split-button]')
    expect(splitButtons()).toHaveLength(1)
    await act(() => { h.controller.split() })
    expect(dockPaneIds(h.layout())).toHaveLength(2)
    const stored = h.instance.getSnapshot()
    await act(() => { expect(h.controller.split()).toBeUndefined() })
    expect(h.instance.getSnapshot()).toBe(stored)
    expect(splitButtons()).toHaveLength(2)
    expect([...splitButtons()].every(button => button.hasAttribute('disabled'))).toBe(true)
    const right = dockPaneIds(h.layout())[1]!
    await h.open('right.txt', { paneId: right })
    const guide = getPane(h.layout(), right).tabs.find(id => h.layout().tabs[id]?.kind === 'guide')!
    await act(() => { h.actions.closeTab(SESSION, guide) })
    const add = element(h.view.container, '[data-dockkit-add-tab]')
    expect(add.closest('[data-dockkit-pane]')?.getAttribute('data-dockkit-pane')).toBe(right)
    await click(add)
    expect(getPane(h.layout(), right).tabs.filter(id => h.layout().tabs[id]?.kind === 'guide')).toHaveLength(1)
    const closing = [...getPane(h.layout(), right).tabs]
    await act(() => { for (const tabId of closing) h.actions.closeTab(SESSION, tabId) })
    expect(dockPaneIds(h.layout())).toHaveLength(1)
    expect(splitButtons()).toHaveLength(1)
    expect(splitButtons()[0]?.disabled).toBe(false)
  })
})

describe('intentsFor — the kit\'s gestures as one session\'s store actions', () => {
  it('binds every intent to the session, and asks the navigation face for a guide on add', async () => {
    const actions = {
      focusTab: vi.fn(), focusPane: vi.fn(), splitPane: vi.fn(), closeTab: vi.fn(), duplicateTab: vi.fn(),
      floatTab: vi.fn(), unfloatPane: vi.fn(), placeTab: vi.fn(), dropTab: vi.fn(), moveFloat: vi.fn(),
      resizeFloat: vi.fn(), resizeSplit: vi.fn(),
    }
    const openTab = vi.fn()
    const intents = intentsFor(SESSION, actions as unknown as Parameters<typeof intentsFor>[1], openTab)
    const rect = { x: 1, y: 2, width: 300, height: 200 }
    const TAB_1 = 'tab-1' as TabId
    const PANE_1 = 'pane-1' as PaneId
    const PANE_2 = 'pane-2' as PaneId
    const SPLIT_1 = 'split-1' as SplitId
    intents.focusTab(TAB_1)
    intents.focusPane(PANE_1)
    intents.splitPane(PANE_1)
    intents.closeTab(TAB_1)
    intents.duplicateTab(TAB_1)
    intents.floatTab(TAB_1, rect)
    intents.unfloatPane(PANE_2)
    intents.placeTab(TAB_1, PANE_1, 0)
    intents.dropTab(TAB_1, PANE_1, 'right')
    intents.moveFloat(PANE_2, 30, 40)
    intents.resizeFloat(PANE_2, rect)
    intents.resizeSplit(SPLIT_1, [0.3, 0.7])
    expect(actions.focusTab).toHaveBeenCalledWith(SESSION, TAB_1)
    expect(actions.focusPane).toHaveBeenCalledWith(SESSION, PANE_1)
    expect(actions.splitPane).toHaveBeenCalledWith(SESSION, PANE_1)
    expect(actions.closeTab).toHaveBeenCalledWith(SESSION, TAB_1)
    expect(actions.duplicateTab).toHaveBeenCalledWith(SESSION, TAB_1)
    expect(actions.floatTab).toHaveBeenCalledWith(SESSION, TAB_1, rect)
    expect(actions.unfloatPane).toHaveBeenCalledWith(SESSION, PANE_2)
    expect(actions.placeTab).toHaveBeenCalledWith(SESSION, TAB_1, PANE_1, 0)
    expect(actions.dropTab).toHaveBeenCalledWith(SESSION, TAB_1, PANE_1, 'right')
    expect(actions.moveFloat).toHaveBeenCalledWith(SESSION, PANE_2, 30, 40)
    expect(actions.resizeFloat).toHaveBeenCalledWith(SESSION, PANE_2, rect)
    expect(actions.resizeSplit).toHaveBeenCalledWith(SESSION, SPLIT_1, [0.3, 0.7])
    // The add control is the guide opened by kind, in that pane, beside any guide elsewhere.
    intents.addTab(PANE_1)
    expect(openTab).toHaveBeenCalledWith('guide', { paneId: PANE_1, revealIfOpened: false })
  })
})

it('keeps a resource tab and reports a synchronous cleanup failure from its close button', async () => {
  const h = await mountSeat()
  const tab = await h.open('terminal')
  const failure = new Error('process still running')
  const release = h.controller.registerCloseHandler('text', () => { throw failure })
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await click(element(h.view.container, `[data-dockkit-tab-close="${tab.id}"]`))
    await expect.poll(() => logged.mock.calls).toEqual([['Sidebar tab close failed:', failure]])
    expect(h.layout().tabs[tab.id]).toBeDefined()
    release()
    await click(element(h.view.container, `[data-dockkit-tab-close="${tab.id}"]`))
    expect(h.layout().tabs[tab.id]).toBeUndefined()
  } finally {
    logged.mockRestore()
    release()
  }
})

describe('the reveal glow', () => {
  it('marks the pane of a revealed tab already on screen, docked or floating, restarts on a repeat, and clears when the animation ends', async () => {
    const h = await mountSeat()
    const a = await h.open('a.txt')
    await h.open('b.txt')
    const marked = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-sidebar-right-flash]')]
    expect(marked()).toEqual([])
    // Switching back to a background tab is the visible change and marks nothing.
    await h.open('a.txt')
    expect(marked()).toEqual([])
    await h.open('a.txt')
    const pane = document.querySelector<HTMLElement>(`[data-dockkit-pane="${h.layout().activePaneId}"]`)!
    expect(marked()).toEqual([pane])
    expect(pane.dataset.sidebarRightFlash).toBe('odd')
    await h.open('a.txt')
    expect(pane.dataset.sidebarRightFlash).toBe('even')
    await raise(pane, 'animationend')
    expect(marked()).toEqual([])
    await act(() => { h.controller.float(a.id) })
    await h.open('a.txt')
    const floating = document.querySelector<HTMLElement>('[data-dockkit-float]')!
    expect(marked()).toEqual([floating])
    await raise(floating, 'animationend')
    // An open that lands new content marks nothing.
    await h.open('c.txt')
    expect(marked()).toEqual([])
  })

  it('plays each request once and only on screen: a hidden Session ends its glow and never replays it, and a later mount skips it', async () => {
    const h = await mountSeat()
    await h.open('a.txt')
    await h.open('b.txt')
    const marked = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-sidebar-right-flash]')]
    await h.open('b.txt')
    expect(marked()).toHaveLength(1)
    await act(() => { h.runtime.panelInfo.set({ activePanelId: 'other-panel' as MainPanelId }) })
    expect(marked()).toEqual([])
    await act(() => { h.runtime.panelInfo.set({ activePanelId: null }) })
    expect(marked()).toEqual([])
    // A request whose Session is hidden in the same commit is dropped, not deferred.
    await act(() => {
      h.controller.openResource('dsh-resource://file/session/s-test/b.txt')
      h.runtime.panelInfo.set({ activePanelId: 'other-panel' as MainPanelId })
    })
    expect(marked()).toEqual([])
    await act(() => { h.runtime.panelInfo.set({ activePanelId: null }) })
    expect(marked()).toEqual([])
    // A second panel for the Session mounts after the request and leaves it unplayed.
    const again = h.runtime.renderSlot('rightbar', { width: 420, viewportWidth: 1440, canShow: true })
    expect(again.container.querySelector('[data-dockkit-pane]')).not.toBeNull()
    expect(marked()).toEqual([])
    // A new request still plays.
    await h.open('b.txt')
    expect(marked().length).toBeGreaterThan(0)
  })
})
