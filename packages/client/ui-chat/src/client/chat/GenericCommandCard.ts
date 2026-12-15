/**
 * Effect UI port of the generic command card, mirroring the React
 * {@link ./GenericCommandCard.tsx | GenericCommandCard}: one command summary
 * plus its lazily mounted multiline output via the
 * {@link ./CommandStatusRow.ts | CommandStatusRow} twin.
 *
 * @module
 */
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { Html } from '@effect/ui/html'
import { CommandStatusRow } from './CommandStatusRow.ts'
import type { CommandRowOwnerProps } from '../contract/slots.ts'

/** Card props: the owner payload plus the render site's locale seat (plain prop). */
export interface GenericCommandCardProps {
  readonly node: CommandRowOwnerProps['node']
  /** Command-specific running copy; absent uses the generic command label. */
  readonly runningSummary?: string | undefined
  /** Locale reader. */
  readonly t: ChatViewSlotProps['t']
}

export const GenericCommandCard = Html.component({
  name: 'GenericCommandCard',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: componentProps<GenericCommandCardProps>(),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const node = props.node as CommandRowOwnerProps['node']
    const t = props.t
    const text = node.outcome?.text
    let summary: string
    if (node.outcome === null) summary = props.runningSummary ?? t('command.running')
    else if (text !== undefined) summary = text
    else summary = node.outcome.kind === 'error' ? t('command.failed') : t('command.done')
    // The summary already carries the settlement text, so the title is the bare
    // command name.
    const title = node.name ?? t('command.title')
    let state: 'running' | 'error' | 'ok'
    if (node.outcome === null) state = 'running'
    else state = node.outcome.kind === 'error' ? 'error' : 'ok'
    const body = text !== undefined && text.includes('\n') ? text : null
    return CommandStatusRow(h, {
      key: String(node.seq),
      props: { title, state, summary, body, t },
    })
  },
})
