import { Effect, Schema } from 'effect'
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import css from './AppFrame.module.css'
import { CENTER_MIN, RIGHTBAR_MAX_RATIO, RIGHTBAR_MIN, clampWidth } from './columns.ts'
import { DocumentTitleEffect } from './DocumentTitle.component.ts'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
/**
 * Effect twin of {@link ./AppFrame.tsx | AppFrame} for the M6 close-out.
 *
 * The React twin derives the layout from stores, observers and platform
 * attributes, then renders the three-column shell. An Effect component holds
 * no React hooks, so this twin receives every derived fact as a plain prop
 * (the owner-side wiring reads the same sources) and owns only the
 * presentation: the grid frame, its data attributes, the seat containers, the
 * drawer mask, and the drag handles. Seat renderers and drag callbacks arrive
 * as opaque values — the slot machinery stays owner-side until the close-out
 * flip wave wires the renderer contract. Drag boundaries reach the owner too:
 * `onSidebarStart`/`onRightbarStart` mirror the React snapshot of the drag
 * base and `onDragEnd` clears the owner's `dragging` flag, so the
 * `data-dragging` attribute stays a live owner-prop signal.
 */

/** Column widths solved by {@link computeColumns}. */
export interface AppFrameEffectColumns {
  readonly sidebar: number
  readonly center: number
  readonly rightbar: number
}

/** Browser posture supplied by the root registration. */
export interface AppFrameEffectInjected {
  hooks: { foldedLandscape: HostObservable<boolean> }
}

/** Everything the frame view needs, already resolved by the owner. */
export interface AppFrameEffectProps {
  readonly viewport: number
  readonly sidebarCollapsed: boolean
  readonly drawer: boolean
  readonly drawerOpen: boolean
  readonly centeredSidebar: boolean
  readonly windowsTitlebar: boolean
  readonly darwin: boolean
  /** Sidebar column width while a drawer is open. */
  readonly sidebarWidth: number
  /** Undragged rightbar width preference solved against the viewport. */
  readonly rightbarPreference: number
  readonly cols: AppFrameEffectColumns
  readonly normal: AppFrameEffectColumns
  readonly rightbarShown: boolean
  readonly rightbarFullscreen: boolean
  readonly rightbarInstant: boolean
  readonly sidebarInstant: boolean
  readonly dragging: boolean
  readonly animating: boolean
  readonly leadingMounted: boolean
  readonly panelId: string | null
  readonly productTitle: string
  /**
   * Slot subtree renderers the owner supplies (the effect-assembly builders):
   * each receives the view's helper so entry mounting runs inside the frame's
   * keep-alive blocks; `renderMain` additionally takes the selected entry key.
   */
  readonly renderSidebar: (h: unknown, options?: { readonly entryKey?: string }, owner?: object) => unknown
  readonly renderMain: (h: unknown, options?: { readonly entryKey?: string }) => unknown
  readonly renderRightbar: (h: unknown, options?: { readonly entryKey?: string }, owner?: object) => unknown
  readonly renderBottom: (h: unknown, options?: { readonly entryKey?: string }) => unknown
  readonly renderOverlay: (h: unknown, options?: { readonly entryKey?: string }) => unknown
  readonly renderLeading: (h: unknown, options?: { readonly entryKey?: string }) => unknown
  /** Owner callbacks. Drag deltas carry the offset from the start snapshot (React parity). */
  readonly onToggleSidebar: () => void
  /** Sidebar drag delta from drag start; {@link AppFrameEffectProps.onSidebarStart} snapshots the base. */
  readonly onSidebarDrag: (dx: number) => void
  /** Rightbar drag delta from drag start; {@link AppFrameEffectProps.onRightbarStart} snapshots the base. */
  readonly onRightbarDrag: (dx: number) => void
  /** Begin of a sidebar drag; the owner snapshots `cols.sidebar` as the drag base (React AppFrame.tsx parity). */
  readonly onSidebarStart: () => void
  /** Begin of a rightbar drag; the owner snapshots `normal.rightbar` as the drag base (React parity). */
  readonly onRightbarStart: () => void
  /** End of either drag; the owner clears its gesture-driven `dragging` flag (React parity). */
  readonly onDragEnd: () => void
}

/** One drag handle: pointer capture is framework-managed, dx is host-coalesced. */
export interface AppFrameDragHandleProps {
  readonly side: 'sidebar' | 'rightbar'
  readonly left: number
  /** Drag delta from the start snapshot; one call per coalesced flush after the pointer moves. */
  readonly onDrag: (dx: number) => void
  /** Drag begin, before any delta is forwarded. */
  readonly onStart: () => void
  /**
   * Drag end: releases forward the final delta when the pointer moved; a cancel
   * or a press without travel ends without one.
   */
  readonly onEnd: () => void
}

/** Pointer events one drag handle processes with the pointer's coalesced x travel. */
export type AppFrameDragHandleMessage =
  | { readonly _tag: 'Start'; readonly pointerId: number; readonly x: number }
  | { readonly _tag: 'Move'; readonly pointerId: number; readonly x: number }
  | { readonly _tag: 'End'; readonly pointerId: number; readonly x: number | null }

/** Drag state one handle keeps while the pointer is captured. */
export interface AppFrameDragHandleModel {
  readonly dragging: boolean
  readonly pointerId: number | null
  readonly origin: number | null
  /** Whether the pointer has left the press origin during this drag. */
  readonly moved: boolean
}

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

/** Forwards one coalesced move to the owner callback as a silent side effect. */
const forwardDrag = (onDrag: (dx: number) => void, dx: number) =>
  Command.make('ForwardDrag', { args: { dx: Schema.Number } }, ({ dx: value }) =>
    Effect.as(Effect.sync(() => { onDrag(value) }), Component.noop)).make({ dx })

/** Drag handle twin mirroring the React DragHandle's DOM and pointer contract. */
export const AppFrameDragHandle = Html.component({
  name: 'AppFrameDragHandle',
  props: Schema.Struct({
    side: Schema.Literals(['sidebar', 'rightbar']),
    left: Schema.Number,
    onDrag: Schema.Unknown,
    onStart: Schema.Unknown,
    onEnd: Schema.Unknown,
  }),
  model: Schema.Struct({
    dragging: Schema.Boolean,
    pointerId: Schema.NullOr(Schema.Number),
    origin: Schema.NullOr(Schema.Number),
    moved: Schema.Boolean,
  }),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literals(['Start']), pointerId: Schema.Number, x: Schema.Number }),
    Schema.Struct({ _tag: Schema.Literals(['Move']), pointerId: Schema.Number, x: Schema.Number }),
    Schema.Struct({ _tag: Schema.Literals(['End']), pointerId: Schema.Number, x: Schema.NullOr(Schema.Number) }),
  ]),
}).make({
  init: () => ({ dragging: false, pointerId: null, origin: null, moved: false }),
  update: ($, message) => {
    const onDrag = $.props.onDrag as ((dx: number) => void) | undefined
    const onStart = $.props.onStart as (() => void) | undefined
    const onEnd = $.props.onEnd as (() => void) | undefined
    if (message._tag === 'Start') {
      // A second pointer mid-drag must not clobber the tracked pointer
      // (React guards `capture.current !== null` at AppFrame.tsx:87).
      if ($.model.dragging) return $.model
      const start = { dragging: true, pointerId: message.pointerId, origin: message.x, moved: false }
      if (onStart === undefined) return $.set(start)
      return $.set(start).run(forwardVoid('ForwardDragStart', onStart))
    }
    if (message._tag === 'Move' && message.pointerId === $.model.pointerId) {
      if (onDrag === undefined) return $.set({ dragging: false, pointerId: null, origin: null, moved: false })
      const origin = $.model.origin ?? message.x
      // A press that never leaves its origin reports nothing, so it cannot replace a width
      // preference with the rendered drag base.
      if (!$.model.moved && message.x === origin) return $.model
      const moved = { dragging: true, pointerId: $.model.pointerId, origin: $.model.origin, moved: true }
      return $.set(moved).run(forwardDrag(onDrag, message.x - origin))
    }
    if (message._tag === 'End' && message.pointerId === $.model.pointerId) {
      const dx = message.x === null ? undefined : message.x - ($.model.origin ?? message.x)
      const reset = { dragging: false, pointerId: null, origin: null, moved: false }
      if (dx === undefined || onDrag === undefined || (!$.model.moved && dx === 0)) {
        if (onEnd === undefined) return $.set(reset)
        return $.set(reset).run(forwardVoid('ForwardDragEnd', onEnd))
      }
      const commit = $.set(reset).run(forwardDrag(onDrag, dx))
      if (onEnd === undefined) return commit
      return commit.run(forwardVoid('ForwardDragEnd', onEnd))
    }
    return $.model
  },
  view: (h, model) => {
    const props = h.props as AppFrameDragHandleProps
    return h
      .div
      .class(css.handle)
      .style({ left: `${props.left}px` })
      .attr('data-side', props.side)
      .attr('data-dragging', model.dragging ? '' : undefined)
      .on('pointerdown', (payload) => {
        if (payload.button !== 0) return undefined
        return { _tag: 'Start', pointerId: payload.pointerId, x: payload.x }
      }, { capturePointer: true, preventDefault: true })
      .on('pointermove', payload => ({ _tag: 'Move', pointerId: payload.pointerId, x: payload.x }))
      .on('pointerup', payload => ({ _tag: 'End', pointerId: payload.pointerId, x: payload.x }))
      .on('pointercancel', payload => ({ _tag: 'End', pointerId: payload.pointerId, x: null }))
      .children()
  },
})

/** Messages the AppFrame twin handles for toggles and bar drag deltas. */
export type AppFrameEffectMessage =
  | { readonly _tag: 'ToggleSidebar' }
  | { readonly _tag: 'SidebarDragStart' }
  | { readonly _tag: 'SidebarDragMove'; readonly dx: number }
  | { readonly _tag: 'SidebarDragEnd'; readonly dx: number }
  | { readonly _tag: 'RightbarDragStart' }
  | { readonly _tag: 'RightbarDragMove'; readonly dx: number }
  | { readonly _tag: 'RightbarDragEnd'; readonly dx: number }

/** AppFrame twin; the derived facts and seat renderers arrive as props. */
export const AppFrameEffect = Html.component({
  name: 'AppFrame',
  props: Schema.Struct({
    viewport: Schema.Number,
    sidebarCollapsed: Schema.Boolean,
    drawer: Schema.Boolean,
    drawerOpen: Schema.Boolean,
    centeredSidebar: Schema.Boolean,
    windowsTitlebar: Schema.Boolean,
    darwin: Schema.Boolean,
    sidebarWidth: Schema.Number,
    rightbarPreference: Schema.Number,
    cols: Schema.Unknown,
    normal: Schema.Unknown,
    rightbarShown: Schema.Boolean,
    rightbarFullscreen: Schema.Boolean,
    rightbarInstant: Schema.Boolean,
    sidebarInstant: Schema.Boolean,
    dragging: Schema.Boolean,
    animating: Schema.Boolean,
    leadingMounted: Schema.Boolean,
    panelId: Schema.NullOr(Schema.String),
    productTitle: Schema.String,
    renderSidebar: Schema.Unknown,
    renderMain: Schema.Unknown,
    renderRightbar: Schema.Unknown,
    renderBottom: Schema.Unknown,
    renderOverlay: Schema.Unknown,
    renderLeading: Schema.Unknown,
    onToggleSidebar: Schema.Unknown,
    onSidebarDrag: Schema.Unknown,
    onRightbarDrag: Schema.Unknown,
    onSidebarStart: Schema.Unknown,
    onRightbarStart: Schema.Unknown,
    onDragEnd: Schema.Unknown,
  }),
  model: Schema.Struct({}),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literals(['ToggleSidebar']) }),
    Schema.Struct({ _tag: Schema.Literals(['SidebarDragStart']) }),
    Schema.Struct({ _tag: Schema.Literals(['SidebarDragMove']), dx: Schema.Number }),
    Schema.Struct({ _tag: Schema.Literals(['SidebarDragEnd']), dx: Schema.Number }),
    Schema.Struct({ _tag: Schema.Literals(['RightbarDragStart']) }),
    Schema.Struct({ _tag: Schema.Literals(['RightbarDragMove']), dx: Schema.Number }),
    Schema.Struct({ _tag: Schema.Literals(['RightbarDragEnd']), dx: Schema.Number }),
  ]),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'ToggleSidebar') {
      const onToggleSidebar = $.props.onToggleSidebar as (() => void) | undefined
      if (onToggleSidebar === undefined) return $.model
      return $.run(Command.make('ForwardToggle', { args: {} }, () => Effect.as(Effect.sync(() => { onToggleSidebar() }), Component.noop)).make({}))
    }
    if (message._tag === 'SidebarDragStart' || message._tag === 'RightbarDragStart') {
      const onStart = (message._tag === 'SidebarDragStart' ? $.props.onSidebarStart : $.props.onRightbarStart) as
        | (() => void)
        | undefined
      if (onStart === undefined) return $.model
      return $.run(forwardVoid('ForwardDragStart', onStart))
    }
    if (message._tag === 'SidebarDragEnd' || message._tag === 'RightbarDragEnd') {
      const onDrag = (message._tag === 'SidebarDragEnd' ? $.props.onSidebarDrag : $.props.onRightbarDrag) as
        | ((dx: number) => void)
        | undefined
      const onEnd = $.props.onDragEnd as (() => void) | undefined
      if (onDrag === undefined || onEnd === undefined) return $.model
      return $.run(forwardDrag(onDrag, message.dx)).run(forwardVoid('ForwardDragEnd', onEnd))
    }
    const isSidebar = message._tag.startsWith('Sidebar')
    const onDrag = (isSidebar ? $.props.onSidebarDrag : $.props.onRightbarDrag) as ((dx: number) => void) | undefined
    if (onDrag === undefined) return $.model
    const dx = message._tag.endsWith('Move') || message._tag.endsWith('End')
      ? (message as { readonly dx?: number }).dx
      : undefined
    if (dx === undefined) return $.model
    return $.run(forwardDrag(onDrag, dx))
  },
  view: (h) => {
    const props = h.props as AppFrameEffectProps
    const cols = props.cols
    const normal = props.normal
    const rightbarMax = cols.rightbar === 0
      ? 0
      : clampWidth(props.rightbarPreference, RIGHTBAR_MIN, props.viewport * RIGHTBAR_MAX_RATIO)
    const sidebarHandle = !props.drawer && !props.centeredSidebar && !props.sidebarCollapsed
    const rightbarHandle = props.rightbarShown && !props.rightbarFullscreen && normal.rightbar > 0
    const drawerMask = props.drawer
      ? h
        .div
        .class(css.drawerMask)
        .attr('data-sidebar-mask', '')
        .attr('aria-hidden', 'true')
        .on('click', () => ({ _tag: 'ToggleSidebar' }))
        .children()
      : undefined
    // The collapsed drawer is hidden with `visibility: hidden`, which already removes it from the
    // accessibility tree and the tab order. Marking the column inert as well makes every top-layer
    // dialog hosted inside it unusable: the Settings panel lives in the drawer, and an inert ancestor
    // blocks its hit testing even though the popover paints above the page.
    const sidebarCol = h
      .div
      .class(css.sidebarCol)
      .style(props.drawer ? { width: `${props.sidebarWidth}px` } : {})
      .children(props.renderSidebar(h, undefined, {
        collapsed: props.sidebarCollapsed,
        width: props.drawer ? props.sidebarWidth : cols.sidebar,
        drawer: props.drawer,
      }) as never)
    const mainPanel = h
      .div
      .class(css.mainPanel)
      .attr('data-global-panel', props.panelId !== null ? 'true' : undefined)
      .children(props.renderMain(h, { entryKey: props.panelId ?? 'conversation' }) as never)
    const rightbarCol = h
      .div
      .class(css.rightbarCol)
      .attr('data-rightbar-col', '')
      .attr('inert', props.drawerOpen ? '' : undefined)
      .children(props.renderRightbar(h, undefined, {
        width: normal.rightbar,
        viewportWidth: props.viewport,
        // Capacity, not the current track: a collapsed panel must still learn
        // whether this frame could give it one, or its own first report can
        // never arrive. `normal` solves the column the panel would occupy.
        canShow: normal.rightbar > 0,
      }) as never)
    const leadingInert = props.drawerOpen ? '' : undefined
    const frame = h
      .div
      .class(css.frame)
      .style({
        ...(props.windowsTitlebar ? { '--dsh-windows-sidebar-width': `${cols.sidebar}px` } : {}),
        gridTemplateColumns: `${cols.sidebar}px minmax(${cols.rightbar === 0 ? 0 : CENTER_MIN}px, 1fr) minmax(0px, ${rightbarMax}px)`,
      })
      .attr('data-sidebar-collapsed', props.sidebarCollapsed ? 'true' : undefined)
      .attr('data-sidebar-drawer', props.drawer ? 'true' : undefined)
      .attr('data-sidebar-instant', props.drawer && props.sidebarCollapsed && props.sidebarInstant ? 'true' : undefined)
      .attr('data-rightbar-collapsed', cols.rightbar === 0 ? 'true' : undefined)
      .attr('data-rightbar-fullscreen', props.rightbarFullscreen ? 'true' : undefined)
      .attr('data-rightbar-instant', props.rightbarInstant ? 'true' : undefined)
      .attr('data-dragging', props.dragging ? 'true' : undefined)
      .attr('data-animating', props.animating ? 'true' : undefined)
      // The renderer pairs each child with the previous child at the same index, so position decides
      // whether a child remounts. The seats that hold mounted state come first and the children a
      // resize can add or drop (leading seat, handles, drawer mask) follow, so crossing the drawer
      // breakpoint never shifts a seat and remounts the sidebar or the global panel with its state.
      .children(
        DocumentTitleEffect(h, { key: 'document-title', props: { productTitle: props.productTitle } }),
        sidebarCol,
        h.div.class(css.centerCol).attr('inert', props.drawerOpen ? '' : undefined).children(mainPanel),
        rightbarCol,
        h.div.class(css.bottomRow).attr('data-shell-bottom', '').attr('inert', props.drawerOpen ? '' : undefined)
          .children(props.renderBottom(h) as never),
        h.div.class(css.overlayLayer).attr('data-shell-overlay', '')
          .children(props.renderOverlay(h) as never),
        props.leadingMounted
          ? h.div.class(css.leadingSeat).attr('data-shell-leading', '').attr('inert', leadingInert)
            .children(props.renderLeading(h) as never)
          : undefined,
        sidebarHandle
          ? AppFrameDragHandle(h, {
            key: 'drag-sidebar',
            props: {
              side: 'sidebar',
              left: cols.sidebar,
              onDrag: props.onSidebarDrag,
              onStart: props.onSidebarStart,
              onEnd: props.onDragEnd,
            },
          })
          : undefined,
        rightbarHandle
          ? AppFrameDragHandle(h, {
            key: 'drag-rightbar',
            props: {
              side: 'rightbar',
              left: props.viewport - normal.rightbar,
              onDrag: props.onRightbarDrag,
              onStart: props.onRightbarStart,
              onEnd: props.onDragEnd,
            },
          })
          : undefined,
        drawerMask,
      )
    return frame
  },
})
