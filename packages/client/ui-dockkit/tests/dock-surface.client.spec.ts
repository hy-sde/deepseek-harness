// @vitest-environment jsdom
/** Native dock surface: panes, tabs, splits, drags, menus, floats, and the horizontal layout. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DockIntents, TabMenuExtras, TabRenderer } from '../src/contract/adapter.ts'
import type { PaneId, TabId } from '../src/contract/types.ts'
import { DockController } from '../src/engine/controller.ts'
import { dockPaneIds, getPane } from '../src/engine/tree.ts'
import { DockSurface, DockLayout, type DockLayoutProps, type DockSurfaceProps } from '../src/components/DockSurface.ts'
import { FloatLayer, type FloatLayerProps } from '../src/components/FloatLayer.ts'
import { TEST_LABELS, asPane, seededController } from './fixtures.client.ts'
import { mountNative, settle, type NativeMount } from './native-harness.ts'

afterEach(() => {
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-windows-titlebar')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function spyIntents(): DockIntents & Record<keyof DockIntents, ReturnType<typeof vi.fn>> {
  return {
    focusTab: vi.fn(), focusPane: vi.fn(), splitPane: vi.fn(), addTab: vi.fn(), closeTab: vi.fn(),
    duplicateTab: vi.fn(), floatTab: vi.fn(), unfloatPane: vi.fn(), placeTab: vi.fn(), dropTab: vi.fn(),
    moveFloat: vi.fn(), resizeFloat: vi.fn(), resizeSplit: vi.fn(),
  } as DockIntents & Record<keyof DockIntents, ReturnType<typeof vi.fn>>
}

const renderTab: TabRenderer = (h, tab) => h.p.attr('data-testid', 'body').children(tab.contentId)

function surfaceComponent(component: typeof DockSurface | typeof DockLayout) {
  return Html.component({
    name: 'DockSurfaceHost', props: componentProps<{ spec: DockSurfaceProps }>(), model: Schema.Null, message: Schema.Never,
  }).make({ init: () => null, update: $ => $.model, view: h => component(h as never, h.props.spec) as never })
}

const SurfaceHost = surfaceComponent(DockSurface)
const LayoutHost = surfaceComponent(DockLayout)

async function mountSurface(controller: DockController, intents: DockIntents, overrides: Partial<DockSurfaceProps> = {}) {
  const props: DockSurfaceProps = {
    state: controller.getSnapshot().state, canSplit: true, intents, labels: TEST_LABELS, renderTab, ...overrides,
  }
  const mount = await mountNative(SurfaceHost as never, { spec: props })
  return { ...mount, mount, props, show: async (next: Partial<DockSurfaceProps>) => { Object.assign(props,
    next); mount.setProps({ spec: { ...props } }) } }
}

async function mountLayout(controller: DockController, intents: DockIntents, overrides: Partial<DockLayoutProps> = {}) {
  const props: DockLayoutProps = {
    state: controller.getSnapshot().state, canSplit: true, intents, labels: TEST_LABELS, renderTab,
    keepMounted: undefined, active: true, ...overrides,
  }
  const mount = await mountNative(LayoutHost as never, { spec: props })
  return { ...mount, mount, props, show: async (next: Partial<DockLayoutProps>) => { Object.assign(props,
    next); mount.setProps({ spec: { ...props } }) } }
}

const box = (x: number, y: number, width: number, height: number): DOMRect =>
  ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) })

const PANE_HEIGHT = 600
const CHIP_WIDTH = 100

function layOut(panes: readonly PaneId[], paneWidth: number): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute('data-dockkit-split')) return box(0, 0, panes.length * paneWidth, PANE_HEIGHT)
    if (this.hasAttribute('data-dockkit-surface')) return box(0, 0, panes.length * paneWidth, PANE_HEIGHT)
    if (this.hasAttribute('data-dockkit-divider')) return box(0, 0, 4, PANE_HEIGHT)
    const pane = this.closest<HTMLElement>('[data-dockkit-pane]')
    const index = pane === null ? -1 : panes.indexOf(asPane(pane.dataset.dockkitPane ?? ''))
    if (pane === null || index < 0) return box(0, 0, 0, 0)
    const left = index * paneWidth
    if (this === pane) return box(left, 0, paneWidth, PANE_HEIGHT)
    const chips = [...pane.querySelectorAll('[data-dockkit-tab]')]
    if (this.hasAttribute('data-dockkit-strip')) return box(left + 1, 1, paneWidth - 2, 36)
    if (this.hasAttribute('data-dockkit-strip-tabs')) return box(left + 1, 1, chips.length * CHIP_WIDTH, 34)
    if (this.hasAttribute('data-dockkit-strip-fill')) return box(left + 1 + chips.length * CHIP_WIDTH + 32, 1, Math.max(0, paneWidth - 2 - chips.length * CHIP_WIDTH - 104), 34)
    if (this.hasAttribute('data-dockkit-tab')) return box(left + 1 + chips.indexOf(this) * CHIP_WIDTH, 1, CHIP_WIDTH, 34)
    return box(0, 0, 0, 0)
  })
}

function twoPanes(paneWidth = 420) {
  const controller = seededController()
  controller.setExpanded(true)
  controller.splitPane()
  const [first, second] = dockPaneIds(controller.getSnapshot().state)
  if (first === undefined || second === undefined) throw new Error('expected two docked panes')
  const fileTabId = controller.openContent({ contentId: 'dsh-resource://file/session/s/a.txt', title: 'a.txt', kind: 'file', paneId: first })
  const seedTabId = getPane(controller.getSnapshot().state, first).tabs[0]!
  layOut([first, second], paneWidth)
  return { controller, first, second, fileTabId, seedTabId }
}

function chip(mount: NativeMount, tabId: TabId): HTMLElement {
  const element = mount.container.querySelector<HTMLElement>(`[data-dockkit-tab="${tabId}"]`)
  if (element === null) throw new Error(`no chip for ${tabId}`)
  return element
}

function press(element: Element, from: readonly [number, number], to: readonly [number, number]): void {
  element.dispatchEvent(new PointerEvent('pointerdown', { clientX: from[0], clientY: from[1], pointerId: 7, button: 0, bubbles: true }))
  window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, clientX: to[0], clientY: to[1] }))
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, clientX: to[0], clientY: to[1] }))
}

describe('DockSurface', () => {
  it('renders each pane with its tabs and the active body, claiming the window drag row', async () => {
    const controller = seededController()
    controller.openContent({ contentId: 'dsh-resource://file/session/s/a.txt', title: 'a.txt', kind: 'file' })
    controller.setExpanded(true)
    controller.splitPane()
    const mount = await mountSurface(controller, spyIntents())
    const tabs = [...mount.container.querySelectorAll<HTMLElement>('[role="tab"]')]
    expect(tabs.map(tab => tab.textContent)).toEqual(['Start', 'a.txt', 'Start'])
    expect(mount.container.querySelector('[data-testid="body"]')?.textContent).toBe('dsh-resource://file/session/s/a.txt')
    expect(mount.container.querySelector('[data-dockkit-strip]')?.hasAttribute('data-window-drag')).toBe(true)
    await mount.dispose()

    const empty = await mountSurface(new DockController(), spyIntents())
    expect(empty.container.textContent).toContain(TEST_LABELS.emptyPane)
    await empty.dispose()
  })

  it('reports tab focus on click, pane focus from a body or strip, and nothing for the active pane', async () => {
    const { controller, first, second } = twoPanes()
    const intents = spyIntents()
    const mount = await mountSurface(controller, intents)
    const state = controller.getSnapshot().state
    const active = state.activePaneId === first ? first : second
    const other = active === first ? second : first
    const body = (paneId: PaneId) => mount.container.querySelector<HTMLElement>(`[data-dockkit-pane="${paneId}"] [data-testid="body"]`)!
    body(active).click()
    mount.container.querySelector<HTMLElement>(`[data-dockkit-strip="${active}"]`)!.click()
    expect(intents.focusPane).not.toHaveBeenCalled()
    body(other).click()
    mount.container.querySelector<HTMLElement>(`[data-dockkit-strip="${other}"]`)!.click()
    expect(intents.focusPane).toHaveBeenCalledTimes(2)
    expect(intents.focusPane).toHaveBeenCalledWith(other)
    const activeChip = mount.container.querySelector<HTMLElement>(`[data-dockkit-pane="${other}"] [data-dockkit-tab][aria-selected="true"]`)!
    activeChip.click()
    expect(intents.focusTab).toHaveBeenCalledWith(getPane(state, other).activeTabId)
    await mount.dispose()
  })

  it('reports split intents and disables or hides blocked controls', async () => {
    const controller = seededController()
    const intents = spyIntents()
    const mount = await mountSurface(controller, intents)
    mount.container.querySelector<HTMLElement>('[data-dockkit-split-button]')!.click()
    await settle()
    expect(intents.splitPane).toHaveBeenCalledWith(controller.getSnapshot().state.rootId)
    const blocked = await mountSurface(controller, intents, { canSplit: false })
    const control = blocked.container.querySelector<HTMLButtonElement>('[data-dockkit-split-button]')!
    expect(control.disabled).toBe(true)
    expect(control.parentElement?.getAttribute('aria-label')).toBe(TEST_LABELS.splitPaneDisabled)
    expect(control.getAttribute('data-dockkit-split-blocked')).toBe('budget')
    await blocked.dispose()
    const hidden = await mountSurface(controller, intents, { canSplit: false, hideSplitWhenBlocked: true })
    expect(hidden.container.querySelector('[data-dockkit-split-button]')).toBeNull()
    await hidden.dispose()
    await mount.dispose()
  })

  it('reports room readings once per distinct reading and stops observing on unmount', async () => {
    class FakeResizeObserver {
      static latest: FakeResizeObserver | undefined
      readonly observe = vi.fn()
      readonly disconnect = vi.fn()
      constructor(private readonly callback: ResizeObserverCallback) { FakeResizeObserver.latest = this }
      fire(): void { this.callback([], this as never) }
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const { controller, first, second } = twoPanes(520)
    const onRoom = vi.fn()
    const mount = await mountSurface(controller, spyIntents(), { onRoom })
    const observer = FakeResizeObserver.latest!
    expect(observer.observe).toHaveBeenCalledWith(mount.container.querySelector('[data-dockkit-surface]'))
    expect(onRoom).toHaveBeenLastCalledWith(new Map([[first, { row: true, column: true }], [second, { row: true, column: true }]]))
    const readings = onRoom.mock.calls.length
    observer.fire()
    expect(onRoom).toHaveBeenCalledTimes(readings)
    await mount.dispose()
    expect(observer.disconnect).toHaveBeenCalled()
  })

  it('settles one place or float intent per tab drag', async () => {
    const { controller, first } = twoPanes()
    const intents = spyIntents()
    const mount = await mountSurface(controller, intents)
    const source = chip(mount, getPane(controller.getSnapshot().state, first).tabs[0]!)
    press(source, [151, 18], [330, 18])
    expect(intents.placeTab).toHaveBeenCalledWith(getPane(controller.getSnapshot().state, first).tabs[0],
      expect.anything(), expect.any(Number))
    await mount.dispose()
  })

  it('opens the kit tab menu with extra rows and closes the tab from it', async () => {
    const { controller, first, seedTabId } = twoPanes()
    const intents = spyIntents()
    const renderTabMenuItems: TabMenuExtras = h => h.span.attr('data-extra-row', '').children('Extra')
    const mount = await mountSurface(controller, intents, { renderTabMenuItems })
    chip(mount, seedTabId).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
    await settle()
    expect(mount.container.querySelector('[data-extra-row]')?.textContent).toBe('Extra')
    const close = [...mount.container.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent?.includes(TEST_LABELS.closeTab))!
    close.click()
    await settle()
    expect(intents.closeTab).toHaveBeenCalledWith(seedTabId)
    void first
    await mount.dispose()
  })

  it('keeps one body container across selection changes in the horizontal layout', async () => {
    const controller = seededController()
    controller.openContent({ contentId: 'dsh-resource://file/session/s/a.txt', title: 'a.txt', kind: 'file' })
    const mount = await mountLayout(controller, spyIntents())
    const bodies = [...mount.container.querySelectorAll<HTMLElement>('[data-testid="body"]')]
    expect(bodies).toHaveLength(1)
    const before = bodies[0]!
    const [firstPane] = dockPaneIds(controller.getSnapshot().state)
    const pane = getPane(controller.getSnapshot().state, firstPane!)
    const otherChip = [...mount.container.querySelectorAll<HTMLElement>('[data-dockkit-tab]')].find(element => element.dataset.dockkitTab !== pane.activeTabId)!
    otherChip.click()
    await settle()
    const after = mount.container.querySelector<HTMLElement>('[data-testid="body"]')!
    expect(after).toBe(before)
    await mount.dispose()
  })
})

describe('FloatLayer', () => {
  function floatBench() {
    const controller = seededController()
    const tabId = controller.openContent({ contentId: 'dsh-resource://file/session/s/a.txt', title: 'a.txt', kind: 'file' })
    const paneId = controller.floatTab(tabId, { x: 100, y: 80, width: 300, height: 200 })
    const moveFloat = vi.fn()
    const resizeFloat = vi.fn()
    const unfloatPane = vi.fn()
    const closeTab = vi.fn()
    const focusPane = vi.fn()
    const intents: DockIntents = {
      focusTab: vi.fn(), focusPane, splitPane: vi.fn(), addTab: vi.fn(), closeTab, duplicateTab: vi.fn(),
      floatTab: vi.fn(), unfloatPane, placeTab: vi.fn(), dropTab: vi.fn(), moveFloat, resizeFloat, resizeSplit: vi.fn(),
    }
    const props: FloatLayerProps = { state: controller.getSnapshot().state, intents, labels: TEST_LABELS, renderTab }
    return { controller, paneId, intents, props }
  }

  const Host = Html.component({
    name: 'FloatLayerHost', props: componentProps<{ spec: FloatLayerProps }>(), model: Schema.Null, message: Schema.Never,
  }).make({ init: () => null, update: $ => $.model, view: h => FloatLayer(h as never, { props: h.props.spec }) as never })

  it('draws one floating panel and sends its header controls through intents', async () => {
    const bench = floatBench()
    const mount = await mountNative(Host as never, { spec: bench.props })
    expect(mount.container.querySelectorAll('[data-dockkit-float]')).toHaveLength(1)
    const panel = mount.container.querySelector<HTMLElement>(`[data-dockkit-float="${bench.paneId}"]`)!
    const dock = [...panel.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === TEST_LABELS.dockFloat)!
    dock.click()
    await settle()
    expect(bench.intents.unfloatPane).toHaveBeenCalledWith(bench.paneId)
    await mount.dispose()
  })

  it('reports one move intent from its grip drag', async () => {
    const bench = floatBench()
    const mount = await mountNative(Host as never, { spec: bench.props })
    const panel = mount.container.querySelector<HTMLElement>(`[data-dockkit-float="${bench.paneId}"]`)!
    const grip = panel.querySelector<HTMLElement>('[data-dockkit-float-grip]')!
    press(grip, [120, 100], [170, 140])
    expect(bench.intents.moveFloat).toHaveBeenCalledWith(bench.paneId, 150, 120)
    await mount.dispose()
  })
})
