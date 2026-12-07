/**
 * Effect UI port of the agent-graph continuation marker, mirroring the React
 * {@link ./AgentGraphItem.tsx | AgentGraphItem}: one bounded summary row
 * (work count · status) at the top of the chat flow, styled as the compaction
 * chip. The projection arrives as a plain prop — the visibility rule lives in
 * {@link ./agent-graph-item.ts | agentGraphItemFor}, reused verbatim, and
 * absence, `null`, and a quiet closed graph render an empty placeholder where
 * the React twin returns null.
 *
 * @module
 */
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { agentGraphItemFor } from './agent-graph-item.ts'
import css from './MessageItem.module.css'

/** Props the Effect mount binds for the agent-graph marker. */
export interface AgentGraphItemProps {
  /** The session's `graph` projection: undefined when absent, null before the first publish. */
  readonly graph: unknown
  /** Localized copy for this entry. */
  readonly t: ChatViewSlotProps['t']
}

export const AgentGraphItem = Html.component({
  name: 'AgentGraphItem',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    graph: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const graph = h.props.graph as Parameters<typeof agentGraphItemFor>[0]
    const t = h.props.t as AgentGraphItemProps['t']
    const item = agentGraphItemFor(graph)
    if (item === null) return h.el('span').attr('class', '')
    return h.el('div').attr('class', css.compactionRow).children(
      h.el('button').attr('class', css.compactionButton)
        .attr('type', 'button')
        .attr('disabled', 'true')
        .attr('data-agent-graph-item', '')
        .attr('data-agent-graph-status', item.status)
        .children(
          h.el('span').attr('class', css.compactionTitle).children(t('message.agentGraph')),
          h.el('span').attr('class', css.compactionSep).attr('aria-hidden', 'true'),
          h.el('span').attr('class', css.compactionSummary).children(
            t(item.count === 1 ? 'message.agentGraph.count.one' : 'message.agentGraph.count.other', { count: item.count }),
            t('message.agentGraph.separator'),
            t(item.status === 'active' ? 'message.agentGraph.status.active' : 'message.agentGraph.status.closed'),
          ),
        ),
    )
  },
})
