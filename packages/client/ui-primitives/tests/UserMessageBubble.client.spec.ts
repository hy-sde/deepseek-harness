// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { UserMessageBubble } from '../src/UserMessageBubble.ts'
import { nativeDOM } from './native-controls.ts'

const Bubble = Html.component({
  name: 'BubbleFixture',
  props: Schema.Struct({ className: Schema.optional(Schema.String), plain: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => UserMessageBubble(h, { className: h.props.className })
    .attr('role', h.props.plain ? undefined : 'group')
    .attr('aria-label', h.props.plain ? undefined : 'answer')
    .children(h.props.plain
      ? 'Plain user text'
      : h.dl.children(h.dt.children('Which color?'), h.dd.children('Blue'))),
})

describe('UserMessageBubble', () => {
  it('preserves caller content, attributes, and layout class', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Bubble, { className: 'owner-layout', plain: false }, container)
    const surface = container.querySelector('[role="group"]') as HTMLElement
    expect(surface.classList.contains('owner-layout')).toBe(true)
    expect(container.querySelector('dt')?.textContent).toBe('Which color?')
    expect(container.querySelector('dd')?.textContent).toBe('Blue')
  })))

  it('renders a plain surface without additional interaction', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Bubble, { plain: true }, container)
    expect(container.firstElementChild?.tagName).toBe('DIV')
    expect(container.textContent).toBe('Plain user text')
    expect(container.querySelector('button')).toBeNull()
  })))
})
