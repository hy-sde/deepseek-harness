// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { HoverMarquee, MarqueeText } from '../src/Marquee.ts'
import { componentProps } from '../src/props.ts'
import { nativeDOM, settle } from './native-controls.ts'

const Row = Html.component({
  name: 'HoverMarqueeFixture',
  props: componentProps<{ text: string; hold: boolean; withText: boolean }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => HoverMarquee(h, {
    props: { hold: h.props.hold },
    view: marquee => marquee.row(h.div.attr('role', 'row').children(
      h.props.withText
        ? marquee.text(MarqueeText(h, { className: 'cell' }, h.props.text).attr('data-cell', ''))
        : undefined,
    )),
  }),
})

function pointer(type: string, pointerType = 'mouse'): Event {
  const event = new Event(type)
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  return event
}

/** The clipping element and the span inside it that travels. */
function parts(container: HTMLElement): { text: HTMLElement; travel: HTMLElement } {
  const text = container.querySelector('[data-cell]') as HTMLElement
  return { text, travel: text.firstElementChild as HTMLElement }
}

/** State the clipped text's geometry outright: jsdom lays out nothing. */
function geometry(element: HTMLElement, scrollWidth: number, clientWidth: number): void {
  Object.defineProperty(element, 'scrollWidth', { value: scrollWidth, configurable: true })
  Object.defineProperty(element, 'clientWidth', { value: clientWidth, configurable: true })
}

/** What the stylesheet reads: whether the text marquees, the travel distance, and its duration. */
function marquee(text: HTMLElement): (string | undefined)[] {
  return [text.dataset.marquee, text.style.getPropertyValue('--dsh-marquee-range'), text.style.getPropertyValue('--dsh-marquee-duration')]
}

describe('HoverMarquee', () => {
  it('hands the stylesheet the overflow and its time at 30px/s while hovered, and rests at once on leave', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Row, { text: 'A cell long enough to clip', hold: false, withText: true }, container)
    yield* settle
    const row = container.querySelector('[role="row"]') as HTMLElement
    const { text, travel } = parts(container)
    expect(text.className).toContain('cell')
    expect(travel.textContent).toBe('A cell long enough to clip')
    geometry(text, 320, 180)
    row.dispatchEvent(pointer('pointerenter', 'touch'))
    yield* settle
    expect(marquee(text)).toEqual([undefined, '', ''])
    row.dispatchEvent(pointer('pointerenter'))
    yield* settle
    expect(marquee(text)).toEqual(['', '140px', '4667ms'])
    // A repeated entry while it marquees measures nothing again, so the travel does not restart.
    geometry(text, 400, 180)
    row.dispatchEvent(pointer('pointerenter'))
    yield* settle
    expect(marquee(text)).toEqual(['', '140px', '4667ms'])
    row.dispatchEvent(pointer('pointerleave'))
    yield* settle
    expect(marquee(text)).toEqual([undefined, '', ''])
  })))

  it('leaves text that fits or overflows by at most 8px at rest', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Row, { text: 'Short', hold: false, withText: true }, container)
    yield* settle
    const row = container.querySelector('[role="row"]') as HTMLElement
    const { text } = parts(container)
    for (const [scrollWidth, expected] of [[180, false], [188, false], [189, true]] as const) {
      geometry(text, scrollWidth, 180)
      row.dispatchEvent(pointer('pointerenter'))
      yield* settle
      expect(text.hasAttribute('data-marquee')).toBe(expected)
      row.dispatchEvent(pointer('pointerleave'))
      yield* settle
    }
  })))

  it('marquees while held, with or without the pointer, and rests when neither remains', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Row, { text: 'Held text', hold: false, withText: true }, container)
    yield* settle
    const row = container.querySelector('[role="row"]') as HTMLElement
    const { text } = parts(container)
    geometry(text, 300, 200)
    root.setProps({ text: 'Held text', hold: true, withText: true })
    yield* settle
    expect(marquee(text)).toEqual(['', '100px', '3333ms'])
    row.dispatchEvent(pointer('pointerenter'))
    row.dispatchEvent(pointer('pointerleave'))
    yield* settle
    expect(text.hasAttribute('data-marquee')).toBe(true)
    root.setProps({ text: 'Held text', hold: false, withText: true })
    yield* settle
    expect(text.hasAttribute('data-marquee')).toBe(false)
    // The pointer keeps a marquee whose hold ends.
    row.dispatchEvent(pointer('pointerenter'))
    yield* settle
    root.setProps({ text: 'Held text', hold: true, withText: true })
    yield* settle
    root.setProps({ text: 'Held text', hold: false, withText: true })
    yield* settle
    expect(text.hasAttribute('data-marquee')).toBe(true)
  })))

  it('ignores hover before its text element mounts', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Row, { text: 'Detached', hold: false, withText: false }, container)
    yield* settle
    const row = container.querySelector('[role="row"]') as HTMLElement
    row.dispatchEvent(pointer('pointerenter'))
    row.dispatchEvent(pointer('pointerleave'))
    yield* settle
    expect(row.childElementCount).toBe(0)
  })))
})
