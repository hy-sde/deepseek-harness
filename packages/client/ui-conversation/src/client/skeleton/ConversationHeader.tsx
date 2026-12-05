import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { Atom } from 'effect/reactivity'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConversationHeaderProps } from '../contract/slots.ts'
import { conversationPhase } from '../contract/snapshot.ts'
import css from './ConversationRoot.module.css'

type Value<A> = A extends Atom.Atom<infer V> ? V : never
const Session = atomRead('ConversationHeader.Session', (s: Value<ConversationHeaderProps['sources']['session']>) => s)
const Conversation = atomRead('ConversationHeader.Conversation', (s: Value<ConversationHeaderProps['sources']['conversation']>) => s)

/** Global navigation remains available before a Session exists. */
export const ConversationHeader = Html.component({
  name: 'ConversationHeader', props: componentProps<ConversationHeaderProps>(), model: Schema.Void, message: Schema.Never,
  reads: {
    session: { owner: Session, select: (_model, props) => props.sources.session },
    conversation: { owner: Conversation, select: (_model, props) => props.sources.conversation },
  },
}).make({
  init: () => undefined, update: $ => $.model,
  view: h => {
    const { session, conversation } = h.reads
    const blank = session === undefined || conversation === undefined || (session.blank && conversationPhase(session, conversation) === 'blank')
    return h.header.class(css.header, blank && css.headerBlank).attr('data-window-drag', '').children(
      h.div.class(css.headerLeading).attr('data-conversation-header-leading', '').children(h.props.renderSlot(h, 'conversation.header.leading', {})),
      h.props.sessionId === undefined ? h.div.class(css.titleRow) : h.props.renderSlot(h, 'conversation.session.header', { hideChrome: blank }),
    )
  },
})
