import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '../contract/slots.ts'

type ConversationPanelProps = PropsRuntime<'main'> & PropsRenderSlots<'main.conversation'> & PropsRenderFactories
/** Root-scoped main occupant; the child owns optional Session binding. */
export const ConversationPanel = Html.component({
  name: 'ConversationPanel', props: componentProps<ConversationPanelProps>(), model: Schema.Void, message: Schema.Never,
}).make({
  init: () => undefined, update: $ => $.model,
  view: h => h.props.renderSlot(h, 'main.conversation', {}),
})
