// @vitest-environment jsdom
import { BrowserHost, Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'
import { Checkbox } from '../src/Checkbox.tsx'
import { nativeDOM, settle } from './native-controls.ts'

const Check = Html.component({
  name: 'CheckboxFixture', model: Schema.Array(Schema.Boolean), message: Schema.Boolean,
  props: Schema.Struct({
    checked: Schema.Boolean, disabled: Schema.optional(Schema.Boolean),
    modalAutofocus: Schema.optional(Schema.Boolean), title: Schema.optional(Schema.String),
  }),
}).make({
  init: () => [], update: ($, requested) => [...$.model, requested],
  view: h => Checkbox(h, { ...h.props, label: 'Images' }).on('change', ({ checked }) => checked),
})

it('requests checked state through its visible label and follows the owner', () => nativeDOM(container => Effect.gen(function*() {
  const root = yield* BrowserHost.mountEffect(Check, { checked: false }, container)
  const input = container.querySelector('input')!
  container.querySelector('label')!.click()
  yield* settle
  expect(root.model()).toEqual([true])
  expect(input.checked).toBe(false)
  root.setProps({ checked: true })
  yield* settle
  input.click()
  yield* settle
  expect(root.model()).toEqual([true, false])
  expect(input.checked).toBe(true)
  expect(input.labels?.[0]?.textContent).toBe('Images')
})))

it('refuses label activation while disabled', () => nativeDOM(container => Effect.gen(function*() {
  const root = yield* BrowserHost.mountEffect(Check, { checked: true, disabled: true }, container)
  container.querySelector('label')!.click()
  yield* settle
  expect(root.model()).toEqual([])
  expect(container.querySelector('input')?.checked).toBe(true)
})))

it('marks initial modal focus only when requested', () => nativeDOM(container => Effect.gen(function*() {
  const root = yield* BrowserHost.mountEffect(Check, { checked: false }, container)
  const input = container.querySelector('input')!
  expect(input.hasAttribute('data-modal-autofocus')).toBe(false)
  root.setProps({ checked: false, modalAutofocus: true })
  yield* settle
  expect(input.getAttribute('data-modal-autofocus')).toBe('true')
  expect(document.activeElement).not.toBe(input)
})))

it('preserves caller hover text', () => nativeDOM(container => Effect.gen(function*() {
  const root = yield* BrowserHost.mountEffect(Check, { checked: false, title: 'Office tools' }, container)
  expect(container.querySelector('label')?.title).toBe('Office tools')
  container.querySelector('input')!.click()
  yield* settle
  expect(root.model()).toEqual([true])
})))
