/** Root/subcall Tool composition with one keyed atomic dispatch path. */
import { Schema } from 'effect'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallOwnerProps, ToolCallPhaseProps, ToolTreeProps } from '../contract/slots.ts'
import { toolRowModel } from './models/tool-call-model.ts'
import { GenericToolCard } from './toolviews/GenericToolCard.ts'
import css from './ToolCallTree.module.css'

/** Resolve one call's stage currency. */
function toolCallPhase(block: ToolCallBlock): ToolCallPhaseProps {
  if ('kind' in block) return { phase: 'result', block }
  return block.phase === 'preparing' ? { phase: 'preparing', block } : { phase: 'start', block }
}

/** Resolve a Tool call's wire name from its current stage. */
function callName(call: ToolCallPhaseProps): string {
  return call.phase === 'result' ? call.block.call?.name ?? '' : call.block.name
}

const HomeRead = atomRead('ui-tool/host-home', (info: { readonly home?: string | undefined }) => info.home)

/**
 * Render one root Tool call and its recursive children through the same
 * atomic keyed dispatch.
 * @returns the Tool call tree.
 */
export const ToolCallTree = Html.component({
  name: 'ToolCallTree',
  props: componentProps<ToolTreeProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { home: { owner: HomeRead, select: (_model, props) => props.sources.hostInfo } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const home = h.reads.home
    const fileTrigger = (path: string) => (props.contextMenuPart as NonNullable<typeof props.contextMenuPart>)({
      kind: 'file',
      value: { sessionId: props.sessionId, path: props.resolveFilePath(path) },
    })
    /**
     * Build one call row and its nested subcalls.
     * @param block - the call at its current stage.
     * @returns the call row.
     */
    const call = (block: ToolCallBlock): View.Content<never, unknown> => {
      const phase = toolCallPhase(block)
      const toolName = callName(phase)
      const owner: ToolCallOwnerProps = {
        callId: phase.block.callId,
        toolName,
        ...phase,
        openFile: props.openFile,
        cwd: props.cwd,
        home,
        loadImage: props.loadImage,
        inspect: props.inspectCall === undefined ? undefined : () => { props.inspectCall?.(phase.block.callId) },
      }
      const fallback = GenericToolCard(h, {
        ...owner,
        t: props.t,
        getFileTriggerProps: fileTrigger,
      })
      const denied = phase.phase === 'result' && toolRowModel(toolName, phase.block).autoReviewDenial !== null
      const row: View.Content<never, unknown> = h.div
        .class(css.callRow)
        .attr('data-chat-anchor-key', `call:${String(phase.block.callId)}`)
        .attr('data-chat-call-id', phase.block.callId)
        .children(
          denied
            ? fallback
            : props.renderSlot(h, 'tool.call.toolview', owner, { entryKey: toolName, fallback: fallback as never }),
          phase.phase !== 'preparing' && phase.block.subCalls.length > 0
            ? h.div.class(css.subCalls).attr('data-subcalls', '').children(
              phase.block.subCalls.map(child => h.span.key(child.callId).attr('style', 'display: contents').children(call(child))),
            )
            : undefined,
        )
      return row
    }
    return call(props.node.data.root)
  },
})
