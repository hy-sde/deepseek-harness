/**
 * Effect UI port of the generic command card, mirroring the React
 * {@link ./GenericCommandCard.tsx | GenericCommandCard}: one command summary
 * plus its lazily mounted multiline output via the
 * {@link ./CommandStatusRow.component.ts | CommandStatusRowEffect} twin.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { CommandStatusRowEffect } from './CommandStatusRow.component.ts'
import type { CommandRowOwnerProps } from '../contract/slots.ts'

/** Card props: the owner payload plus the render site's locale seat (plain prop). */
export interface GenericCommandCardEffectProps {
  readonly node: CommandRowOwnerProps['node']
  /** Command-specific running copy; absent uses the generic command label. */
  readonly runningSummary?: string | undefined
  /** Locale reader. */
  readonly t: (key: string) => string
}

export const GenericCommandCardEffect = Html.component({
  name: 'GenericCommandCard',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    node: Schema.Unknown,
    runningSummary: Schema.optional(Schema.String),
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as GenericCommandCardEffectProps
    const node = props.node as CommandRowOwnerProps['node']
    const t = props.t
    const text = node.outcome?.text
    const summary = node.outcome === null
      ? props.runningSummary ?? t('command.running')
      : text ?? (node.outcome.kind === 'error' ? t('command.failed') : t('command.done'))
    // The summary already carries the settlement text, so the title is the bare
    // command name.
    const title = node.name ?? t('command.title')
    const state = node.outcome === null ? 'running' : node.outcome.kind === 'error' ? 'error' : 'ok'
    const body = text !== undefined && text.includes('\n') ? text : null
    return CommandStatusRowEffect(h, {
      key: String(node.seq),
      props: { title, state, summary, body: body ?? undefined, t },
    })
  },
})
