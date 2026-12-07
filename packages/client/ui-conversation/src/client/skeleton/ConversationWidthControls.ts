/** Main Conversation width axis: publishes column widths and renders drag handles. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConversationWidthControlsProps } from '../contract/slots.ts'
import css from './ConversationRoot.module.css'

/** localStorage key for the dragged transcript width preference (px). */
const WIDTH_PREF_KEY = 'dsh.conversation.contentWidth'
/** Floor for a dragged content width; matches the layout center-column minimum. */
const CONTENT_MIN = 640
/** Horizontal room reserved for both handles and their safe edge zones. */
const CONTENT_EDGE_BUDGET = 176
const WHEEL_DELTA_LINE = 1
const WHEEL_DELTA_PAGE = 2
const FALLBACK_WHEEL_LINE_PX = 16

/** Read a valid persisted width preference, or null when absent or corrupt. */
function readWidthPreference(): number | null {
  const raw = localStorage.getItem(WIDTH_PREF_KEY)
  if (raw === null) return null
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : null
}

/** Resolve the width displayed for one measured Conversation column. */
function resolveContentWidth(columnWidth: number, preference: number | null): number {
  const max = Math.max(CONTENT_MIN, columnWidth - CONTENT_EDGE_BUDGET)
  if (preference !== null) return Math.min(Math.max(preference, CONTENT_MIN), max)
  return Math.max(680, Math.min(columnWidth * 0.64, 880))
}

/**
 * How much the content width changes per pixel the pointer travels outward.
 * The centered column grows about its center, so both edges move and the
 * width changes by twice the travel; while the scrollport pads its end for a
 * reserve only its start edge moves, by the pointer's travel.
 * @param body - the Conversation body that holds the handles and the scrollport.
 * @returns 1 while the scrollport pads its end for a reserve, otherwise 2.
 */
function widthPerPixel(body: HTMLElement): number {
  const scrollport = body.querySelector<HTMLElement>('[data-conversation-scroll]')
  /* v8 ignore next -- the Conversation body always contains its scroll element. */
  if (scrollport === null) return 2
  return Number.parseFloat(body.ownerDocument.defaultView?.getComputedStyle(scrollport).paddingInlineEnd ?? '0') > 0 ? 1 : 2
}

/** Convert a wheel event's vertical delta to scrollport pixels. */
function wheelDeltaY(event: WheelEvent, scrollport: HTMLElement): number {
  if (event.deltaMode === WHEEL_DELTA_LINE) {
    const lineHeight = Number.parseFloat(scrollport.ownerDocument.defaultView?.getComputedStyle(scrollport).lineHeight ?? '')
    return event.deltaY * (Number.isFinite(lineHeight) ? lineHeight : FALLBACK_WHEEL_LINE_PX)
  }
  if (event.deltaMode === WHEEL_DELTA_PAGE) return event.deltaY * scrollport.clientHeight
  return event.deltaY
}

/** Publish the measured column and the resolved preference onto the body. */
function publishWidths(container: HTMLDivElement, column: number): void {
  // The axis registers these inputs without inheritance, so they belong on the body that derives from them.
  container.style.setProperty('--dsh-conversation-column-width', `${column}px`)
  const preference = readWidthPreference()
  if (preference === null) container.style.removeProperty('--dsh-chat-user-width')
  else container.style.setProperty('--dsh-chat-user-width', `${resolveContentWidth(column, preference)}px`)
}

/** Observe the mounted body and keep its column width published. */
const WidthAxis = Mount.make('ConversationWidthControls.Axis', {
  args: { input: componentProps<{ readonly container: HTMLDivElement | null }>() },
}, (node: HTMLElement, initial, changes) => Effect.gen(function*() {
  let observer: ResizeObserver | undefined
  let container: HTMLDivElement | null = null
  const disconnect = (): void => { observer?.disconnect(); observer = undefined }
  const observe = (next: HTMLDivElement | null): void => {
    disconnect()
    container = next
    if (next === null) return
    if (typeof ResizeObserver === 'undefined') { publishWidths(next, next.offsetWidth); return }
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        for (const size of entry.borderBoxSize) publishWidths(next, Math.round(size.inlineSize))
      }
    })
    observer.observe(next, { box: 'border-box' })
    publishWidths(next, next.offsetWidth)
  }
  // The mount lives on the zero-layout axis span; the observed body rides its args.
  void node
  observe(initial.input.container)
  yield* Effect.addFinalizer(() => Effect.sync(disconnect))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { if (next.input.container !== container) observe(next.input.container) }))
  return Component.noop
}))

interface WidthHandleArgs {
  readonly side: 'left' | 'right'
  readonly container: HTMLDivElement | null
  readonly onCommitWidth: (width: number) => void
  readonly onEnd: () => void
}

/** One pointer-captured transcript width handle; width state stays in the mount. */
const WidthHandleGesture = Mount.make('ConversationWidthControls.Handle', {
  args: { input: componentProps<WidthHandleArgs>() },
}, (node: HTMLDivElement, initial, changes) => Effect.gen(function*() {
  let args = initial.input
  let dragging = false
  /** The width the drag has reached, before the layout's limits apply. */
  let width = 0
  let origin = 0
  let latest = 0
  /** Pointer X the width was last advanced to. */
  let applied = 0
  let frame: number | null = null
  const view = node.ownerDocument.defaultView
  const outwardWidth = (): number => {
    const dx = latest - applied
    applied = latest
    const outward = args.side === 'right' ? dx : -dx
    width += outward * (args.container === null ? 2 : widthPerPixel(args.container))
    return width
  }
  const cancelFrame = (): void => {
    if (frame !== null) { view?.cancelAnimationFrame(frame); frame = null }
  }
  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return
    event.preventDefault()
    node.setPointerCapture(event.pointerId)
    origin = event.clientX
    latest = event.clientX
    applied = event.clientX
    width = args.container === null ? 680 : resolveContentWidth(args.container.offsetWidth, readWidthPreference())
    dragging = true
    node.toggleAttribute('data-dragging', true)
  }
  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) return
    if (!node.hasPointerCapture(event.pointerId)) return
    const box = node.getBoundingClientRect()
    node.style.setProperty('--dsh-width-handle-pointer-y', `${event.clientY - box.top}px`)
    latest = event.clientX
    frame ??= (view?.requestAnimationFrame(() => {
      frame = null
      const next = outwardWidth()
      if (args.container !== null) args.container.style.setProperty('--dsh-chat-user-width', `${resolveContentWidth(args.container.offsetWidth, next)}px`)
    }) ?? null)
  }
  const end = (commit: boolean): void => {
    if (!dragging) return
    dragging = false
    node.toggleAttribute('data-dragging', false)
    cancelFrame()
    // A press-only gesture must not overwrite a wider preference with its window-clamped display value.
    if (commit && latest !== origin) args.onCommitWidth(outwardWidth())
    args.onEnd()
  }
  const onPointerUp = (event: PointerEvent): void => {
    if (!dragging) return
    if (!node.hasPointerCapture(event.pointerId)) return
    latest = event.clientX
    node.releasePointerCapture(event.pointerId)
    end(true)
  }
  const onPointerCancel = (): void => { end(false) }
  const onWheel = (event: WheelEvent): void => {
    const body = node.parentElement
    /* v8 ignore next -- a width handle renders only inside the Conversation body. */
    if (body === null) return
    const scrollport = body.querySelector<HTMLElement>('[data-conversation-scroll]')
    /* v8 ignore next -- the Conversation body always contains its scroll element. */
    if (scrollport === null) return
    if (event.ctrlKey || event.deltaY === 0) return
    scrollport.scrollBy({ top: wheelDeltaY(event, scrollport) })
  }
  node.addEventListener('pointerdown', onPointerDown)
  node.addEventListener('pointermove', onPointerMove)
  node.addEventListener('pointerup', onPointerUp)
  node.addEventListener('pointercancel', onPointerCancel)
  node.addEventListener('lostpointercapture', onPointerCancel)
  node.addEventListener('wheel', onWheel)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    cancelFrame()
    node.removeEventListener('pointerdown', onPointerDown)
    node.removeEventListener('pointermove', onPointerMove)
    node.removeEventListener('pointerup', onPointerUp)
    node.removeEventListener('pointercancel', onPointerCancel)
    node.removeEventListener('lostpointercapture', onPointerCancel)
    node.removeEventListener('wheel', onWheel)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { args = next.input }))
  return Component.noop
}))

/** One transcript width handle builder. */
function WidthHandle<Msg>(h: Html.H<Msg>, args: WidthHandleArgs) {
  return h.div.class(css.widthHandle).attr('data-side', args.side).attr('data-width-handle', args.side)
    .onMount(WidthHandleGesture({ input: args }))
}

/**
 * Install the main Conversation width axis and render its drag handles.
 */
export const ConversationWidthControls = Html.component({
  name: 'ConversationWidthControls',
  props: componentProps<ConversationWidthControlsProps>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: (h) => {
    const { container, phase } = h.props
    const commit = (width: number): void => {
      if (container === null) return
      localStorage.setItem(WIDTH_PREF_KEY, `${resolveContentWidth(container.offsetWidth, width)}`)
    }
    const end = (): void => { if (container !== null) publishWidths(container, container.offsetWidth) }
    return h.span.style({ display: 'contents' })
      .onMount(WidthAxis({ input: { container } }))
      .children(container === null || phase !== 'active'
        ? null
        : (['left', 'right'] as const).map(side =>
          WidthHandle(h, { side, container, onCommitWidth: commit, onEnd: end }).key(side)))
  },
})
