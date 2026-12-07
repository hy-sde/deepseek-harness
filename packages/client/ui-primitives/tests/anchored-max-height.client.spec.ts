// @vitest-environment jsdom
/**
 * `AnchoredMaxHeight` clamps a bottom-anchored overlay to the space above
 * its bottom edge, keeping a 12px viewport margin that widens to the frame's
 * published `--dsh-frame-top-clearance` (the macOS window strip).
 */
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnchoredMaxHeight } from '../src/anchored-max-height.ts'
import { nativeDOM } from './native-controls.ts'

afterEach(() => {
  vi.restoreAllMocks()
  document.documentElement.style.removeProperty('--dsh-frame-top-clearance')
})

const Probe = Html.component({
  name: 'AnchoredMaxHeightProbe',
  props: Schema.Struct({ cap: Schema.Number, margin: Schema.optional(Schema.Number) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.div.attr('data-testid', 'probe')
    .onMount(AnchoredMaxHeight({ cap: h.props.cap, signal: 0, margin: h.props.margin })),
})

/** Pin jsdom's zero-size layout to a fixed bottom edge. */
function stubBottom(bottom: number): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, bottom - 100, 200, 100),
  )
}

describe('AnchoredMaxHeight', () => {
  it('clamps to the space above the bottom edge minus the 12px margin', () => nativeDOM(container => Effect.gen(function*() {
    stubBottom(300)
    yield* BrowserHost.mountEffect(Probe, { cap: 400 }, container)
    expect((container.querySelector('[data-testid="probe"]') as HTMLElement).style.maxHeight).toBe('288px')
  })))

  it('widens the margin to the frame top clearance when published', () => nativeDOM(container => Effect.gen(function*() {
    document.documentElement.style.setProperty('--dsh-frame-top-clearance', '48px')
    stubBottom(300)
    yield* BrowserHost.mountEffect(Probe, { cap: 400 }, container)
    expect((container.querySelector('[data-testid="probe"]') as HTMLElement).style.maxHeight).toBe('232px')
  })))

  it('keeps a caller-raised margin over a published smaller clearance', () => nativeDOM(container => Effect.gen(function*() {
    document.documentElement.style.setProperty('--dsh-frame-top-clearance', '48px')
    stubBottom(300)
    yield* BrowserHost.mountEffect(Probe, { cap: 400, margin: 84 }, container)
    expect((container.querySelector('[data-testid="probe"]') as HTMLElement).style.maxHeight).toBe('216px')
  })))

  it('never exceeds the design cap', () => nativeDOM(container => Effect.gen(function*() {
    stubBottom(300)
    yield* BrowserHost.mountEffect(Probe, { cap: 100 }, container)
    expect((container.querySelector('[data-testid="probe"]') as HTMLElement).style.maxHeight).toBe('100px')
  })))
})
