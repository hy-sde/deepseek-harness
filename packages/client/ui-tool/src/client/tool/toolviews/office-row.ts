// Office toolview links target the input, not the temporary output.
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { extractTextContent } from '@deepseek-ai/dsh-llm/message'
import { componentProps, IconBrowseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Context } from '@deepseek-ai/cordis'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import { toolFileInject } from '../file-menu.ts'
import { officeRowModel } from '../models/office-card-model.ts'
import { toolRowModel } from '../models/tool-call-model.ts'
import { ToolRow } from '../components/ToolRow.ts'
import type { ReadFamilyRowProps } from './read-family-row.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'

/** Office file row props: the runtime share, file actions, and locale seat. */
export type OfficeRowProps = ReadFamilyRowProps & PropsRenderSlots<never>

/** Show an Office call with input-path navigation and its result text. */
export const OfficeRow = Html.component({
  name: 'OfficeRow',
  props: componentProps<OfficeRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { toolName, block, cwd, home, openFile, resolveFilePath, sessionId, inspect, contextMenuPart, t } = h.props
    const office = officeRowModel(toolName, block, cwd, home)
    const row = toolRowModel(toolName, block, cwd, home)
    const output = 'kind' in block
      ? extractTextContent(block.content, { separator: '\n' }) || null
      : row.output
    const path = office.filePath
    return ToolRow(h, {
      props: {
        t,
        variant: 'read',
        toolName,
        icon: IconBrowseOutlineRegular(h, { props: { size: 14 } }),
        title: t(office.titleKey),
        summary: office.summary,
        fileContextMenuPart: path === undefined ? undefined : (contextMenuPart as NonNullable<typeof contextMenuPart>)({
          kind: 'file',
          value: { sessionId, path: resolveFilePath(path) },
        }),
        bodyRaw: null,
        output,
        errorSummary: row.errorSummary,
        state: row.state,
        filePath: path,
        onOpenFile: openFile,
        inspect,
      },
    })
  },
})

/** Registers the three Office toolviews. */
export const officeToolview = {
  name: 'office-toolview',
  inject: ['slots', 'sessions'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', function* () {
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'office_render', locale: NS, inject: toolFileInject(ctx) }, OfficeRow)
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'office_convert', locale: NS, inject: toolFileInject(ctx) }, OfficeRow)
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'office_recalculate', locale: NS, inject: toolFileInject(ctx) }, OfficeRow)
    })
  },
}
