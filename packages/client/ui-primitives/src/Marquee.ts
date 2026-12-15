// Hover marquee for single-line text that its cell clips: while the pointer is
// on the owning row, a CSS animation carries the text to its far edge, and
// leaving returns it to the start.

import { Component, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from './props.ts'
import css from './Marquee.module.css'

/* Overflow this small hides no meaningful tail; travelling for it reads as an
   accidental jitter, so the text stays put. */
const MIN_REVEAL_PX = 8

/* Travel speed: slow enough to read the text as it passes. */
const PX_PER_MS = 0.03

/** Options of {@link HoverMarquee}. */
export interface HoverMarqueeOptions {
  /** Marquee the text while true, with or without the pointer on the row, such as while the row's menu is open. */
  readonly hold?: boolean | undefined
}

/** Props of the single-line text a {@link HoverMarquee} can marquee. */
export interface MarqueeTextProps {
  readonly className?: string | undefined
}

/**
 * Start the text's travel unless it already marquees: measure how far the text
 * overflows its cell, and hand the stylesheet that distance and the time it
 * takes at the constant speed.
 */
function travel(text: HTMLElement): void {
  if (text.dataset.marquee !== undefined) return
  const range = text.scrollWidth - text.clientWidth
  if (range <= MIN_REVEAL_PX) return
  text.style.setProperty('--dsh-marquee-range', `${range}px`)
  text.style.setProperty('--dsh-marquee-duration', `${Math.round(range / PX_PER_MS)}ms`)
  text.dataset.marquee = ''
}

/**
 * Return the text to its resting state: at its start, with the ellipsis and
 * without fades.
 */
function rest(text: HTMLElement): void {
  delete text.dataset.marquee
  text.style.removeProperty('--dsh-marquee-range')
  text.style.removeProperty('--dsh-marquee-duration')
}

const Message = UiSchema.TaggedEnum({ Hover: { hovered: Schema.Boolean } })

const TrackHover = Mount.makeStream('HoverMarquee.Row', {}, node =>
  Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
    const row = node as HTMLElement
    const enter = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return
      Queue.offerUnsafe(queue, Message.Hover({ hovered: true }))
    }
    const leave = (): void => { Queue.offerUnsafe(queue, Message.Hover({ hovered: false })) }
    row.addEventListener('pointerenter', enter)
    row.addEventListener('pointerleave', leave)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      row.removeEventListener('pointerenter', enter)
      row.removeEventListener('pointerleave', leave)
    }))
    yield* Effect.never
  }))))

const Travel = Mount.make('HoverMarquee.Travel', { args: { active: Schema.Boolean } }, (node, initial, changes) =>
  Effect.gen(function*() {
    const text = node as HTMLElement
    let active = initial.active
    const apply = (): void => { if (active) travel(text); else rest(text) }
    apply()
    yield* Stream.runForEach(changes, next => Effect.sync(() => { active = next.active; apply() }))
    return Component.noop
  }))

/**
 * Marquee one-line text wider than its cell while the pointer is on its row:
 * the text travels at 30px/s until its far edge is in view, then rests there
 * under the pointer. Overflow of at most 8px stays put. Leaving returns the
 * text to the start in one step, because the resting ellipsis and the narrowed
 * cell would otherwise meet the text while it travelled back. The stylesheet
 * animates the travel and its fades, so the script only measures the overflow
 * once per entry; reduced motion shows the far edge at once.
 *
 * The headless parts decorate the owning row with pointer tracking and the
 * clipping text with its travel; a hold keeps the text travelling without the
 * pointer.
 */
export const HoverMarquee = Html.component({
  name: 'HoverMarquee',
  props: componentProps<HoverMarqueeOptions>(),
  model: Schema.Struct({ hovered: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ hovered: false }),
  update: ($, message) => message._tag === 'Hover' ? { hovered: message.hovered } : $.model,
  parts: (p, model) => ({
    row: p.part(builder => builder.onMount(TrackHover())),
    text: p.part(builder => builder.onMount(Travel({ active: model.hovered || p.props.hold === true }))),
  }),
})

/**
 * Build the clipping text and its travelling inner span.
 * @param h - The owning component's native HTML helper.
 * @param props - Optional owner placement class.
 * @param children - Text content that the travel carries.
 * @returns The clipping span builder.
 */
export function MarqueeText<Msg, R = never>(h: Html.H<Msg>, props: MarqueeTextProps, ...children: View.Children<Msg, R>): Html.Element<Msg, R, Html.Events, HTMLSpanElement, 'span'> {
  const { className } = props
  return h.span.class(css.text, className ?? false).children(h.span.class(css.travel).children(...children))
}
