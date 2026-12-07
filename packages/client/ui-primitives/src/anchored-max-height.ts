/**
 * Viewport-fit work for bottom-anchored overlays (slash menu, popup-select):
 * the element's bottom edge is laid out independent of its height, so it
 * grows upward and only the top edge can collide with the viewport — clamp
 * the design cap to the space between that edge and the viewport top.
 */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { overlayTopMargin } from './overlay-top-margin.ts'

/** Safe distance kept between the overlay and the viewport top edge. */
const MARGIN = 12

/** The design cap, the owner's re-measure signal, and the viewport top margin floor. */
export interface AnchoredMaxHeightOptions {
  /** Design max-height in px; the clamp never exceeds it. */
  readonly cap: number
  /** Owner state that moves the anchor; replacing it re-fits the overlay. */
  readonly signal?: unknown
  /** Viewport top margin floor in px; fixed chrome above the overlay raises it. */
  readonly margin?: number | undefined
}

const Args = Schema.Struct({
  cap: Schema.Number,
  signal: Schema.Unknown,
  margin: Schema.optional(Schema.Number),
})

/**
 * Clamp a bottom-anchored element's max-height to the viewport while it is mounted.
 * Resize and scroll re-fit; each changed signal re-fits after the owner's render.
 */
export const AnchoredMaxHeight = Mount.make('AnchoredMaxHeight', { args: Args }, (element: HTMLElement, initial, changes) =>
  Effect.gen(function*() {
    let current = initial
    const fit = (): void => {
      element.style.maxHeight = `${Math.min(current.cap, Math.max(0, element.getBoundingClientRect().bottom - overlayTopMargin(current.margin ?? MARGIN)))}px`
    }
    const window = element.ownerDocument.defaultView
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        fit()
        window?.addEventListener('resize', fit)
        window?.addEventListener('scroll', fit, true)
      }),
      () => Effect.sync(() => {
        window?.removeEventListener('resize', fit)
        window?.removeEventListener('scroll', fit, true)
      }),
    )
    // The initial fit reads the cap and margin the mount was issued with.
    yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; fit() }))
    return Component.noop
  }))
