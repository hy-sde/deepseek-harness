import { expect, expectTypeOf, it, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposerBarInjected, ComposerBarProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { SlotCore, type ChildrenDecl, type PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'

/** Native root frame that renders the composer bar seat it declares. */
const RootFrame = Html.component({
  name: 'ComposerBarPropsRootFrame',
  props: componentProps<PropsRenderSlots<'conversation.composer.bar'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.props.renderSlot(h, 'conversation.composer.bar',
    { variant: 'composer', occurrence: 'main' }, { entryKey: 'main' }),
})

it('accepts props supplied by existing composer bar registrations', () => {
  const slots = new SlotCore()
  slots.register({
    name: 'root',
    children: { 'conversation.composer.bar': { kind: 'single', scope: 'session-maybe' } },
  }, RootFrame as never)

  const children = {
    'conversation.composer.dock': { kind: 'list', scope: 'session' },
    'conversation.input.activity': { kind: 'single', scope: 'session' },
    'conversation.input.attachments': { kind: 'single', scope: 'session-maybe' },
    'conversation.input.left': { kind: 'list', scope: 'session' },
    'conversation.input.model': { kind: 'single', scope: 'session' },
    'conversation.input.overlay': { kind: 'list', scope: 'session' },
    'conversation.input.permission': { kind: 'single', scope: 'session' },
    'conversation.input.plan': { kind: 'single', scope: 'session' },
    'conversation.input.right': { kind: 'list', scope: 'session' },
  } satisfies ChildrenDecl

  /** Native bar whose view dispatches the left child it declares. */
  const ExistingBar = Html.component({
    name: 'ExistingComposerBar',
    props: componentProps<ComposerBarProps<keyof typeof children>>(),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null, update: $ => $.model, view: h => h.props.renderSlot(h, 'conversation.input.left', {}),
  })
  slots.register({
    name: 'conversation.composer.bar',
    locale: 'conversation',
    children,
    inject: vi.fn<() => ComposerBarInjected>(),
  }, ExistingBar as never)

  expect(slots.entries('conversation.composer.bar')[0]?.component).toBe(ExistingBar)
  expectTypeOf<Parameters<ComposerBarProps<keyof typeof children>['renderSlot']>[1]>().toEqualTypeOf<keyof typeof children>()
  expectTypeOf<ComposerBarProps>().not.toHaveProperty('renderSlotChain')
})

it('dispatches only the children declared by a custom composer bar', () => {
  const children = {
    'conversation.input.placeholder': { kind: 'chain', scope: 'session', inline: true },
    'conversation.input.left': { kind: 'list', scope: 'session' },
  } satisfies ChildrenDecl
  type Props = ComposerBarProps<keyof typeof children>

  expectTypeOf<Parameters<Props['renderSlot']>[1]>().toEqualTypeOf<'conversation.input.left'>()
  expectTypeOf<Parameters<Props['renderSlotChain']>[1]>().toEqualTypeOf<'conversation.input.placeholder'>()
})
