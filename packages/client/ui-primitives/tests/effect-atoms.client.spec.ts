// @vitest-environment jsdom
import { UiSchema } from '@effect/ui'
import { BrowserHost, Html, HtmlCommand } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { Button, ButtonIcon } from '../src/Button.tsx'
import { Input } from '../src/Input.tsx'
import { Pill } from '../src/Pill.tsx'
import { ShortcutKeys } from '../src/ShortcutKeys.tsx'
import { FoldToggle } from '../src/FoldToggle.tsx'
import buttonCss from '../src/Button.module.css'
import pillCss from '../src/Pill.module.css'
import keyCss from '../src/ShortcutKeys.module.css'
import { nativeDOM, settle } from './native-controls.ts'

const ButtonRef = Html.ref('Action', 'button')
const InputRef = Html.ref('Search', 'input')
const Messages = UiSchema.TaggedEnum({
  Clicked: {}, Edited: { value: Schema.String },
  Focus: { target: Schema.Literals(['button', 'input']) }, Found: { found: Schema.Boolean },
})
const props = {
  show: true, disabled: false, variant: 'outline' as const, interactive: false, active: false,
  tooltip: false, expanded: false,
}
const Atoms = Html.component({
  name: 'AtomsFixture',
  model: Schema.Struct({ clicks: Schema.Number, edited: Schema.String, found: Schema.Boolean }),
  message: Messages,
  props: Schema.Struct({
    show: Schema.Boolean, disabled: Schema.Boolean,
    variant: Schema.Literals(['primary', 'ghost', 'outline', 'toolbar']),
    interactive: Schema.Boolean, active: Schema.Boolean, tooltip: Schema.Boolean, expanded: Schema.Boolean,
  }),
}).make({
  init: () => ({ clicks: 0, edited: '', found: false }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Clicked': return { ...$.model, clicks: $.model.clicks + 1 }
      case 'Edited': return { ...$.model, edited: message.value }
      case 'Found': return { ...$.model, found: message.found }
      case 'Focus': return $.run(message.target === 'button'
        ? HtmlCommand.focus(ButtonRef, Messages.Found)
        : HtmlCommand.focus(InputRef, Messages.Found))
    }
  },
  view: h => h.div.children(
    h.props.show ? [
      Button(h, { variant: h.props.variant, size: 'sm' }).ref(ButtonRef)
        .prop('disabled', h.props.disabled).on('click', Messages.Clicked())
        .children(ButtonIcon(h).children(h.svg.attr('data-testid', 'button-icon')), 'Go'),
      Input(h, { className: 'placed' }, h.svg.attr('data-testid', 'input-icon'))
        .ref(InputRef).attr('aria-label', 'Search').attr('placeholder', 'search').value('q')
        .on('input', ({ value }) => Messages.Edited({ value })),
    ] : undefined,
    Pill(h, { interactive: h.props.interactive, active: h.props.active, className: 'capsule' })
      .on('click', Messages.Clicked()).children('tab'),
    ShortcutKeys(h, { keys: ['⌘', '+', 'K'], variant: h.props.tooltip ? 'tooltip' : 'plain' }),
    FoldToggle(h, { expanded: h.props.expanded, hidden: 4, className: 'fold', labels: {
      collapseAria: 'Collapse lines', expandAria: count => `Expand ${count} lines`,
      collapse: 'Collapse', expand: count => `Show ${count} more`,
    } }).on('click', Messages.Clicked()),
  ),
})

describe('native atoms', () => {
  it.each(['button', 'input'] as const)('keeps %s refs on the native target and releases them when removed', target => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Atoms, props, container)
    root.send(Messages.Focus({ target }))
    yield* settle
    expect(document.activeElement).toBe(container.querySelector(target))
    expect(root.model()?.found).toBe(true)
    root.setProps({ ...props, show: false })
    yield* settle
    root.send(Messages.Focus({ target }))
    yield* settle
    expect(root.model()?.found).toBe(false)
  })))

  it('renders leading icons, forwards button messages and blocks disabled activation', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Atoms, props, container)
    const button = container.querySelector<HTMLButtonElement>('button')!
    expect(button.textContent).toBe('Go')
    expect(button.querySelector('[data-testid="button-icon"]')).not.toBeNull()
    button.click()
    yield* settle
    expect(root.model()?.clicks).toBe(1)
    root.setProps({ ...props, disabled: true })
    yield* settle
    button.click()
    yield* settle
    expect(root.model()?.clicks).toBe(1)
  })))

  it('changes variant without replacing the focused native button', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Atoms, props, container)
    const button = container.querySelector<HTMLButtonElement>('button')!
    button.focus()
    expect(button.classList.contains(buttonCss.outline!)).toBe(true)
    for (const variant of ['primary', 'ghost', 'toolbar', 'outline'] as const) {
      root.setProps({ ...props, variant })
      yield* settle
      expect(container.querySelector('button')).toBe(button)
      expect(document.activeElement).toBe(button)
      expect(button.classList.contains(buttonCss.outline!)).toBe(variant === 'outline')
    }
  })))

  it('keeps input value controlled and receives native value payloads through its frame', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Atoms, props, container)
    const input = container.querySelector('input')!
    expect(input.value).toBe('q')
    expect(input.placeholder).toBe('search')
    expect(input.parentElement?.classList.contains('placed')).toBe(true)
    expect(input.previousElementSibling?.querySelector('[data-testid="input-icon"]')).not.toBeNull()
    input.value = 'qq'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    yield* settle
    expect(root.model()?.edited).toBe('qq')
    expect(input.value).toBe('q')
  })))

  it('changes static pills into interactive buttons while preserving active and caller styling', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Atoms, props, container)
    expect(container.querySelector('.capsule')?.tagName).toBe('SPAN')
    expect(container.querySelector('.capsule')?.classList.contains(pillCss.active!)).toBe(false)
    root.setProps({ ...props, interactive: true, active: true })
    yield* settle
    const pill = container.querySelector<HTMLButtonElement>('.capsule')!
    expect(pill.tagName).toBe('BUTTON')
    expect(pill.type).toBe('button')
    expect(pill.classList.contains(pillCss.active!)).toBe(true)
    pill.click()
    yield* settle
    expect(root.model()?.clicks).toBe(1)
    root.setProps({ ...props, active: true })
    yield* settle
    expect(container.querySelector('.capsule')?.classList.contains(pillCss.active!)).toBe(true)
  })))

  it('keeps shortcut order, separators and tooltip grouping', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Atoms, props, container)
    expect([...container.querySelectorAll('kbd')].map(key => key.textContent)).toEqual(['⌘', '+', 'K'])
    expect(container.querySelector(`kbd.${keyCss.separator}`)?.textContent).toBe('+')
    expect(container.querySelectorAll(`kbd.${keyCss.key}`)).toHaveLength(2)
    root.setProps({ ...props, tooltip: true })
    yield* settle
    const keys = container.querySelector('kbd')!.parentElement!
    expect(keys.classList.contains(keyCss.tooltip!)).toBe(true)
    expect(keys.classList.contains(keyCss.joined!)).toBe(true)
  })))

  it('preserves localized fold labels and native expanded state', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Atoms, props, container)
    const fold = container.querySelector<HTMLButtonElement>('.fold')!
    expect(fold.getAttribute('aria-label')).toBe('Expand 4 lines')
    expect(fold.textContent).toBe('Show 4 more')
    fold.click()
    yield* settle
    expect(root.model()?.clicks).toBe(1)
    root.setProps({ ...props, expanded: true })
    yield* settle
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    expect(fold.getAttribute('aria-label')).toBe('Collapse lines')
    expect(fold.textContent).toBe('Collapse')
  })))
})
