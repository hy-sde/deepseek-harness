/** The Chat View's aside layer: one Session-level occupant beside the transcript. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './ChatView.module.css'

/** Props of the aside layer. */
export type ChatAsideProps = Pick<PropsRenderSlots<'conversation.chat.aside'>, 'renderSlot'>

/**
 * Render the aside layer with its occupant. The layer is zero height and
 * geometry is CSS only; the occupant positions itself inside it.
 */
export const ChatAside = Html.component({
  name: 'ChatAside',
  props: componentProps<ChatAsideProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.div.class(css.asideSlot).attr('data-chat-aside', '').children(
    h.props.renderSlot(h, 'conversation.chat.aside', {}),
  ),
})
