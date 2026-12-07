/** Command node rows: one live command and one manual compaction receipt. */
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { Html } from '@effect/ui/html'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import type { ChatNodeViewProps } from '../contract/slots.ts'
import type { CompactionRowInjected } from './CompactionItem.ts'
import { GenericCommandCard } from './GenericCommandCard.ts'
import { CompactionCommandCard } from './CompactionCommandCard.ts'
import css from './ChatView.module.css'

/** Props of the command Node row. */
export type CommandNodeViewProps = ChatNodeViewProps<'command'>
  & PropsRenderSlots<'conversation.chat.commandview'>

/** Render one command and its registered command row. */
export const CommandNodeView = Html.component({
  name: 'CommandNodeView',
  props: componentProps<CommandNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const command = h.props.node.data
    return h.div.class(css.callRow).children(
      h.props.renderSlot(h, 'conversation.chat.commandview', { node: command }, {
        entryKey: command.name ?? 'command',
        fallback: GenericCommandCard(h, { props: { node: command, t: h.props.t } }),
      }),
    )
  },
})

/** Props of the manual-compaction Node row. */
export type ManualCompactionNodeViewProps = ChatNodeViewProps<'manual-compaction'>
  & InjectFace<CompactionRowInjected>

/** Render the manual compaction receipt, using a structured checkpoint when present. */
export const ManualCompactionNodeView = Html.component({
  name: 'ManualCompactionNodeView',
  props: componentProps<ManualCompactionNodeViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const data = h.props.node.data
    return h.div.class(css.callRow).children(
      CompactionCommandCard(h, {
        key: `manual-compaction-${String(data.command.seq)}`,
        props: { node: data.command, compaction: data.compaction ?? undefined, openCompaction: h.props.openCompaction, t: h.props.t },
      }),
    )
  },
})
