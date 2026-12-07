// @vitest-environment jsdom
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { Switch } from '../src/Switch.tsx'
import { nativeDOM, settle } from './native-controls.ts'

const Toggle = Html.component({
  name: 'SwitchFixture', model: Schema.Array(Schema.Boolean),
  message: Schema.Boolean,
  props: Schema.Struct({
    checked: Schema.Boolean, disabled: Schema.optional(Schema.Boolean), autoFocus: Schema.optional(Schema.Boolean),
    title: Schema.optional(Schema.String), className: Schema.optional(Schema.String),
  }),
}).make({
  init: () => [], update: ($, checked) => [...$.model, checked],
  view: h => h.form.children(
    Switch(h, { ...h.props, label: 'Toggle', describedBy: 'why' }).on('click', () => !h.props.checked),
    h.p.attr('id', 'why').children('Reason'),
  ),
})

describe('Switch', () => {
  it('exposes caller-owned name, checked state and description', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Toggle, { checked: true }, container)
    const button = container.querySelector('button')!
    expect(button.getAttribute('role')).toBe('switch')
    expect(button.getAttribute('aria-label')).toBe('Toggle')
    expect(button.getAttribute('aria-checked')).toBe('true')
    expect(button.getAttribute('aria-describedby')).toBe('why')
    expect(container.querySelector('#why')?.textContent).toBe('Reason')
  })))

  it('reports the requested state while the owner controls the displayed state', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Toggle, { checked: false }, container)
    const button = container.querySelector('button')!
    button.click()
    yield* settle
    expect(root.model()).toEqual([true])
    expect(button.getAttribute('aria-checked')).toBe('false')
    root.setProps({ checked: true })
    yield* settle
    button.click()
    yield* settle
    expect(root.model()).toEqual([true, false])
  })))

  it('stays silent while disabled and preserves a caller lock reason', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Toggle, { checked: false, disabled: true, title: 'Managed by policy' }, container)
    const button = container.querySelector('button')!
    expect(button.disabled).toBe(true)
    expect(button.title).toBe('Managed by policy')
    button.click()
    yield* settle
    expect(root.model()).toEqual([])
  })))

  it('never submits a surrounding form', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Toggle, { checked: false }, container)
    let submits = 0
    container.querySelector('form')!.addEventListener('submit', (event) => { event.preventDefault(); submits += 1 })
    container.querySelector('button')!.click()
    yield* settle
    expect(submits).toBe(0)
  })))

  it('takes focus on mount when enabled and keeps caller placement styling', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Toggle, { checked: false, autoFocus: true, className: 'placed' }, container)
    yield* settle
    const button = container.querySelector('button')!
    expect(document.activeElement).toBe(button)
    expect(button.classList.contains('placed')).toBe(true)
    expect(button.classList.length).toBeGreaterThan(1)
  })))
})
