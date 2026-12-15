/**
 * Stable tab siblings in one horizontal Grid, including viewport-positioned
 * floats. A tab's ancestors stay identical across selection, pane moves, and
 * floating, so bodies — webviews above all — keep their DOM position.
 */
import { Component, Mount, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DockIntents } from '../contract/adapter.ts'
import { legalFloatRect, movedRect, resistedRect } from '../engine/geometry.ts'
import type { FloatRect, LayoutState, PaneId, PaneNode, TabRecord } from '../contract/types.ts'
import { findTabPane, floatRect, getNode, getPane } from '../engine/tree.ts'
import type { SizePreview } from './PaneTree.ts'
import type { PaneCallbacks } from './render.ts'
import { FloatHeader, floatBounds, floatStyle, pressedControl } from './FloatLayer.ts'
import { TabPanel, TabStrip } from './TabPanel.ts'
import css from './dockkit.module.css'

/** Host policy for lazily retaining a tab body without reparenting it. */
export interface TabRetention {
  /** Whether a visited body survives hiding. */
  readonly keepMounted: ((tab: TabRecord) => boolean) | undefined
  /** Whether this layout's Session is on screen. */
  readonly active: boolean
}

/** What the horizontal layout needs. */
export interface TabLayoutProps extends TabRetention {
  readonly state: LayoutState
  readonly callbacks: PaneCallbacks
  readonly preview: SizePreview | undefined
  readonly intents: DockIntents
}

interface TabModel {
  readonly visited: boolean
  readonly preview: FloatRect | undefined
}

const TabMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Visited') }),
  Schema.Struct({ _tag: Schema.Literal('Preview'), rect: Schema.Unknown }),
  Schema.Struct({ _tag: Schema.Literal('Clear') }),
])

interface HostSyncArgs {
  readonly visible: boolean
}

/**
 * Mark the body visited on mount, keep `inert`/`aria-hidden` in step, and drop
 * focus from a body being hidden.
 */
const HostSync = Mount.makeStream('DockTabHostSync', { args: { visible: Schema.Boolean } },
  (node: HTMLElement, initial: HostSyncArgs,
    changes: Stream.Stream<HostSyncArgs>) => Stream.callback<typeof TabMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial
    const apply = (): void => {
      node.inert = !current.visible
      const focused = node.ownerDocument.activeElement
      if (!current.visible && focused instanceof HTMLElement && node.contains(focused)) focused.blur()
    }
    apply()
    Queue.offerUnsafe(queue, { _tag: 'Visited' as const })
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args; apply() }))
  }))))

interface MoveArgs {
  readonly paneId: PaneId
  readonly rect: FloatRect
  readonly intents: DockIntents
}

/**
 * Panel grip: preview the drag resisted inside the viewport, then record the
 * legal move. It reads the viewport the way the panel layer does, so a float
 * dragged past an edge behaves the same in the grid and in the layer.
 */
const MovePanel = Mount.makeStream('DockTabFloatMove', { args: { paneId: Schema.Unknown, rect: Schema.Unknown, intents: Schema.Unknown } },
  (node: HTMLElement, initial: unknown,
    changes: Stream.Stream<unknown>) => Stream.callback<typeof TabMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial as MoveArgs
    let start: FloatRect | undefined
    let origin = { x: 0, y: 0 }
    const down = (event: PointerEvent): void => {
      if (event.button !== 0 || pressedControl(event)) return
      event.preventDefault()
      start = current.rect
      origin = { x: event.clientX, y: event.clientY }
      node.setPointerCapture(event.pointerId)
      const controller = new AbortController()
      const view = node.ownerDocument.defaultView ?? window
      view.addEventListener('pointermove', (moved) => {
        if (start === undefined || moved.pointerId !== event.pointerId) return
        const desired = movedRect(start, moved.clientX - origin.x, moved.clientY - origin.y)
        Queue.offerUnsafe(queue, { _tag: 'Preview' as const, rect: resistedRect(desired, floatBounds()) })
      }, { signal: controller.signal })
      view.addEventListener('pointerup', (released) => {
        if (start === undefined || released.pointerId !== event.pointerId) return
        controller.abort()
        const legal = legalFloatRect(movedRect(start, released.clientX - origin.x, released.clientY - origin.y), floatBounds())
        current.intents.moveFloat(current.paneId, legal.x, legal.y)
        start = undefined
        Queue.offerUnsafe(queue, { _tag: 'Clear' as const })
      }, { signal: controller.signal })
      view.addEventListener('pointercancel', () => {
        controller.abort()
        start = undefined
        Queue.offerUnsafe(queue, { _tag: 'Clear' as const })
      }, { signal: controller.signal })
    }
    node.addEventListener('pointerdown', down)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('pointerdown', down) }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as MoveArgs }))
  }))))

/** Panel corner: preview the drag, then record the legal resize. */
const ResizePanel = Mount.makeStream('DockTabFloatResize', { args: { paneId: Schema.Unknown, rect: Schema.Unknown, intents: Schema.Unknown } },
  (node: HTMLElement, initial: unknown,
    changes: Stream.Stream<unknown>) => Stream.callback<typeof TabMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial as MoveArgs
    let start: FloatRect | undefined
    let origin = { x: 0, y: 0 }
    const down = (event: PointerEvent): void => {
      if (event.button !== 0) return
      event.preventDefault()
      start = current.rect
      origin = { x: event.clientX, y: event.clientY }
      node.setPointerCapture(event.pointerId)
      const controller = new AbortController()
      const view = node.ownerDocument.defaultView ?? window
      const base = start
      const sized = (x: number, y: number): FloatRect => ({
        ...base, width: Math.max(160, base.width + x), height: Math.max(120, base.height + y),
      })
      view.addEventListener('pointermove', (moved) => {
        if (start === undefined || moved.pointerId !== event.pointerId) return
        Queue.offerUnsafe(queue, { _tag: 'Preview' as const, rect: sized(moved.clientX - origin.x, moved.clientY - origin.y) })
      }, { signal: controller.signal })
      view.addEventListener('pointerup', (released) => {
        if (start === undefined || released.pointerId !== event.pointerId) return
        controller.abort()
        current.intents.resizeFloat(current.paneId, sized(released.clientX - origin.x, released.clientY - origin.y))
        start = undefined
        Queue.offerUnsafe(queue, { _tag: 'Clear' as const })
      }, { signal: controller.signal })
      view.addEventListener('pointercancel', () => {
        controller.abort()
        start = undefined
        Queue.offerUnsafe(queue, { _tag: 'Clear' as const })
      }, { signal: controller.signal })
    }
    node.addEventListener('pointerdown', down)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('pointerdown', down) }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as MoveArgs }))
  }))))

interface RaiseArgs {
  readonly paneId: PaneId
  readonly intents: DockIntents
}

/** Raising a floating panel on any press inside it. */
const RaisePanel = Mount.make('DockTabFloatRaise', { args: { paneId: Schema.Unknown, intents: Schema.Unknown } },
  (node: HTMLElement, raw: unknown) => Effect.scoped(Effect.gen(function*() {
    const { paneId, intents } = raw as RaiseArgs
    const down = (): void => { intents.focusPane(paneId) }
    node.addEventListener('pointerdown', down)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('pointerdown', down) }))
    return Component.noop
  })))

interface BodyFocusArgs {
  readonly paneId: PaneId
  readonly intents: DockIntents
  readonly floating: boolean
  readonly visible: boolean
}

/** A webview gaining focus raises its panel; a docked body focuses its pane. */
const BodyFocus = Mount.make('DockTabBodyFocus', { args: { paneId: Schema.Unknown, intents: Schema.Unknown, floating: Schema.Boolean, visible: Schema.Boolean } },
  (node: HTMLElement, initial: unknown, changes: Stream.Stream<unknown>) => Effect.scoped(Effect.gen(function*() {
    let current = initial as BodyFocusArgs
    const focus = (): void => { if (current.visible) current.intents.focusPane(current.paneId) }
    node.addEventListener('focus', focus, true)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('focus', focus, true) }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as BodyFocusArgs }))
    return Component.noop
  })))

interface TabHostProps {
  readonly state: LayoutState
  readonly callbacks: PaneCallbacks
  readonly intents: DockIntents
  readonly tab: TabRecord
  readonly pane: PaneNode
  readonly column: number
  readonly active: boolean
  readonly keepMounted: ((tab: TabRecord) => boolean) | undefined
}

/** One tab's stable container, docked or floating. */
const TabHost = Html.component({
  name: 'DockTabHost',
  props: componentProps<TabHostProps>(),
  model: componentProps<TabModel>(),
  message: TabMessage,
}).make({
  init: (): TabModel => ({ visited: false, preview: undefined }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Visited': return $.model.visited ? $.model : { ...$.model, visited: true }
      case 'Preview': return { ...$.model, preview: message.rect as FloatRect }
      case 'Clear': return { ...$.model, preview: undefined }
    }
  },
  view: (h, model) => {
    const { state, callbacks, intents, tab, pane, column, active, keepMounted } = h.props
    const floating = pane.host === 'float'
    const selected = floating || pane.activeTabId === tab.id
    const visible = active && selected && (floating || state.expanded)
    const retained = keepMounted?.(tab) ?? false
    const visited = model.visited || visible
    const depth = state.floats.indexOf(pane.id) + 1
    const recorded = floating ? floatRect(pane) : undefined
    const rect = model.preview ?? recorded
    const section = h.section
      .class(css.tabHost, floating ? css.float : css.pane)
      .attr('tabindex', '-1')
      .attr('aria-hidden', !visible ? 'true' : undefined)
      .attr('data-dockkit-content', tab.id)
      .attr('data-dockkit-pane', !floating && selected ? pane.id : undefined)
      .attr('data-dockkit-pane-active', !floating && state.activePaneId === pane.id ? '' : undefined)
      .attr('data-dockkit-float', floating ? pane.id : undefined)
      .attr('data-dockkit-float-active', floating && state.activePaneId === pane.id ? '' : undefined)
      .attr('data-dockkit-column', !floating ? `${column}` : undefined)
      .style(floatStyle(rect ?? { x: 0, y: 0, width: 0, height: 0 }, model.preview !== undefined))
      .onMount(HostSync({ visible }))
      .children(
        (() => {
          if (floating) {
            return h.div.class(css.tabHostHeader).children(FloatHeader(h, {
              paneId: pane.id, tab, labels: callbacks.labels, intents,
              renderTabTitle: callbacks.renderTabTitle, canCloseTab: callbacks.canCloseTab,
              drag: builder => builder.onMount(MovePanel({ paneId: pane.id, rect: recorded ?? { x: 0, y: 0, width: 0, height: 0 },
                intents })) as never,
            }))
          }
          return h.div.class(css.tabHostHeader).children(selected ? TabStrip(h, state, pane, callbacks) : null)
        })(),
        h.div
          .class(css.tabHostBody, floating ? css.floatBody : css.paneBody)
          .attr('data-dockkit-pane-body', floating ? undefined : '')
          .onMount(BodyFocus({ paneId: pane.id, intents, floating, visible }))
          .children(visited && (retained || (active && selected)) ? callbacks.renderTab(h, tab) : null),
        floating
          ? h.div.class(css.floatResize).attr('data-dockkit-float-resize', pane.id)
            .onMount(ResizePanel({ paneId: pane.id, rect: recorded ?? { x: 0, y: 0, width: 0, height: 0 }, intents }))
          : null,
      )
    return h.div
      .class(css.tabCell, floating && css.floatingCell)
      .attr('hidden', selected ? undefined : 'hidden')
      .attr('data-dockkit-host', floating ? 'float' : 'dock')
      .attr('data-dockkit-column', floating ? undefined : `${column}`)
      .style({ gridColumn: floating ? '1' : `${column * 2 + 1}`, gridRow: '1', order: `${floating ? depth : 0}` })
      .onMount(RaisePanel({ paneId: pane.id, intents }))
      .children(section)
  },
})

/**
 * Render one or two horizontal panes and their floats in one stable content tree.
 * @param h - the owning component's native HTML helper.
 * @param props - committed layout, gesture preview, and body retention policy.
 * @returns the horizontal layout.
 * @throws if the docked tree is not one pane or two horizontal panes.
 */
export function TabLayout<Msg>(h: Html.H<Msg>, props: TabLayoutProps): View.Content<Msg> {
  const { state, callbacks, preview } = props
  const root = getNode(state, state.rootId)
  if (root.kind === 'split' && (root.axis !== 'row' || root.children.length !== 2)) {
    throw new Error('DockLayout requires one pane or two horizontally split panes')
  }
  const panes = root.kind === 'pane' ? [root] : root.children.map(id => getPane(state, id))
  let sizes
  if (root.kind === 'split') sizes = preview?.splitId === root.id ? preview.sizes : root.sizes
  else sizes = [1]
  const columns = sizes.map(size => `minmax(0, ${size}fr)`).join(' 0px ')
  return h.div
    .class(css.tabLayout)
    .attr('data-dockkit-split', root.kind === 'split' ? root.id : undefined)
    .style({ gridTemplateColumns: columns })
    .children(
      Object.values(state.tabs).sort((a, b) => a.id.localeCompare(b.id)).map((tab) => {
        const pane = findTabPane(state, tab.id)
        return TabHost(h, {
          key: `tab:${tab.id}`,
          props: {
            state, callbacks, intents: props.intents, tab, pane,
            column: panes.findIndex(candidate => candidate.id === pane.id),
            active: props.active ?? true,
            keepMounted: props.keepMounted,
          },
        })
      }),
      panes.filter(pane => pane.tabs.length === 0).map(pane => h.div
        .class(css.emptyTabHost)
        .attr('data-dockkit-empty', '')
        .style({ gridColumn: `${panes.indexOf(pane) * 2 + 1}`, gridRow: '1' })
        .children(TabPanel(h, state, pane, callbacks))),
      root.kind === 'split'
        ? h.div.class(css.divider, css.tabLayoutDivider).attr('data-dockkit-divider', `${root.id}:0`)
          .style({ gridColumn: '2', gridRow: '1' })
        : null,
    )
}
