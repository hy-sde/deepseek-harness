/** Generic tool card derived from one call stage and its recorded result. */
import type { View } from '@effect/ui'
import type { Scope } from 'effect'
import type { Html } from '@effect/ui/html'
import type { ContextMenuPart } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import {
  IconApiOutlineRegular, IconBrowseOutlineRegular, IconCodeOutlineRegular, IconEditOutlineRegular, IconSearchOutlineRegular,
  IconSparkleRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ToolCallOwnerProps, ToolTreeProps } from '../../contract/slots.ts'
import { readCardModel } from '../models/read-card-model.ts'
import { diffCardModel } from '../models/diff-card-model.ts'
import { searchCardModel } from '../models/search-card-model.ts'
import { terminalCardModel, terminalFailed } from '../models/terminal-card-model.ts'
import { webCardModel } from '../models/web-card-model.ts'
import { toolRowModel, type ToolRowVariant } from '../models/tool-call-model.ts'
import { localizeAutoReviewDenial } from '../models/auto-review-denial.ts'
import { ToolRow } from '../components/ToolRow.ts'

/** Variant leading glyph, drawn at 14 inside the shared leading box. */
function variantIcon<Msg>(h: Html.H<Msg>, variant: ToolRowVariant) {
  switch (variant) {
    case 'search': return IconSearchOutlineRegular(h, { props: { size: 14 } })
    case 'read': return IconBrowseOutlineRegular(h, { props: { size: 14 } })
    case 'bash': return IconApiOutlineRegular(h, { props: { size: 14 } })
    case 'write':
    case 'edit': return IconEditOutlineRegular(h, { props: { size: 14 } })
    case 'code': return IconCodeOutlineRegular(h, { props: { size: 14 } })
    case 'others': return IconSparkleRegular(h, { props: { size: 14 } })
  }
}

/** Card props: the owner payload plus the render site's locale seat and file gestures. */
export type GenericToolCardProps = ToolCallOwnerProps & {
  t: ToolTreeProps['t']
  getFileTriggerProps: (path: string) => ContextMenuPart
}

/**
 * Render the stage-appropriate generic card for a tool call without a dedicated view.
 * @param h - the tree's HTML helper.
 * @param props - current tool stage, locale, and file gestures.
 * @returns its preparation or dispatched card.
 */
export function GenericToolCard<Msg>(h: Html.H<Msg>, props: GenericToolCardProps): View.Child<Msg, Scope.Scope> {
  const { toolName, block, cwd, home, openFile, getFileTriggerProps, inspect, t } = props
  const model = toolRowModel(toolName, block, cwd, home, (image) => {
    if (typeof image !== 'object' || image === null || Array.isArray(image)) return undefined
    if (!('attachmentId' in image) || typeof image.attachmentId !== 'string' || image.attachmentId === '') return undefined
    const { attachmentId } = image
    const name = 'name' in image ? image.name : undefined
    const width = 'width' in image ? image.width : undefined
    const height = 'height' in image ? image.height : undefined
    const bytes = 'bytes' in image ? image.bytes : undefined
    if (
      name !== undefined && typeof name !== 'string'
      || ![width, height, bytes].every(value => typeof value === 'number' && Number.isInteger(value) && value > 0)) return undefined
    return `${name ?? attachmentId} (${t('row.imageSize', { width, height, bytes })})`
  })
  const autoReview = model.autoReviewDenial === null ? null : localizeAutoReviewDenial(model.autoReviewDenial, t)
  const terminal = terminalCardModel(block, cwd)
  const read = readCardModel(block, cwd, home)
  const diff = diffCardModel(block)
  const search = searchCardModel(block)
  const web = webCardModel(block)
  const state = model.state === 'ok' && terminal !== null && terminalFailed(terminal) ? 'error' : model.state
  const singleFile = model.filePath !== undefined
  return ToolRow(h, {
    props: {
      t,
      variant: model.variant,
      toolName,
      icon: variantIcon(h, model.variant),
      title: t(model.titleKey),
      summary: model.summary,
      fileContextMenuPart: model.filePath === undefined ? undefined : getFileTriggerProps(model.filePath),
      // Single-file tools never expose an args body — the path link is the only
      // args interaction. A card expands under the path link.
      bodyRaw: singleFile || autoReview !== null ? null : model.bodyRaw,
      output: autoReview?.output ?? model.output,
      errorSummary: autoReview?.summary ?? model.errorSummary,
      terminal,
      diff,
      read,
      search,
      web,
      state,
      filePath: model.filePath,
      onOpenFile: singleFile ? openFile : undefined,
      inspect,
    },
  })
}
