/**
 * Effect UI port of the manual-compaction command card, mirroring the React
 * {@link ./CompactionCommandCard.tsx | CompactionCommandCard}: a structured
 * checkpoint mounts the compaction item; all other outcomes keep the
 * command's complete settlement text.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { CommandRowOwnerProps } from '../contract/slots.ts'
import type { CompactionSummaryNode } from '../contract/snapshot.ts'
import { CompactionItemEffect } from './CompactionItem.component.ts'
import { GenericCommandCardEffect } from './GenericCommandCard.component.ts'

const COMPACTION_TITLE_KEY = 'message.compaction.commandTitle'
const RUNNING_SUMMARY_KEY = 'message.compaction.running'

/** Props the Effect mount binds for the manual-compaction card. */
export interface CompactionCommandCardEffectProps {
  readonly node: CommandRowOwnerProps['node']
  readonly compaction: CompactionSummaryNode | undefined
  readonly openCompaction: ((summaryEventSeq: number, signal: AbortSignal) => Promise<unknown>) | undefined
  /** Locale reader. */
  readonly t: (key: string) => string
}

export const CompactionCommandCardEffect = Html.component({
  name: 'CompactionCommandCard',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    compaction: Schema.optional(Schema.Unknown),
    openCompaction: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as CompactionCommandCardEffectProps
    const node = props.node as CommandRowOwnerProps['node']
    const t = props.t
    if (props.compaction !== undefined) {
      return CompactionItemEffect(h, {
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
    return GenericCommandCardEffect(h, { key: `command-${node.seq}`, props: { node, runningSummary, t } })
  },
})
