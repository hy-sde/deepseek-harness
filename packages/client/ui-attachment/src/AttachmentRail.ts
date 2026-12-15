/** Draft-attachment rail: scrollbar-less horizontal overflow paged by edge arrows. */
import { Component, Mount, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import {
  IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import css from './AttachmentRail.module.css'

/** One ordered draft attachment rendered by the rail owner. */
export interface AttachmentRailItem {
  /** Stable identity for the repeated child key. */
  id: string
}

/** Rail-level strings the owner resolves from its own locale namespace. */
export interface AttachmentRailLabels {
  /** Accessible name of the rail group. */
  group: string
  /** Accessible label of the left paging arrow. */
  scrollLeft: string
  /** Accessible label of the right paging arrow. */
  scrollRight: string
}

const RailEvents = UiSchema.TaggedEnum({
  Edges: { left: Schema.Boolean, right: Schema.Boolean },
})

/** Messages the rail handles internally. */
type RailMessage = typeof RailEvents.Type

/** Mutable element handle the rail owns for its mounted lifetime. */
interface RailHandles {
  readonly rail: { current: HTMLDivElement | null }
}

interface RailModel {
  readonly left: boolean
  readonly right: boolean
  readonly handles: RailHandles
}

/** Approximate pixels per wheel step for `deltaMode` LINE deltas (Firefox
 * notch wheels report lines, not pixels). */
const WHEEL_LINE_PX = 16

/** Smooth paging unless the user asked for reduced motion. */
function pageBehavior(): ScrollBehavior {
  // jsdom (the unit lane) implements no matchMedia despite lib.dom's
  // non-optional typing; the optional call keeps that lane on the default.
  const host = window as Window & { matchMedia?: Window['matchMedia'] }
  return  host.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

/**
 * Attach the rail's scroll geometry: edge recomputation on scroll, rail
 * resize, and item-count changes, plus exclusive vertical-wheel panning and
 * end-reveal when the draft grows.
 */
const RailGeometry = Mount.makeStream('AttachmentRail.Geometry', {
  args: { count: Schema.Number, handles: componentProps<RailHandles>() },
}, (element: HTMLElement, initial, changes) => Stream.callback<RailMessage>(queue => Effect.scoped(Effect.gen(function*() {
  const rail = element as HTMLDivElement
  initial.handles.rail.current = rail
  let count = initial.count
  let left: boolean | undefined
  let right: boolean | undefined
  const update = (): void => {
    // 1px slack: engines report fractional scroll positions at the edges.
    const nextLeft = rail.scrollLeft > 1
    const nextRight = rail.scrollLeft < rail.scrollWidth - rail.clientWidth - 1
    if (nextLeft === left && nextRight === right) return
    left = nextLeft
    right = nextRight
    Queue.offerUnsafe(queue, RailEvents.Edges({ left: nextLeft, right: nextRight }))
  }
  update()
  // The rail's width follows the composer, which resizes with sidebars and
  // panels, not only the window — observe the element itself. jsdom (the unit
  // lane) implements no ResizeObserver; every browser gets the subscription.
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
  observer?.observe(rail)
  // The rail scrolls horizontally ONLY: any wheel tick with a vertical
  // component is consumed — without preventDefault it would also scroll the
  // conversation behind the composer. A diagonal trackpad pan keeps its
  // horizontal intent; a pure vertical wheel converts to a horizontal step,
  // with LINE and PAGE deltas normalized to pixels before the per-tick clamp
  // that keeps a fast wheel followable. A purely horizontal pan stays native.
  const onWheel = (event: globalThis.WheelEvent): void => {
    if (event.deltaY === 0) return
    let scale: number
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) scale = WHEEL_LINE_PX
    else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) scale = rail.clientWidth
    else scale = 1
    event.preventDefault()
    rail.scrollBy({
      left: event.deltaX !== 0
        ? event.deltaX * scale
        : Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY) * scale, 60),
      behavior: 'auto',
    })
  }
  rail.addEventListener('scroll', update)
  rail.addEventListener('wheel', onWheel, { passive: false })
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    observer?.disconnect()
    rail.removeEventListener('scroll', update)
    rail.removeEventListener('wheel', onWheel)
    if (initial.handles.rail.current === rail) initial.handles.rail.current = null
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    // A newly added attachment lands at the rail's end: reveal it. A rail that
    // MOUNTS over an existing draft is initial display, not growth.
    if (next.count > count) rail.scrollLeft = rail.scrollWidth - rail.clientWidth
    count = next.count
    update()
  }))
  return Component.noop
}))),
)

/** Page the mounted rail one viewport minus a card, keeping context visible. */
function page(handles: RailHandles, direction: -1 | 1): void {
  const rail = handles.rail.current
  if (rail === null) return
  const behavior: ScrollBehavior = pageBehavior()
  rail.scrollBy({ left: direction * Math.max(rail.clientWidth - 64, 200), behavior })
}

/**
 * Horizontal rail over the caller's ordered draft attachments.
 *
 * The rail scrolls with its scrollbar hidden; overflow is announced by edge
 * arrows recomputed from scroll geometry on scroll, item-count changes, and
 * rail size changes (a ResizeObserver on the rail element, so sidebar or
 * panel resizes count, not only window resizes). A vertical wheel pans the
 * rail horizontally and is consumed exclusively (non-passive listener), a
 * newly added item is revealed at the rail's end while a rail that mounts
 * over an existing draft keeps its start position. The owner renders each
 * item and decides mounting; it renders the rail only while items exist.
 */
export const AttachmentRail = Html.component({
  name: 'AttachmentRail',
  props: componentProps<{
    items: readonly AttachmentRailItem[]
    labels: AttachmentRailLabels
    renderItem: (h: Html.H<RailMessage>, item: AttachmentRailItem) => View.Content<RailMessage>
  }>(),
  model: componentProps<RailModel>(),
  message: RailEvents,
}).make({
  /** @returns the initial edge flags and element handle. */
  init: () => ({ left: false, right: false, handles: { rail: { current: null } } }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Edges': return { ...$.model, left: message.left, right: message.right }
    }
  },
  view: (h, model) => {
    const props = h.props
    const rail = h.div
      .key('rail')
      .class(css.rail)
      .attr('role', 'group')
      .attr('aria-label', props.labels.group)
      .onMount(RailGeometry({ count: props.items.length, handles: model.handles })
        .pipe(Mount.map((message: RailMessage) => message)))
      .children(
        ...props.items.map(item => h.div.key(item.id).class(css.item).children(
          props.renderItem(h, item),
        )),
      )
    return h.div.class(css.root).children(
      model.left
        ? h.button
          .key('left')
          .class(css.arrow, css.arrowLeft)
          .attr('type', 'button')
          .attr('aria-label', props.labels.scrollLeft)
          .on('click', () => { page(model.handles, -1); return undefined })
          .children(IconChevronLeftOutlineRegular(h, { props: {} }))
        : null,
      rail,
      model.right
        ? h.button
          .key('right')
          .class(css.arrow, css.arrowRight)
          .attr('type', 'button')
          .attr('aria-label', props.labels.scrollRight)
          .on('click', () => { page(model.handles, 1); return undefined })
          .children(IconChevronRightOutlineRegular(h, { props: {} }))
        : null,
    )
  },
})
