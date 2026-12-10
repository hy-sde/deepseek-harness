/** Read tool conversation row. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { Context } from '@deepseek-ai/cordis'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import type { ToolFileInjected } from '../file-menu.ts'
import { toolFileInject } from '../file-menu.ts'
import { readCallLine, readCardModel } from '../models/read-card-model.ts'
import { readFamilyRow } from './read-family-row.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'

/** Props of the file read row. */
export type ReadRowProps = ToolCallViewProps & ToolFileInjected & PropsRenderSlots<never> & PropsLocale<'conversation'>

/**
 * Lets users expand a completed read result and open its reported path at the
 * line the call started from.
 */
export const ReadRow = Html.component({
  name: 'ReadRow',
  props: componentProps<ReadRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => readFamilyRow(h, h.props, {
    read: readCardModel(h.props.block, h.props.cwd, h.props.home),
    filePathLine: readCallLine(h.props.block),
  }),
})

/** Registers the read tool's conversation row. */
export const readToolview = {
  name: 'read-toolview',
  inject: ['slots', 'sessions'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', () =>
      ctx.slots.register({ name: 'tool.call.toolview', key: 'read', locale: NS, inject: toolFileInject(ctx) }, ReadRow))
  },
}
