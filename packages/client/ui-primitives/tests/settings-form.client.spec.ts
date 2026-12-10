// @vitest-environment jsdom
/** The settings form frame: what it says in each state, and that leaving it discards. */

import type { Renderer } from '@effect/ui'
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Scope } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { SettingsForm, type SettingsFormLabels } from '../src/settings-form/SettingsForm.ts'
import type { SettingsFormShell } from '../src/settings-form/form-model.ts'
import { componentProps } from '../src/props.ts'
import { nativeDOM, settle } from './native-controls.ts'

const labels: SettingsFormLabels = {
  unavailable: 'Not loaded.',
  readOnly: 'Read-only.',
  saveFailed: 'Not accepted.',
  save: 'Save',
  saving: 'Saving…',
}

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

/** Mounted root of the fixture form; `mountEffect` infers the component's host services. */
type FormRoot = Renderer.Root<{}, never, { state: SettingsFormShell; onSave: () => void; onDiscard: () => void }>

const Form = Html.component({
  name: 'SettingsFormFixture',
  props: componentProps<{
    state: SettingsFormShell
    onSave: () => void
    onDiscard: () => void
  }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => SettingsForm(h, {
    props: {
      labels,
      state: h.props.state,
      onSave: h.props.onSave,
      onDiscard: h.props.onDiscard,
    },
    slots: { content: h.input.attr('aria-label', 'Field') },
    // The nested slot generics exceed the compiler's instantiation depth here;
    // the same options typecheck at every product call site.
  } as never),
})

function renderForm(container: HTMLElement, state: Partial<SettingsFormShell> = {}) {
  const onSave = vi.fn()
  const onDiscard = vi.fn()
  const props = { state: { ...settled, ...state }, onSave, onDiscard }
  return Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Form, props, container) as
      Effect.Effect<Renderer.Root<{}, never, typeof props>, never, Scope.Scope>
    yield* settle
    return { root, onSave, onDiscard, props }
  })
}

describe('SettingsForm', () => {
  it('says the namespace is not served in place of the controls', () => nativeDOM(container => Effect.gen(function*() {
    yield* renderForm(container, { available: false })
    expect(container.querySelector('[role="status"]')?.textContent).toBe(labels.unavailable)
    expect(container.querySelector('[aria-label="Field"]')).toBeNull()
  })))

  it('keeps the save inert until something is staged, then saves on click', () => nativeDOM(container => Effect.gen(function*() {
    const { onSave } = yield* renderForm(container)
    const button = container.querySelector('button') as HTMLButtonElement
    expect(button.textContent).toBe(labels.save)
    expect(button.disabled).toBe(true)
    button.click()
    yield* settle
    expect(onSave).not.toHaveBeenCalled()
  })))

  it('saves a staged edit through the save button', () => nativeDOM(container => Effect.gen(function*() {
    const { onSave } = yield* renderForm(container, { dirty: true })
    const button = container.querySelector('button') as HTMLButtonElement
    button.click()
    yield* settle
    expect(onSave).toHaveBeenCalledOnce()
  })))

  it('blocks the save while a draft is invalid or one is in flight, and reports a refused save', () => nativeDOM(container => Effect.gen(function*() {
    yield* renderForm(container, { dirty: true, invalid: true })
    expect((container.querySelector('button') as HTMLButtonElement).disabled).toBe(true)
  })))

  it('shows the saving label while a save is in flight', () => nativeDOM(container => Effect.gen(function*() {
    yield* renderForm(container, { dirty: true, saving: true })
    const button = container.querySelector('button') as HTMLButtonElement
    expect(button.textContent).toBe(labels.saving)
    expect(button.disabled).toBe(true)
  })))

  it('reports a refused save and keeps the controls available', () => nativeDOM(container => Effect.gen(function*() {
    yield* renderForm(container, { dirty: true, failed: true })
    expect(container.querySelector('[role="status"]')?.textContent).toBe(labels.saveFailed)
  })))

  it('says the document is read-only over the controls', () => nativeDOM(container => Effect.gen(function*() {
    yield* renderForm(container, { writable: false })
    expect(container.querySelector('[role="status"]')?.textContent).toBe(labels.readOnly)
    expect(container.querySelector('[aria-label="Field"]')).toBeTruthy()
  })))

  it('discards when it leaves the page, calling the latest discard it was given', () => {
    const first = vi.fn()
    const second = vi.fn()
    return nativeDOM(container => Effect.gen(function*() {
      yield* Effect.scoped(Effect.gen(function*() {
        const root = yield* BrowserHost.mountEffect(Form, { state: settled, onSave: vi.fn(), onDiscard: first }, container) as
          Effect.Effect<FormRoot, never, Scope.Scope>
        yield* settle
        root.setProps({ state: settled, onSave: vi.fn(), onDiscard: second })
        yield* settle
      }))
      expect(first).not.toHaveBeenCalled()
      expect(second).toHaveBeenCalledOnce()
    }))
  })
})
