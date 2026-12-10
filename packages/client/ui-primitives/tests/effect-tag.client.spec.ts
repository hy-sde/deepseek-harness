// @vitest-environment jsdom
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { Tag, type TagTone } from '../src/Tag.tsx'
import { componentProps } from '../src/props.ts'
import css from '../src/Tag.module.css'
import { nativeDOM } from './native-controls.ts'

const Badge = Html.component({
  name: 'BadgeFixture', model: Schema.Null, message: Schema.Never,
  props: componentProps<{ tone?: TagTone; className?: string | undefined }>(),
}).make({
  init: () => null, update: $ => $.model,
  view: h => Tag(h, h.props).children('Built-in'),
})

describe('Tag', () => {
  it.each(['outline', 'solid', 'neutral', 'quiet', 'success', 'info', 'warning', 'danger'] as const)('preserves the %s palette and native label content', tone => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Badge, { tone, className: 'placed' }, container)
    const tag = container.querySelector('span')!
    expect(tag.textContent).toBe('Built-in')
    expect(tag.getAttribute('data-tone')).toBe(tone)
    expect(tag.classList.contains(css.tag!)).toBe(true)
    expect(tag.classList.contains('placed')).toBe(true)
    expect(container.querySelector('button')).toBeNull()
  })))

  it('uses the outline palette by default', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Badge, {}, container)
    expect(container.querySelector('span')?.getAttribute('data-tone')).toBe('outline')
  })))
})
