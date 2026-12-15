import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConversationSlotProps } from '../contract/slots.ts'
import { ConversationMainPanel } from './ConversationMainPanel.ts'

/** Runtime props of the resident conversation root. */
export type ConversationRootProps = ConversationSlotProps

/** One resident conversation occurrence, including its composer, across Session changes. */
export const ConversationRoot = Html.component({
  name: 'ConversationRoot', props: componentProps<ConversationRootProps>(), model: Schema.Void, message: Schema.Never,
}).make({
  init: () => undefined, update: $ => $.model,
  view: h => ConversationMainPanel(h, { key: 'conversation-main', props: h.props }),
})
