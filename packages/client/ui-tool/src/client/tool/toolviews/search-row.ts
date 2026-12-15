/** Search tool conversation row. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { Context } from '@deepseek-ai/cordis'
import { componentProps, IconSearchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { searchCardModel } from '../models/search-card-model.ts'
import { toolRowModel } from '../models/tool-call-model.ts'
import { ToolRow } from '../components/ToolRow.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'

/** Props of the search and glob rows. */
export type SearchRowProps = ToolCallViewProps & PropsRenderSlots<never> & PropsLocale<'conversation'>

const TITLES = { grep: 'tool.title.grep', glob: 'tool.title.glob' } as const

/** Lets users expand grep or glob results and recover capped searches. */
export const SearchRow = Html.component({
  name: 'SearchRow',
  props: componentProps<SearchRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { toolName, block, inspect, t } = h.props
    const model = toolRowModel(toolName, block)
    let titleKey = model.titleKey
    if (toolName === 'grep') titleKey = TITLES.grep
    else if (toolName === 'glob') titleKey = TITLES.glob
    return ToolRow(h, {
      props: {
        t,
        variant: model.variant,
        toolName,
        icon: IconSearchOutlineRegular(h, { props: { size: 14 } }),
        title: t(titleKey),
        summary: model.summary,
        output: model.output,
        errorSummary: model.errorSummary,
        search: searchCardModel(block),
        state: model.state,
        inspect,
      },
    })
  },
})

/** Registers the grep and glob conversation rows. */
export const searchToolview = {
  name: 'search-toolview',
  inject: ['slots'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', function* () {
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'grep', locale: NS }, SearchRow)
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'glob', locale: NS }, SearchRow)
    })
  },
}
