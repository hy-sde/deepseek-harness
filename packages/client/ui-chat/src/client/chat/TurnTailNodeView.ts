/** Turn-local actions and feature tail over the Location index. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type {
  ChatNodeViewProps, PerformanceUsageInjected, PresentationInjected, TurnTailOwnerProps,
} from '../contract/slots.ts'
import type { ChatNode } from '../contract/chat-nodes.ts'
import type { ChatSnapshot } from '../contract/snapshot.ts'
import type { ChatPresentationPolicy } from '../presentation-policy.ts'
import { assistantText } from './turn-assistant.ts'
import { hasAssistantReplyContent } from '../contract/assistant-content.ts'
import { MessageIconActions } from './MessageIconActions.ts'
import { TurnUsagePanel } from './TurnUsagePanel.ts'
import css from './TurnTailNodeView.module.css'

/** Last non-tail content row of one Turn, skipping the max-tokens notice when asked. */
export function lastContent(snapshot: ChatSnapshot, turn: number, skipWarning: boolean): ChatNode | undefined {
  const keys = snapshot.locations.getTurn(turn)
  for (let index = keys.length - 1; index >= 0; index--) {
    const key = keys.at(index)
    if (key === undefined) continue
    const node = snapshot.nodes.get(key) as ChatNode | undefined
    if (node === undefined || node.kind === 'turn-tail' || node.kind === 'turn-process'
      || (skipWarning && node.kind === 'turn-max-tokens')) continue
    return node
  }
  return undefined
}

const FactsRead = atomRead('chat/turn-tail/facts', (snapshot: ChatSnapshot) => snapshot)

/** Props of the turn tail row. */
export type TurnTailNodeViewProps = ChatNodeViewProps<'turn-tail'>
  & PropsRenderSlots<'conversation.chat.turnTail' | 'conversation.chat.assistant-actions'>
  & InjectFace<PerformanceUsageInjected & PresentationInjected>

/**
 * Turn-local actions and feature tail over the Location index, independent of
 * Assistant placement.
 */
export const TurnTailNodeView = Html.component({
  name: 'TurnTailNodeView',
  props: componentProps<TurnTailNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    facts: { owner: FactsRead, select: (_model, props) => props.sources.chat },
    policy: {
      owner: atomRead('chat/turn-tail/policy', (policy: ChatPresentationPolicy) => policy),
      select: (_model, props) => props.sources.presentation,
    },
    detailed: {
      owner: atomRead('chat/turn-tail/detailed', (mode: string) => mode),
      select: (_model, props) => props.sources.performanceUsage,
    },
    forkAllowed: {
      owner: atomRead('chat/turn-tail/fork', (allowed: boolean) => allowed),
      select: (_model, props) => props.keyedSources.access('session/fork'),
    },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const data = props.node.data
    const snapshot = h.reads.facts
    const hasLaterChatNode = (lastContent(snapshot, data.turn, true)?.anchorSeq ?? -1)
      > (data.closing?.finalNode.seq ?? data.seq)
    const endsWithResponse = (() => {
      if (snapshot.timeline.turnOrder.at(-1) !== data.turn) return false
      const last = lastContent(snapshot, data.turn, false)
      const block = last?.kind === 'assistant-step'
        ? last.data.blocks.findLast(candidate =>
          (candidate.kind !== 'text' && candidate.kind !== 'reasoning') || candidate.text.trim() !== '')
        : undefined
      return block !== undefined && hasAssistantReplyContent([block])
    })()
    const turn = props.node.location.kind === 'turn' || props.node.location.kind === 'step'
      ? props.node.location.turn
      : undefined
    if (turn === undefined) return h.span.attr('hidden', '')
    const closing = data.closing
    const owner: TurnTailOwnerProps = { turn, seq: closing?.finalNode.seq ?? data.seq, openFile: props.openFile }
    const tail = props.renderSlot(h, 'conversation.chat.turnTail', owner)
    if (closing === null) {
      return tail === null
        ? h.span.attr('hidden', '')
        : h.div.class(css.root).attr('data-turn-tail', String(data.turn)).children(tail)
    }
    // Interruption-frozen partials carry no messageId, so they contribute no per-message actions.
    const messageId = closing.finalNode.messageId
    const assistantActions = messageId === undefined
      ? null
      : props.renderSlot(h, 'conversation.chat.assistant-actions', { messageId })
    const detailed = h.reads.detailed === 'detailed'
    return h.div
      .class(css.root)
      .attr('data-turn-tail', String(data.turn))
      .attr('data-actions-reveal', endsWithResponse ? 'always' : 'hover')
      .children(
        tail,
        MessageIconActions(h, {
          key: `actions-${String(data.seq)}`,
          props: {
            text: assistantText(closing.blocks),
            time: closing.time,
            clock: 'end',
            onBranch: h.reads.forkAllowed ? () => { props.forkAt(data.seq) } : undefined,
            branchUnavailable: data.branchUnavailable || hasLaterChatNode,
            className: css.actions,
            extraActions: assistantActions,
            usageAction: detailed && data.tokenUsage !== undefined
              ? TurnUsagePanel(h, { key: `turn-usage-${String(data.seq)}`, props: { usage: data.tokenUsage, t: props.t } })
              : undefined,
            t: props.t,
          },
        }),
      )
  },
})
