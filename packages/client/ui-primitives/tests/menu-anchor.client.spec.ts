// @vitest-environment jsdom
/** A trigger-anchored popup needs its trigger's anchor-name, or the browser keeps it hidden. */
import { BrowserHost, Html } from '@effect/ui/html'
import { UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { Menu, MenuPopup, componentProps } from '../src/index.ts'
import { nativeDOM, settle } from './native-controls.ts'

const Probe = Html.component({
  name: 'MenuAnchorProbe',
  props: componentProps<object>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: UiSchema.TaggedEnum({ Toggle: {}, Close: {}, Select: { id: Schema.String } }),
}).make({
  init: () => ({ open: false }),
  update: ($, message) => message._tag === 'Toggle' ? { open: !$.model.open } : { open: false },
  view: (h, model) => h.div.children(
    Menu(h, {
      props: {
        open: model.open, portal: true, selectedId: 'alpha',
        items: [{ id: 'alpha', label: 'Alpha' }, { id: 'beta', label: 'Beta' }],
      },
      onEmit: {
        Selected: ({ id }) => ({ _tag: 'Select' as const, id }),
        RequestedClose: () => ({ _tag: 'Close' as const }),
        SearchChanged: () => undefined,
      },
      view: menu => h.span.style({ display: 'contents' }).children(
        menu.trigger(h.button.attr('type', 'button').attr('aria-haspopup', 'menu')
          .attr('aria-expanded', model.open ? 'true' : 'false').on('click', { _tag: 'Toggle' }).children('Pick')),
        MenuPopup(h, menu),
      ),
    }),
  ),
})

describe('Menu anchor', () => {
  it('anchors an open popup to its trigger and shows its rows', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Probe, {}, container)
    yield* settle
    const trigger = container.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!
    trigger.click()
    yield* settle
    const popup = document.querySelector<HTMLElement>('[role="menu"]')!
    expect(popup.style.visibility).not.toBe('hidden')
    const anchor = popup.style.getPropertyValue('position-anchor')
    expect(anchor).not.toBe('')
    expect(trigger.style.getPropertyValue('anchor-name').split(', ')).toContain(anchor)
    expect([...popup.querySelectorAll('[role="menuitem"]')].map(row => row.textContent)).toEqual(['Alpha', 'Beta'])
  })))
})
