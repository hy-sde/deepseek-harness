// Shared assembly for the read-family toolview rows (`read`, `read_image`).
import type { View } from '@effect/ui'
import type { Scope } from 'effect'
import type { Html } from '@effect/ui/html'
import { IconBrowseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ToolFileInjected } from '../file-menu.ts'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolCallViewProps } from '../../contract/slots.ts'
import { toolRowModel } from '../models/tool-call-model.ts'
import { ToolRow, type ToolRowProps } from '../components/ToolRow.ts'

/** Full row props of a read-family toolview: the runtime share plus its locale seat. */
export type ReadFamilyRowProps = ToolCallViewProps & ToolFileInjected & { t: ToolRowProps['t'] }

/** read_image row props: the runtime share, the declared image child slot, and the locale seat. */
export type ReadImageRowProps = ReadFamilyRowProps & PropsRenderSlots<'tool.call.images'>

/** The card material one read-family row contributes. */
export type ReadFamilyCard = Pick<ToolRowProps, 'read' | 'image' | 'renderSlot' | 'loadImage' | 'filePathLine'>

/**
 * Compose a read-family row: the shared chrome and model-derived fields, plus
 * the caller's card material.
 * @param h - the toolview's HTML helper.
 * @param props - the toolview runtime share and locale seat.
 * @param card - the card props this row owns.
 * @returns the assembled ToolRow.
 */
export function readFamilyRow<Msg>(h: Html.H<Msg>, props: ReadFamilyRowProps, card: ReadFamilyCard): View.Child<Msg, Scope.Scope> {
  const { toolName, block, cwd, home, openFile, resolveFilePath, sessionId, inspect, contextMenuPart, t } = props
  const model = toolRowModel(toolName, block, cwd, home)
  const path = model.filePath
  const fileContextMenuPart = (() => {
    if (path === undefined) return undefined
    const line = card.filePathLine === undefined ? {} : { line: card.filePathLine }
    return (contextMenuPart as NonNullable<typeof contextMenuPart>)({
      kind: 'file',
      value: {
        sessionId,
        path: resolveFilePath(path),
        ...line,
      },
    })
  })()
  return ToolRow(h, {
    props: {
      t,
      variant: model.variant,
      toolName,
      icon: IconBrowseOutlineRegular(h, { props: { size: 14 } }),
      title: t(model.titleKey),
      summary: model.summary,
      fileContextMenuPart,
      bodyRaw: null,
      output: model.output,
      errorSummary: model.errorSummary,
      ...card,
      state: model.state,
      filePath: model.filePath,
      onOpenFile: openFile,
      inspect,
    },
  })
}
