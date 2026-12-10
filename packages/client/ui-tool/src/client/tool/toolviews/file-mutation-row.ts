/** File-mutation tool conversation row. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { Context } from '@deepseek-ai/cordis'
import { componentProps, IconEditOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { toolFileInject, type ToolFileInjected } from '../file-menu.ts'
import { diffCardModel } from '../models/diff-card-model.ts'
import { toolRowModel } from '../models/tool-call-model.ts'
import { ToolRow } from '../components/ToolRow.ts'
import { CONVERSATION_NS as NS } from '../../locale.ts'

/** Props of the write, edit and patch rows. */
export type FileMutationRowProps = ToolCallViewProps & ToolFileInjected & PropsRenderSlots<never> & PropsLocale<'conversation'>

const CONTENT_FIELDS = ['content', 'old_string', 'new_string']
const KILOBYTE = 1024

/** Kilobytes of decoded input at every stage; null before any content field arrives. */
function contentKilobytes(block: FileMutationRowProps['block']): number | null {
  const { args } = block
  const open = CONTENT_FIELDS.find(key => args.has(key) && !args.complete(key))
  const completed = CONTENT_FIELDS.reduce((total, key) => key !== open && args.complete(key)
    ? total + (args.stringLength(key, { step: KILOBYTE }) ?? 0) : total, 0)
  if (open === undefined) {
    return CONTENT_FIELDS.some(key => args.has(key)) ? Math.ceil(completed / KILOBYTE) : null
  }
  const chars = completed + (args.stringLength(open, { step: KILOBYTE, offset: completed }) ?? 0)
  return Math.ceil(chars / KILOBYTE)
}

/**
 * Shows the path and decoded input size through preparation, execution, and
 * settlement, with the applied diff available once the call settles.
 */
export const FileMutationRow = Html.component({
  name: 'FileMutationRow',
  props: componentProps<FileMutationRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { toolName, block, cwd, home, openFile, contextMenuPart, sessionId, resolveFilePath, inspect, t } = h.props
    const model = toolRowModel(toolName, block, cwd, home)
    const path = model.filePath
    const kilobytes = contentKilobytes(block)
    const size = kilobytes === null ? null : t('tool.preparing.content', { kilobytes })
    return ToolRow(h, {
      props: {
        t,
        variant: model.variant,
        toolName,
        icon: IconEditOutlineRegular(h, { props: { size: 14 } }),
        title: t(model.titleKey),
        summary: model.summary,
        summarySuffix: size !== null && model.summary !== '' ? size : undefined,
        fileContextMenuPart: path === undefined ? undefined : (contextMenuPart as NonNullable<typeof contextMenuPart>)({
          kind: 'file',
          value: { sessionId, path: resolveFilePath(path) },
        }),
        output: model.output,
        errorSummary: model.errorSummary,
        diff: diffCardModel(block),
        state: model.state,
        filePath: model.filePath,
        fileTargets: model.fileTargets,
        fileTargetContextMenuPart: target => (contextMenuPart as NonNullable<typeof contextMenuPart>)({
          kind: 'file',
          value: { sessionId, path: resolveFilePath(target) },
        }),
        onOpenFile: openFile,
        inspect,
      },
    })
  },
})

/** Registers file-mutation conversation rows. */
export const fileMutationToolview = {
  name: 'file-mutation-toolview',
  inject: ['slots', 'sessions'],
  apply(ctx: Context): void {
    ctx.slots.inject('tool.call.toolview', function* () {
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'apply_patch', locale: NS, inject: toolFileInject(ctx) }, FileMutationRow)
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'edit', locale: NS, inject: toolFileInject(ctx) }, FileMutationRow)
      yield ctx.slots.register({ name: 'tool.call.toolview', key: 'write', locale: NS, inject: toolFileInject(ctx) }, FileMutationRow)
    })
  },
}
