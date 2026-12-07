/**
 * The frame-wide `shell.overlay` host for quota notices. It holds the one live
 * notice for the whole app, so leaving the Chat panel does not drop it.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { IconWarningOutlineRegular, Toast, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { QuotaNoticeHostProps, QuotaNoticeOwnerProps, QuotaNoticeState } from '../contract/slots.ts'

const NoticeRead = atomRead('chat/quota/notice', (value: QuotaNoticeState | null) => value)

/** Props of the quota notice host. */
export type QuotaNoticeHostViewProps = QuotaNoticeHostProps

/** Render the live notice, or nothing while none is published. */
export const QuotaNoticeHost = Html.component({
  name: 'QuotaNoticeHost',
  props: componentProps<QuotaNoticeHostViewProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: { notice: { owner: NoticeRead, select: (_model, props) => props.sources.notice } },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const notice = h.reads.notice
    if (notice === null) return h.span.attr('hidden', '')
    const owner: QuotaNoticeOwnerProps = {
      code: notice.code,
      message: h.props.t('message.failure.quota'),
      dismiss: h.props.dismissNotice,
      keepOpen: h.props.keepNoticeOpen,
    }
    return h.span.key(`quota-notice-${String(notice.seq)}`).style({ display: 'contents' }).children(
      h.props.renderSlotChain(h, 'shell.quota-notice', owner, {
        fallback: Toast(h, {
          key: 'quota-toast',
          props: { text: owner.message },
          slots: { icon: IconWarningOutlineRegular(h, { props: { size: 18 } }) },
          onEmit: { Done: () => { h.props.dismissNotice() } },
        }),
      }),
    )
  },
})
