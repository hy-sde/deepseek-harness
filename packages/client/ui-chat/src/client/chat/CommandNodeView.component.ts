/**
 * Effect UI port of the command Node view and its manual-compaction variant,
 * mirroring the React {@link ./CommandNodeView.tsx | CommandNodeView} pair.
 *
 * Differences from React (documented for M6): the React pair renders the
 * `conversation.chat.commandview` slot with a fallback card and consults the
 * compaction-preview injection; the twin receives the resolved slot element
 * (or undefined when the owner wants the fallback) and the resolved
 * availability flag as plain props, keeping slot rendering owner-side.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import type { CommandRowOwnerProps } from '../contract/slots.ts'
import type { CompactionSummaryNode } from '../contract/snapshot.ts'
import { GenericCommandCardEffect } from './GenericCommandCard.component.ts'
import { CompactionCommandCardEffect } from './CompactionCommandCard.component.ts'
import css from './ChatView.module.css'

/** Props the Effect mount binds for the command row. */
export interface CommandNodeViewEffectProps {
  readonly node: CommandRowOwnerProps['node']
  /** Resolved `conversation.chat.commandview` slot element, or undefined to render the fallback card. */
  readonly commandView: View.Input<never, never> | undefined
  readonly t: (key: string) => string
}

export const CommandNodeViewEffect = Html.component({
  name: 'CommandNodeView',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    commandView: Schema.optional(Schema.Unknown),
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as CommandNodeViewEffectProps
    const node = props.node as CommandRowOwnerProps['node']
    return h.div
      .class(css.callRow)
      .children(
        props.commandView !== undefined
          ? props.commandView
          : GenericCommandCardEffect(h, { key: `command-${node.seq}`, props: { node, t: props.t } }),
      )
  },
})

/** Props the Effect mount binds for the manual-compaction row. */
export interface ManualCompactionNodeViewEffectProps {
  readonly node: CommandRowOwnerProps['node']
  readonly compaction: CompactionSummaryNode | null
  /** Resolved open-compaction face; undefined hides the open action. */
  readonly openCompaction: ((summaryEventSeq: number, signal: AbortSignal) => Promise<unknown>) | undefined
  readonly t: (key: string) => string
}

export const ManualCompactionNodeViewEffect = Html.component({
  name: 'ManualCompactionNodeView',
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
    const props = h.props as unknown as ManualCompactionNodeViewEffectProps
    const node = props.node as CommandRowOwnerProps['node']
    const compaction = props.compaction
    return h.div
      .class(css.callRow)
      .children(
        CompactionCommandCardEffect(h, {
          key: `manual-compaction-${node.seq}`,
          props: {
            node,
            compaction: compaction === null ? undefined : compaction,
            openCompaction: props.openCompaction,
            t: props.t,
          },
        }),
      )
  },
})
