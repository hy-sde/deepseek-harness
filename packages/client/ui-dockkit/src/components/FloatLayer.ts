/**
 * The floating panel: one overlay per floating pane, bottom-to-top in the
 * model's z order. A floating pane hosts exactly one tab; its header is the
 * strip's row holding that tab's chip, never selectable or closable from the
 * chip, and the send-back and close controls. Pressing a panel's body raises it.
 * Its grip and corner report through their gesture instead: a press released in
 * place is a click and raises the panel; a drag records the move or resize, and
 * that operation raises the panel itself, so one gesture is one intent.
 */
import { Component, Mount, type View } from '@effect/ui'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { IconCloseOutlineRegular, IconPanelLeftOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DockIntents, DockLabels, TabRenderer } from '../contract/adapter.ts'
import type { FloatRect, LayoutState, PaneId, TabId, TabRecord } from '../contract/types.ts'
import { FLOAT_MIN_SIZE } from '../engine/constraints.ts'
import { boundedResize, legalFloatRect, movedRect, resistedRect, resizedRect, type FloatBounds } from '../engine/geometry.ts'
import { floatRect, getPane, getTab, onlyTabId } from '../engine/tree.ts'
import { GestureOwner } from './pointer.ts'
import css from './dockkit.module.css'
import { TabTitle } from './TabTitle.ts'

/** The layout whose `floats` a layer draws. */
export interface FloatLayerProps {
  readonly state: LayoutState
  readonly intents: DockIntents
  readonly labels: DockLabels
  readonly renderTab: TabRenderer
  /** Whether a floating tab offers its close control; defaults to true. */
  readonly canCloseTab?: (tabId: TabId) => boolean
  /** The panel header's title content; omit to show the record's `title` text. */
  readonly renderTabTitle?: TabRenderer
}

/** Where one panel draws: grid cell inside a stable content tree, or a viewport overlay. */
export type FloatPlacement =
  | { readonly layout: 'grid'; readonly column: number; readonly depth: number }
  | { readonly layout: 'layer' }

/**
 * The viewport region panels stay inside, read from the page that draws them.
 * @returns the region, with the caption's height as the floor where the window
 * draws a Windows titlebar.
 */
export function floatBounds(): FloatBounds {
  const root = document.documentElement
  const windows = root.hasAttribute('data-windows-titlebar')
  const caption = windows && !root.hasAttribute('data-fullscreen')
    ? Number.parseFloat(root.style.getPropertyValue('--dsh-windows-titlebar-height')) : 0
  const captionTop = Number.isFinite(caption) ? caption : 0
  return { top: windows ? captionTop + 20 : 0, width: window.innerWidth, height: window.innerHeight }
}

/**
 * Inline position of a floating panel.
 * @param rect - floating panel rectangle.
 * @param lifted - whether to position with left/top/width/height instead of CSS variables.
 * @returns the inline style.
 */
export function floatStyle(rect: FloatRect, lifted: boolean): Html.Style {
  if (lifted) return { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` }
  return {
    '--dsh-dockkit-float-x': `${rect.x}px`,
    '--dsh-dockkit-float-y': `${rect.y}px`,
    '--dsh-dockkit-float-width': `${rect.width}px`,
    '--dsh-dockkit-float-height': `${rect.height}px`,
  }
}

type FloatMessageType = typeof FloatMessage.Type

interface FloatModel {
  readonly preview: FloatRect | undefined
}

const FloatMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Preview'), rect: Schema.Unknown }),
  Schema.Struct({ _tag: Schema.Literal('Clear') }),
])

interface MoveArgs {
  readonly paneId: PaneId
  readonly rect: FloatRect
  readonly intents: DockIntents
}

/**
 * Whether a press landed on a control the panel draws rather than on the panel
 * itself. The grip carries the dock and close buttons, and a press on one of
 * them is a click: claiming it as a drag would call `preventDefault` on the
 * press and cancel the compatibility mouse events that deliver that click.
 * @param event - the press.
 * @returns whether the press belongs to a control inside the panel.
 */
export function pressedControl(event: PointerEvent): boolean {
  const target = event.target
  return target instanceof Element && target.closest('button, a[href], input, textarea, select, [role="button"]') !== null
}

/** Follow the pointer from a panel grip, previewing inside the viewport, settling the legal rectangle. */
const FloatMove = Mount.makeStream('DockFloatMove', { args: { paneId: Schema.Unknown, rect: Schema.Unknown, intents: Schema.Unknown } },
  (node: HTMLElement, initial: unknown,
    changes: Stream.Stream<unknown>) => Stream.callback<typeof FloatMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial as MoveArgs
    const gesture = new GestureOwner()
    let start: FloatRect | undefined
    let origin = { x: 0, y: 0 }
    const down = (event: PointerEvent): void => {
      if (event.button !== 0 || pressedControl(event)) return
      event.preventDefault()
      start = current.rect
      origin = { x: event.clientX, y: event.clientY }
      gesture.begin(node, event.pointerId, {
        move: (moved) => {
          if (start === undefined) return
          const desired = movedRect(start, moved.clientX - origin.x, moved.clientY - origin.y)
          Queue.offerUnsafe(queue, { _tag: 'Preview' as const, rect: resistedRect(desired, floatBounds()) })
        },
        up: (released) => {
          if (start === undefined) return
          const legal = legalFloatRect(movedRect(start, released.clientX - origin.x, released.clientY - origin.y), floatBounds())
          start = undefined
          current.intents.moveFloat(current.paneId, legal.x, legal.y)
          Queue.offerUnsafe(queue, { _tag: 'Clear' as const })
        },
      }, () => { Queue.offerUnsafe(queue, { _tag: 'Clear' as const }) })
    }
    node.addEventListener('pointerdown', down)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('pointerdown', down); gesture.dispose() }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as MoveArgs }))
  }))))

// ResizeArgs is part of the resize mount's contract.
interface ResizeArgs {
  readonly paneId: PaneId
  readonly rect: FloatRect
  readonly intents: DockIntents
}

/** Follow the pointer from a panel corner, settling a legal resize. */
const FloatResize = Mount.makeStream('DockFloatResize', { args: { paneId: Schema.Unknown, rect: Schema.Unknown, intents: Schema.Unknown } },
  (node: HTMLElement, initial: unknown,
    changes: Stream.Stream<unknown>) => Stream.callback<typeof FloatMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial as ResizeArgs
    const gesture = new GestureOwner()
    let start: FloatRect | undefined
    let origin = { x: 0, y: 0 }
    const down = (event: PointerEvent): void => {
      if (event.button !== 0) return
      event.preventDefault()
      start = current.rect
      origin = { x: event.clientX, y: event.clientY }
      gesture.begin(node, event.pointerId, {
        move: (moved) => {
          if (start === undefined) return
          const desired = resizedRect(start, moved.clientX - origin.x, moved.clientY - origin.y, FLOAT_MIN_SIZE)
          Queue.offerUnsafe(queue, { _tag: 'Preview' as const, rect: boundedResize(desired, floatBounds(), FLOAT_MIN_SIZE) })
        },
        up: (released) => {
          if (start === undefined) return
          const desired = resizedRect(start, released.clientX - origin.x, released.clientY - origin.y, FLOAT_MIN_SIZE)
          start = undefined
          current.intents.resizeFloat(current.paneId, boundedResize(desired, floatBounds(), FLOAT_MIN_SIZE))
          Queue.offerUnsafe(queue, { _tag: 'Clear' as const })
        },
      }, () => { Queue.offerUnsafe(queue, { _tag: 'Clear' as const }) })
    }
    node.addEventListener('pointerdown', down)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('pointerdown', down); gesture.dispose() }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as MoveArgs }))
  }))))

interface RaiseArgs {
  readonly paneId: PaneId
  readonly intents: DockIntents
}

/** Raise the panel on a press anywhere in it. */
const RaiseOnPress = Mount.make('DockFloatRaise', { args: { paneId: Schema.Unknown, intents: Schema.Unknown } },
  (node: HTMLElement, raw: unknown) => Effect.scoped(Effect.gen(function*() {
    const { paneId, intents } = raw as RaiseArgs
    const down = (): void => { intents.focusPane(paneId) }
    node.addEventListener('pointerdown', down)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('pointerdown', down) }))
    return Component.noop
  })))

interface FocusArgs {
  readonly paneId: PaneId
  readonly intents: DockIntents
  readonly visible: boolean
}

/** A webview gaining focus raises its panel; a docked body asks its pane to focus. */
const FocusBody = Mount.make('DockFloatFocusBody', { args: { paneId: Schema.Unknown, intents: Schema.Unknown, visible: Schema.Boolean } },
  (node: HTMLElement, initial: unknown, changes: Stream.Stream<unknown>) => Effect.scoped(Effect.gen(function*() {
    let current = initial as FocusArgs
    const focus = (): void => { if (current.visible) current.intents.focusPane(current.paneId) }
    node.addEventListener('focus', focus, true)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('focus', focus, true) }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as FocusArgs }))
    return Component.noop
  })))

/**
 * A panel header: the chip's title and the send-back/close controls.
 * @param h - the owning component's native HTML helper.
 * @param options - pane id, tab, labels, intents, title renderer, close check, and drag decorator.
 * @returns the floating panel header.
 */
export function FloatHeader<Msg>(h: Html.H<Msg>, options: {
  readonly paneId: PaneId
  readonly tab: TabRecord
  readonly labels: DockLabels
  readonly intents: DockIntents
  readonly renderTabTitle: TabRenderer | undefined
  readonly canCloseTab: (tabId: TabId) => boolean
  readonly drag: ((builder: Html.Element<unknown, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>) => Html.Element<unknown, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>) | undefined
}): View.Content<Msg> {
  const { paneId, tab, labels, intents, renderTabTitle, canCloseTab, drag } = options
  let header = h.div.class(css.floatHeader).attr('data-window-drag-exclude', '')
    .attr('data-dockkit-float-grip', paneId)
    .children(
      h.div.class(css.tab, css.floatTab).attr('role', 'presentation').children(
        TabTitle(h, renderTabTitle === undefined ? h.text(tab.title) : renderTabTitle(h, tab)),
      ),
      h.div.class(css.floatControls).children(
        Tooltip(h, {
          key: 'dock',
          props: { label: labels.dockFloat, side: 'bottom', delayMs: 500 },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.button.attr('type', 'button').class(css.iconButton).attr('aria-label', labels.dockFloat)
              .attr('data-dockkit-float-dock', paneId).on('click', () => { intents.unfloatPane(paneId) })
              .children(IconPanelLeftOutlineRegular(h, { props: {} }))),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
        canCloseTab(tab.id)
          ? Tooltip(h, {
            key: 'close',
            props: { label: labels.closeFloat, side: 'bottom', delayMs: 500 },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(h.button.attr('type', 'button').class(css.iconButton).attr('aria-label', labels.closeFloat)
                .attr('data-dockkit-float-close', paneId).on('click', () => { intents.closeTab(tab.id) })
                .children(IconCloseOutlineRegular(h, { props: {} }))),
              tip.open ? tip.popup(h.span) : null,
            ),
          })
          : null,
      ),
    )
  if (drag !== undefined) header = drag(header as never) as never
  return header
}

/** One floating panel, its gestures and its body. */
export const FloatPanel = Html.component({
  name: 'DockFloatPanel',
  props: componentProps<{
    state: LayoutState
    paneId: PaneId
    labels: DockLabels
    intents: DockIntents
    renderTab: TabRenderer
    renderTabTitle: TabRenderer | undefined
    canCloseTab: ((tabId: TabId) => boolean) | undefined
    active: boolean
    placement: FloatPlacement
  }>(),
  model: componentProps<FloatModel>(),
  message: FloatMessage,
}).make({
  init: (): FloatModel => ({ preview: undefined }),
  update: (_$, message) => message._tag === 'Preview'
    ? { preview: message.rect as FloatRect }
    : { preview: undefined },
  view: (h, model) => {
    const props = h.props
    const { state, paneId, labels, intents, renderTab, renderTabTitle, active, placement } = props
    const pane = getPane(state, paneId)
    const tab = getTab(state, onlyTabId(pane))
    const rect = floatRect(pane)
    const preview = model.preview
    const lifted = preview !== undefined
    const drawRect = preview ?? rect
    const depth = state.floats.indexOf(paneId) + 1
    const canClose = props.canCloseTab ?? (() => true)
    const cell = h.div
      .class(css.tabCell, css.floatingCell)
      .attr('data-dockkit-host', 'float')
      .style(placement.layout === 'grid'
        ? { gridColumn: '1', gridRow: '1', order: `${depth}` }
        : { order: `${depth}` })
      .children(
        h.section
          .class(css.tabHost, css.float)
          .attr('tabindex', '-1')
          .attr('data-dockkit-content', tab.id)
          .attr('data-dockkit-float', paneId)
          .attr('data-dockkit-float-active', state.activePaneId === paneId ? '' : undefined)
          .style(floatStyle(drawRect, lifted))
          .onMount(RaiseOnPress({ paneId, intents }))
          .children(
            h.div.class(css.tabHostHeader).children(FloatHeader(h, {
              paneId, tab, labels, intents, renderTabTitle, canCloseTab: canClose,
              drag: builder => (builder as never as Html.Element<FloatMessageType, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>).onMount(FloatMove({ paneId, rect, intents })) as never,
            })),
            h.div
              .class(css.tabHostBody, css.floatBody)
              .onMount(FocusBody({ paneId, intents, visible: active }))
              .children(renderTab(h, tab)),
            h.div
              .class(css.floatResize)
              .attr('data-dockkit-float-resize', paneId)
              .onMount(FloatResize({ paneId, rect, intents })),
          ),
      )
    return cell
  },
})

/** The floating layer for an embedder that portals it independently of the docked tree. */
export const FloatLayer = Html.component({
  name: 'DockFloatLayer',
  props: componentProps<FloatLayerProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const { state, intents, labels, renderTab, canCloseTab, renderTabTitle } = props
    return h.div.class(css.floatLayer).attr('data-dockkit-float-layer', '').children(...state.floats.map(paneId => FloatPanel(h, {
      key: `float:${paneId}`,
      props: {
        state, paneId, labels, intents, renderTab, renderTabTitle,
        canCloseTab: canCloseTab ?? (() => true), active: state.activePaneId === paneId,
        placement: { layout: 'layer' as const },
      },
    })))
  },
})
