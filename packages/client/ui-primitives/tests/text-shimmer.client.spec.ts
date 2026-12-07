// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TextShimmer } from '../src/TextShimmer.ts'
import { componentProps } from '../src/props.ts'
import { nativeDOM, settle } from './native-controls.ts'

afterEach(() => { vi.restoreAllMocks() })

const Shimmer = Html.component({
  name: 'TextShimmerFixture',
  props: componentProps<{ active: boolean; title: string; rich: boolean; onOpen: () => void }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.props.rich
    ? TextShimmer(h, { active: h.props.active },
      TextShimmer(h, { active: false, text: h.props.title }),
      h.button.attr('type', 'button').on('click', () => { h.props.onOpen(); return undefined }).children(
        TextShimmer(h, { active: false, text: 'file.ts' }),
      ),
    )
    : TextShimmer(h, { active: h.props.active, text: h.props.title }),
})

describe('TextShimmer', () => {
  it('retains a string child as its activity and text change', () => nativeDOM(container => Effect.gen(function*() {
    const onOpen = vi.fn()
    const root = yield* BrowserHost.mountEffect(Shimmer, { active: true, title: 'Reading', rich: false, onOpen }, container)
    const text = container.querySelector('[data-shimmer] > span > span') as HTMLElement
    expect(container.textContent).toBe('Reading')
    expect(container.querySelectorAll('[data-shimmer="true"]')).toHaveLength(1)

    root.setProps({ active: false, title: 'Read', rich: false, onOpen })
    yield* settle
    expect(container.textContent).toBe('Read')
    expect(container.querySelector('[data-shimmer]')).toBeNull()
    expect(container.querySelector('[inert]')).toBeNull()
    expect(container.querySelector('[data-shimmer] > span > span') ?? text).toBeTruthy()
  })))

  it('retains text and controls while nested fragments share one inert decoration', () => nativeDOM(container => Effect.gen(function*() {
    const onOpen = vi.fn()
    const root = yield* BrowserHost.mountEffect(Shimmer, { active: true, title: 'Read', rich: true, onOpen }, container)
    const title = container.querySelector('[data-shimmer] > span > span') as HTMLElement
    const button = container.querySelector('button') as HTMLButtonElement
    const decoration = container.querySelector('[inert]')!
    expect(decoration.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelectorAll('[inert]')).toHaveLength(1)
    expect(decoration.textContent).toBe('Readfile.ts')
    expect((container.querySelector('[data-shimmer] > span') as HTMLElement).textContent).toBe('Readfile.ts')
    button.click()
    expect(onOpen).toHaveBeenCalledOnce()

    root.setProps({ active: true, title: 'Reading', rich: true, onOpen })
    yield* settle
    expect((container.querySelector('[data-shimmer] > span') as HTMLElement).textContent).toBe('Readingfile.ts')
    expect(container.querySelector('button')).toBe(button)
    expect(container.querySelector('[inert]')).toBe(decoration)

    root.setProps({ active: false, title: 'Read', rich: true, onOpen })
    yield* settle
    expect((container.firstElementChild?.firstElementChild as HTMLElement).textContent).toBe('Readfile.ts')
    expect(container.querySelector('button')).toBe(button)
    expect(container.querySelector('[inert]')).toBeNull()
    expect(title).toBeTruthy()
  })))
})
