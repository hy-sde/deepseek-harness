/** Composer adapter for one pending tool-approval waterfall. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { ApprovalInjected, PendingApproval } from './contract/slots.ts'

/**
 * Render the shared card using the tool approval's one-shot decision policy.
 * @param h - the owning view helper.
 * @returns the approval composer takeover.
 */
export const ApprovalPanel = Html.component({
  name: 'ApprovalPanel',
  props: componentProps<ComposedProps<
    'conversation.composer', string, never, undefined, ApprovalInjected, PendingApproval, 'approval'
  >>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const approval = h.props.matched
    const reason = approval.displayReason === undefined
      ? approval.reason
      : h.props.resolveReason(approval.displayReason)
    return h.props.renderFactorySlot(h, 'conversation.approval.card', {
      requestKey: approval.key,
      title: reason ?? h.props.t('escalation', { toolName: approval.toolName }),
      ...(approval.callId === undefined ? {} : { callId: approval.callId }),
      canAnswer: () => approval.answerable,
      onAllow: () => approval.answer('allowed-once'),
      onReject: () => approval.answer('rejected'),
    }, { key: approval.key })
  },
})
