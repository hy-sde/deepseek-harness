import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { Atom } from 'effect/reactivity'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConversationSlotProps } from '../contract/slots.ts'
import { conversationPhase } from '../contract/snapshot.ts'
import { ConversationWidthControls } from './ConversationWidthControls.tsx'
import css from './ConversationRoot.module.css'

type Value<A> = A extends Atom.Atom<infer V> ? V : never
const Session = atomRead('ConversationRoot.Session', (s: Value<ConversationSlotProps['sources']['session']>) => s)
const Conversation = atomRead('ConversationRoot.Conversation', (s: Value<ConversationSlotProps['sources']['conversation']>) => s)
const Summaries = atomRead('ConversationRoot.Summaries', (s: Value<ConversationSlotProps['sources']['sessions']>) => s.byId)
const CONTENT_SLOTS = { widthControls: ConversationWidthControls }

/** The resident frame keeps the same content occurrence through every Session phase. */
export const ConversationMainPanel = Html.component({
  name: 'ConversationMainPanel', props: componentProps<ConversationSlotProps>(),
  model: Schema.Void, message: Schema.Never,
  reads: {
    session: { owner: Session, select: (_model, props) => props.sources.session },
    conversation: { owner: Conversation, select: (_model, props) => props.sources.conversation },
    summaries: { owner: Summaries, select: (_model, props) => props.sources.sessions },
  },
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => {
    const props = h.props
    const { session, conversation, summaries } = h.reads
    const shellPhase = session === undefined || conversation === undefined ? 'blank' : conversationPhase(session, conversation)
    const summaryBlank = props.sessionId === undefined ? undefined : summaries[props.sessionId]?.blank
    const settling = props.sessionId !== undefined && shellPhase === 'blank' && session?.openState === 'loading' && summaryBlank !== true
    const hero = props.sessionId === undefined || (shellPhase === 'blank' && (session?.openState === 'open' || summaryBlank === true))
    const phase = settling ? 'settling' : hero ? 'hero' : 'active'
    return h.div.class(css.root).attr('data-phase', phase).children(
      props.renderSlot(h, 'conversation.header', {}),
      props.renderFactorySlot(h, 'conversation.content', {
        variant: 'main', phase, hero, onWorkspaceSelected: props.openWorkspace,
      }, { slots: CONTENT_SLOTS }),
    )
  },
})
