import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConversationSlotProps } from '../contract/slots.ts'
import type { ConversationSnapshot } from '../contract/snapshot.ts'
import type { SessionListState, SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import { conversationPhase } from '../contract/snapshot.ts'
import { ConversationWidthControls } from './ConversationWidthControls.ts'
import css from './ConversationRoot.module.css'

const Session = atomRead('ConversationRoot.Session', (s: SessionSnapshot | undefined) => s)
const Conversation = atomRead('ConversationRoot.Conversation', (s: ConversationSnapshot | undefined) => s)
const Summaries = atomRead('ConversationRoot.Summaries', (s: SessionListState) => s.byId)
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
  view: (h) => {
    const props = h.props
    const { session, conversation, summaries } = h.reads
    const shellPhase = session === undefined || conversation === undefined ? 'blank' : conversationPhase(session, conversation)
    const summaryBlank = props.sessionId === undefined ? undefined : summaries[props.sessionId]?.blank
    const settling = props.sessionId !== undefined && shellPhase === 'blank' && session?.openState === 'loading' && summaryBlank !== true
    const hero = props.sessionId === undefined || (shellPhase === 'blank' && (session?.openState === 'open' || summaryBlank === true))
    let phase: 'settling' | 'hero' | 'active'
    if (settling) phase = 'settling'
    else if (hero) phase = 'hero'
    else phase = 'active'
    return h.div.class(css.root).attr('data-phase', phase).children(
      props.renderSlot(h, 'conversation.header', {}),
      props.renderFactorySlot(h, 'conversation.content', {
        variant: 'main', phase, hero, onWorkspaceSelected: props.openWorkspace,
      }, { slots: CONTENT_SLOTS }),
    )
  },
})
