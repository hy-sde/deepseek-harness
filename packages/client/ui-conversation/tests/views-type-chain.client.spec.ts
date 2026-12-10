// Target-neutral View-ring type chain and runtime ledger projection.
import { Context } from '@deepseek-ai/cordis'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { describe, expect, it } from 'vitest'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { ComposedProps, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'

type ViewProps = ComposedProps<'conversation.view', string, never, undefined, object>

function viewComponent() {
  return Html.component({
    name: 'TypeChainView', props: componentProps<ViewProps>(), model: Schema.Void, message: Schema.Never,
  }).make({ init: () => undefined, update: $ => $.model, view: h => h.span.attr('hidden', '') })
}

/** Root frame that declares and renders the View ring, as the conversation entry does. */
const RootFrame = Html.component({
  name: 'TypeChainRootFrame',
  props: componentProps<PropsRenderSlots<'conversation.view'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.props.renderSlot(h, 'conversation.view', {
    inspectCall: undefined,
    viewRequest: null,
    openView: () => {},
    completeViewRequest: () => {},
  }),
})

describe('view-ring type negatives (compile-time; body never runs)', () => {
  it('holds the negative samples as expect-error sites', () => {
    const negatives = (slots: SlotRegistry) => {
      // 1. List-kind registration requires the id shape field.
      // @ts-expect-error missing `id` on a list-slot registration
      slots.register({ name: 'conversation.view', order: 1 }, viewComponent())
      // 2. A keyed-kind shape field is rejected on the list slot.
      slots.register(
        // @ts-expect-error `key` belongs to keyed slots, not the list ring
        { name: 'conversation.view', id: 'x', key: 'k' },
        viewComponent())
      return null
    }
    expect(negatives).toBeTypeOf('function')
  })
})

describe('view-ring runtime dual (real ledger)', () => {
  function bench() {
    const ctx = new Context()
    const slots = new SlotRegistry(ctx)
    // The conversation entry's role: declare the ring (declaring is claiming).
    slots.register({
      name: 'root',
      children: { 'conversation.view': { kind: 'list', scope: 'session' } },
    }, RootFrame as never)
    return { slots }
  }

  it('registers, orders, projects tabs, and disposes through the slot ledger', () => {
    const { slots } = bench()
    const offLate = slots.register(
      { name: 'conversation.view', id: 'z-late', order: 20, label: '晚' }, viewComponent())
    const offEarly = slots.register(
      { name: 'conversation.view', id: 'early', order: 0, label: '早' }, viewComponent())
    const offBare = slots.register(
      { name: 'conversation.view', id: 'bare', order: 10 }, viewComponent())
    const tabs = slots.entries('conversation.view')
      .map(e => ({ id: e.options.id, label: e.options.label ?? e.options.id }))
    expect(tabs).toEqual([
      { id: 'early', label: '早' },
      { id: 'bare', label: 'bare' },
      { id: 'z-late', label: '晚' },
    ])
    expect(() => slots.register({ name: 'conversation.view', id: 'early' }, viewComponent()))
      .toThrow(/already has an entry with id "early"/)
    offEarly()
    expect(slots.entries('conversation.view').map(e => e.options.id)).toEqual(['bare', 'z-late'])
    offBare()
    offLate()
    expect(slots.entries('conversation.view')).toHaveLength(0)
  })
})
