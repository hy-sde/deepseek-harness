/**
 * Effect UI port of the manual-compaction command card, mirroring the React
 * {@link ./CompactionCommandCard.tsx | CompactionCommandCard}: a structured
 * checkpoint mounts the compaction item; all other outcomes keep the
 * command's complete settlement text.
 *
 * @module
 */
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { Html } from '@effect/ui/html'
import type { CommandRowOwnerProps } from '../contract/slots.ts'
import type { CompactionSummaryNode } from '../contract/snapshot.ts'
import { CompactionItem } from './CompactionItem.ts'
import { GenericCommandCard } from './GenericCommandCard.ts'

const COMPACTION_TITLE_KEY = 'message.compaction.commandTitle'
const RUNNING_SUMMARY_KEY = 'message.compaction.running'

/** Props the Effect mount binds for the manual-compaction card. */
export interface CompactionCommandCardProps {
  readonly node: CommandRowOwnerProps['node']
  readonly compaction: CompactionSummaryNode | null | undefined
  readonly openCompaction: ((summaryEventSeq: number, signal: AbortSignal) => Promise<unknown>) | undefined
  /** Locale reader. */
  readonly t: ChatViewSlotProps['t']
}

export const CompactionCommandCard = Html.component({
  name: 'CompactionCommandCard',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: componentProps<CompactionCommandCardProps>(),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const node = props.node as CommandRowOwnerProps['node']
    const t = props.t
    if (props.compaction !== undefined && props.compaction !== null) {
      return CompactionItem(h, {
        key: `compaction-${props.compaction.seq}`,
        props: {
          node: props.compaction,
          openCompaction: props.openCompaction,
          title: t(COMPACTION_TITLE_KEY),
          fallbackSummary: node.outcome?.text ?? undefined,
          t,
        },
      })
    }
    const runningSummary = node.outcome === null ? t(RUNNING_SUMMARY_KEY) : undefined
    return GenericCommandCard(h, { key: `command-${node.seq}`, props: { node, runningSummary, t } })
  },
})
