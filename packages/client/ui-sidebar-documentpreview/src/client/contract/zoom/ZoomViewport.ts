/** Shared zoom viewport, gesture handling, anchoring, and fit-width measurement. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import {
  DOCUMENT_ZOOM, ZoomControls, componentProps, createZoomControlsHandle, type ZoomControlsHandle,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { FIT_WIDTH, type ZoomLabels, type ZoomPreference } from './types.ts'
import css from './ZoomViewport.module.css'

const PINCH_SETTLE_DELAY_MS = 120
const CONTROLS_HIDE_DELAY_MS = 420
const CONTROLS_REVEAL_HEIGHT_PX = 72

interface PointerAnchor {
  readonly surface: HTMLElement
  readonly x: number
  readonly y: number
  readonly clientX: number
  readonly clientY: number
}

function pointerAnchor(clientX: number, clientY: number): PointerAnchor | undefined {
  const lookup: unknown = Reflect.get(document, 'elementFromPoint')
  if (typeof lookup !== 'function') return undefined
  const hit: unknown = Reflect.apply(lookup, document, [clientX, clientY])
  const surface = hit instanceof Element ? hit.closest<HTMLElement>('[data-document-zoom-surface]') : undefined
  if (surface === null || surface === undefined) return undefined
  const bounds = surface.getBoundingClientRect()
  return { surface, x: clientX - bounds.left, y: clientY - bounds.top, clientX, clientY }
}

/**
 * Compute an actual-size scale that only shrinks content wider than the viewport.
 * @param viewportWidth - measured viewport width in CSS pixels.
 * @param intrinsicWidth - document intrinsic width, or undefined when unknown.
 * @param horizontalInset - horizontal inset subtracted from the viewport width.
 * @returns the scale, capped at 1.
 */
export function fitWidthZoom(viewportWidth: number, intrinsicWidth: number | undefined, horizontalInset = 0): number {
  if (intrinsicWidth === undefined || intrinsicWidth <= 0) return 1
  return Math.min(1, Math.max(1, viewportWidth - horizontalInset) / intrinsicWidth)
}

/** Owner inputs of the shared viewport. */
export interface ZoomViewportProps {
  readonly preference: ZoomPreference
  readonly intrinsicWidth: number | undefined
  readonly horizontalInset?: number
  readonly labels: ZoomLabels
  readonly signal: AbortSignal
  readonly scrollportRef: (node: HTMLElement | null) => void
  readonly onPreference: (preference: ZoomPreference) => void
  /** Resolved scale after a gesture settles or fit-width measurement changes. */
  readonly onRenderZoom?: (zoom: number) => void
}

const Message = UiSchema.TaggedEnum({
  Width: { width: Schema.Number },
  Visible: { visible: Schema.Boolean },
  Zoom: { zoom: Schema.Number },
  Fit: {},
  Active: { active: Schema.Boolean },
})
type ZoomMessage = typeof Message.Type

interface EngineArgs {
  readonly surfaceId: number
  readonly zoom: number
  readonly mode: ZoomPreference['kind']
  readonly intrinsicWidth: number | undefined
  readonly horizontalInset: number
  readonly signal: AbortSignal
  readonly scrollportRef: (node: HTMLElement | null) => void
  readonly onPreference: (preference: ZoomPreference) => void
  readonly onRenderZoom: ((zoom: number) => void) | undefined
}

/** Imperative DOM half kept out of the render model. */
export class ZoomSurface {
  /** Controls handle bound to the viewport's zoom controls. */
  readonly handle: ZoomControlsHandle = createZoomControlsHandle()
  #frame: HTMLElement | undefined
  #scrollport: HTMLElement | undefined
  #args: EngineArgs | undefined
  /** Dispatch callback that delivers viewport messages to the component. */
  emit: ((message: ZoomMessage) => void) | undefined

  /** DOM nodes and live render inputs stay non-enumerable so mount-arg hashing never inspects them. */
  get args(): EngineArgs | undefined { return this.#args }
  set args(value: EngineArgs | undefined) { this.#args = value }
  /** The zoom surface element, when mounted. */
  get frame(): HTMLElement | undefined { return this.#frame }
  set frame(node: HTMLElement | undefined) { this.#frame = node }
  /** The scroll container element, when mounted. */
  get scrollport(): HTMLElement | undefined { return this.#scrollport }
  set scrollport(node: HTMLElement | undefined) { this.#scrollport = node }
  private zoom = 1
  private hideTimer: ReturnType<typeof setTimeout> | undefined
  private pinchTimer: ReturnType<typeof setTimeout> | undefined
  private pointerInRevealZone = false
  private controlsActive = false
  private renderedZoom: number | undefined

  /**
   * Take the latest render inputs and show their committed scale.
   * @param args - latest engine inputs.
   */
  configure(args: EngineArgs): void {
    this.args = args
    this.apply(args.zoom, args.mode)
  }

  /**
   * Current displayed scale, including an unsettled gesture.
   * @returns the current zoom scale.
   */
  currentZoom(): number {
    return this.zoom
  }

  /**
   * Track whether the controls themselves hold keyboard or pointer focus.
   * @param active - whether the controls hold focus.
   */
  setActive(active: boolean): void {
    this.controlsActive = active
    if (active) this.showControls()
    else this.scheduleControlsHide()
  }

  /**
   * Follow the pointer's presence in the bottom reveal strip.
   * @param inside - whether the pointer is inside the reveal strip.
   */
  revealZone(inside: boolean): void {
    this.pointerInRevealZone = inside
    if (inside) this.showControls()
    else this.scheduleControlsHide()
  }

  /**
   * Commit a stepped or menu scale.
   * @param next - target zoom scale.
   * @param clientX - pointer x coordinate for anchoring, when known.
   * @param clientY - pointer y coordinate for anchoring, when known.
   */
  commitZoom(next: number, clientX?: number, clientY?: number): void {
    const args = this.args
    if (args === undefined) return
    this.clearPinch()
    const applied = this.showZoom(next, clientX, clientY)
    args.onPreference({ kind: 'fixed', scale: applied })
  }

  /** Commit fit-width; the owner's preference change re-applies the measured scale. */
  commitFit(): void {
    const args = this.args
    if (args === undefined) return
    this.clearPinch()
    this.apply(this.fitZoom(), 'fit-width')
    args.onPreference(FIT_WIDTH)
  }

  /**
   * Show one trackpad scale immediately and commit it after the gesture settles.
   * @param next - trackpad zoom scale.
   * @param clientX - pointer x coordinate for anchoring.
   * @param clientY - pointer y coordinate for anchoring.
   */
  gesture(next: number, clientX: number, clientY: number): void {
    this.showControls()
    this.showZoom(next, clientX, clientY)
    clearTimeout(this.pinchTimer)
    this.pinchTimer = setTimeout(() => {
      this.pinchTimer = undefined
      const args = this.args
      if (args !== undefined) args.onPreference({ kind: 'fixed', scale: this.zoom })
      this.scheduleControlsHide()
    }, PINCH_SETTLE_DELAY_MS)
  }

  /** Drop an unsettled gesture when the tab ends. */
  clearPinch(): void {
    clearTimeout(this.pinchTimer)
    this.pinchTimer = undefined
    this.clearHide()
  }

  private fitZoom(): number {
    const args = this.args
    if (args === undefined) return 1
    return fitWidthZoom(this.scrollport?.clientWidth ?? 0, args.intrinsicWidth, args.horizontalInset)
  }

  private showControls(): void {
    this.clearHide()
    this.emit?.({ _tag: 'Visible', visible: true })
  }

  private scheduleControlsHide(): void {
    this.clearHide()
    if (this.pointerInRevealZone || this.controlsActive || this.pinchTimer !== undefined) return
    this.hideTimer = setTimeout(() => {
      this.hideTimer = undefined
      this.emit?.({ _tag: 'Visible', visible: false })
    }, CONTROLS_HIDE_DELAY_MS)
  }

  private clearHide(): void {
    clearTimeout(this.hideTimer)
    this.hideTimer = undefined
  }

  private showZoom(next: number, clientX?: number, clientY?: number): number {
    const node = this.scrollport
    if (this.args === undefined || node === undefined) return this.zoom
    const previous = this.zoom
    next = Math.min(DOCUMENT_ZOOM.maximum, Math.max(DOCUMENT_ZOOM.minimum, next))
    if (next === previous) return previous
    const bounds = node.getBoundingClientRect()
    const x = clientX === undefined ? node.clientWidth / 2 : clientX - bounds.left
    const y = clientY === undefined ? node.clientHeight / 2 : clientY - bounds.top
    const anchor = pointerAnchor(bounds.left + x, bounds.top + y)
    const previousScrollLeft = node.scrollLeft
    const previousScrollTop = node.scrollTop
    const ratio = next / previous
    this.zoom = next
    this.frame?.setAttribute('data-document-zoom-mode', 'fixed')
    this.frame?.style.setProperty('--document-zoom', String(next))
    this.handle.showZoom(next)
    this.reportZoom(next)
    if (anchor === undefined) {
      node.scrollLeft = (previousScrollLeft + x) * ratio - x
      node.scrollTop = (previousScrollTop + y) * ratio - y
    } else {
      const nextBounds = anchor.surface.getBoundingClientRect()
      node.scrollLeft += nextBounds.left + anchor.x * ratio - anchor.clientX
      node.scrollTop += nextBounds.top + anchor.y * ratio - anchor.clientY
    }
    return next
  }

  private apply(zoom: number, mode: ZoomPreference['kind']): void {
    this.zoom = zoom
    this.frame?.setAttribute('data-document-zoom-mode', mode)
    this.frame?.style.setProperty('--document-zoom', String(zoom))
    this.handle.showZoom(zoom)
    this.reportZoom(zoom)
  }

  private reportZoom(zoom: number): void {
    if (this.renderedZoom === zoom) return
    this.renderedZoom = zoom
    this.args?.onRenderZoom?.(zoom)
  }
}

const surfaces = new Map<number, ZoomSurface>()
let nextSurfaceId = 0
const Engine = Mount.makeStream('DocumentZoom.Engine', {
  args: {
    value: componentProps<Omit<EngineArgs, 'signal'>>(),
    signal: Schema.Unknown,
  },
}, (frame: HTMLElement, rect: { readonly value: Omit<EngineArgs, 'signal'>; readonly signal: unknown }, changes) => Stream.callback<ZoomMessage>(queue => Effect.scoped(Effect.gen(function*() {
  const initial: EngineArgs = { ...rect.value, signal: rect.signal as AbortSignal }
  const surface = surfaces.get(initial.surfaceId)
  if (surface === undefined) return
  surface.frame = frame
  surface.emit = message => Queue.offerUnsafe(queue, message)
  const apply = (args: EngineArgs): void => {
    const previousRef = surface.args?.scrollportRef
    surface.configure(args)
    if (previousRef !== args.scrollportRef && surface.scrollport !== undefined) {
      previousRef?.(null)
      args.scrollportRef(surface.scrollport)
    }
    Queue.offerUnsafe(queue, Message.Width({ width: surface.scrollport?.clientWidth ?? 0 }))
  }
  const scrollport = frame.querySelector<HTMLElement>('[data-document-zoom-scrollport]')
  surface.scrollport = scrollport ?? undefined
  if (scrollport !== null) initial.scrollportRef(scrollport)
  let observer: ResizeObserver | undefined
  if (scrollport !== null) {
    Queue.offerUnsafe(queue, Message.Width({ width: scrollport.clientWidth }))
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        Queue.offerUnsafe(queue, Message.Width({ width: scrollport.clientWidth }))
      })
      observer.observe(scrollport)
    }
  }
  const wheel = (event: WheelEvent): void => {
    const args = surface.args
    if (!event.ctrlKey || args === undefined || args.signal.aborted) return
    event.preventDefault()
    const node = scrollport
    if (node === null) return
    let unit: number
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) unit = 16
    else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) unit = node.clientHeight
    else unit = 1
    const delta = Math.max(-40, Math.min(40, event.deltaY * unit))
    surface.gesture(surface.currentZoom() * Math.exp(-delta * 0.01), event.clientX, event.clientY)
  }
  const pointerMove = (event: PointerEvent): void => {
    const inZone = event.pointerType === 'mouse'
      && event.clientY >= frame.getBoundingClientRect().bottom - CONTROLS_REVEAL_HEIGHT_PX
    surface.revealZone(inZone)
  }
  const pointerLeave = (): void => { surface.revealZone(false) }
  const abort = (): void => { surface.clearPinch() }
  scrollport?.addEventListener('wheel', wheel, { passive: false })
  frame.addEventListener('pointermove', pointerMove)
  frame.addEventListener('pointerleave', pointerLeave)
  initial.signal.addEventListener('abort', abort, { once: true })
  apply(initial)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    observer?.disconnect()
    scrollport?.removeEventListener('wheel', wheel)
    frame.removeEventListener('pointermove', pointerMove)
    frame.removeEventListener('pointerleave', pointerLeave)
    initial.signal.removeEventListener('abort', abort)
    surface.clearPinch()
    initial.scrollportRef(null)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { apply({ ...next.value, signal: next.signal as AbortSignal }) }))
  return Component.noop
}))))

/** Keep zoom controls and trackpad gestures independent from document rendering. */
export const ZoomViewport = Html.component({
  name: 'ZoomViewport',
  props: componentProps<ZoomViewportProps>(),
  model: componentProps<{ width: number; controlsVisible: boolean; surface: ZoomSurface; surfaceId: number }>(),
  message: Message,
  slots: ['content'],
}).make({
  init: () => {
    const surface = new ZoomSurface()
    const surfaceId = nextSurfaceId++
    surfaces.set(surfaceId, surface)
    return { width: 0, controlsVisible: false, surface, surfaceId }
  },
  update: ($, message) => {
    switch (message._tag) {
      // A width the model already holds changes nothing. A fresh model would
      // re-render, and the engine answers every render whose args it published
      // with another width message, so a duplicate write would spin forever.
      case 'Width': return message.width === $.model.width ? $.model : { ...$.model, width: message.width }
      case 'Visible': return { ...$.model, controlsVisible: message.visible }
      case 'Active': $.model.surface.setActive(message.active); return $.model
      case 'Zoom': $.model.surface.commitZoom(message.zoom); return $.model
      case 'Fit': $.model.surface.commitFit(); return $.model
    }
  },
  view: (h, model) => {
    const { preference, intrinsicWidth, horizontalInset = 0, labels } = h.props
    const zoom = preference.kind === 'fit-width' ? fitWidthZoom(model.width, intrinsicWidth, horizontalInset) : preference.scale
    const surface = model.surface
    return h.section
      .class(css.frame)
      .attr('data-document-zoom-frame', '')
      .attr('data-document-zoom-mode', preference.kind)
      .style({
        '--document-zoom': String(zoom),
        '--document-zoom-reveal-height': `${String(CONTROLS_REVEAL_HEIGHT_PX)}px`,
      })
      .onMount(Engine({
        value: {
          surfaceId: model.surfaceId,
          zoom,
          mode: preference.kind,
          intrinsicWidth,
          horizontalInset,
          scrollportRef: h.props.scrollportRef,
          onPreference: h.props.onPreference,
          onRenderZoom: h.props.onRenderZoom,
        },
        signal: h.props.signal,
      }))
      .children(
        h.div.class(css.scrollport).attr('data-document-zoom-scrollport', '').children(h.slots.content),
        h.div.class(css.revealZone).attr('data-document-zoom-reveal-zone', '').attr('aria-hidden', 'true'),
        intrinsicWidth === undefined ? null : ZoomControls(h, {
          props: {
            zoom,
            fit: { label: labels.fitWidth, selected: preference.kind === 'fit-width', onSelect: () => Message.Fit() },
            labels,
            visible: model.controlsVisible,
            onZoom: next => Message.Zoom({ zoom: next }),
            onActiveChange: active => Message.Active({ active }),
            handle: surface.handle,
          },
        }),
      )
  },
})

/** Shared surface class for actual-size and fit-width layout. */
export const zoomSurfaceClass = css.surface as string
