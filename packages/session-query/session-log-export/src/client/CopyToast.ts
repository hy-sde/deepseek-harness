/** Root overlay showing settled Markdown copy outcomes outside the Header. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { SessionMarkdownCopyState } from './copy-controller.ts'
import { NS } from './locales.ts'

/** Copy state and dismissal bound into the root overlay entry. */
export interface SessionMarkdownCopyToastInjected {
  sources: { sessionMarkdownCopy: ObservableSnapshot<SessionMarkdownCopyState> }
  dismiss: () => void
}

/** Props of the root overlay copy notice. */
export type SessionMarkdownCopyToastProps =
  ComposedProps<'shell.overlay', string, never, undefined, SessionMarkdownCopyToastInjected, never, typeof NS>

const CopyStateRead = atomRead('session-log-download/copy', (state: SessionMarkdownCopyState) => state)

/**
 * Show the settled copy outcome outside the Session Header and menu lifetime.
 * The notice's sequence key restarts an independent toast lifetime.
 */
export const SessionMarkdownCopyToast = Html.component({
  name: 'SessionMarkdownCopyToast',
  props: componentProps<SessionMarkdownCopyToastProps>(),
  model: Schema.Null,
  message: Schema.Literal('Done'),
  reads: { copy: { owner: CopyStateRead, select: (_model, props) => props.sources.sessionMarkdownCopy } },
}).make({
  init: () => null,
  update: ($) => {
    $.props.dismiss()
    return $.model
  },
  view: (h) => {
    const notice = h.reads.copy.notice
    if (notice === null) return h.span.attr('hidden', '')
    const key = String(notice.seq)
    const failureKey = notice.kind === 'preparationFailed' ? 'toast.preparationFailed' : 'toast.clipboardFailed'
    return notice.kind === 'success'
      ? Toast(h, {
        key,
        props: { text: h.props.t('toast.copied'), tone: 'success' },
        onEmit: { Done: () => 'Done' as const },
      })
      : Toast(h, {
        key,
        props: {
          text: h.props.t(failureKey),
        },
        slots: { icon: IconWarningOutlineRegular(h, { props: {} }) },
        onEmit: { Done: () => 'Done' as const },
      })
  },
})
