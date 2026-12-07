/** The existing overlay dispatches the latest Workspace notice to its keyed presentation. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { RowToastProps, RowToastState } from '../contract/slots.ts'
import type {} from '../contract/toast.ts'

const toastRead = atomRead('WorkspaceRowToast.toast', (value: RowToastState | null) => value)

/**
 * Dispatch the current notice without interpreting its business payload.
 * @returns The selected notice presentation, or nothing.
 */
export const RowActionToast = Html.component({
  name: 'WorkspaceRowActionToast',
  props: componentProps<RowToastProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { toast: { owner: toastRead, select: (_model, props) => props.sources.toast } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const notice = h.reads.toast
    if (notice === null) return h.span.attr('hidden', '')
    return h.props.renderSlot(h, 'workspace.toast', { ...notice, dismissToast: h.props.dismissToast }, {
      entryKey: notice.kind,
    })
  },
})
