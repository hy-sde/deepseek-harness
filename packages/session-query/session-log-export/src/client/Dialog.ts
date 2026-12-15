/** Root overlay showing one Session export at a time in initiation order. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Button, componentProps, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { SessionLogDownloadEntry, SessionLogDownloadState } from './controller.ts'
import { NS } from './locales.ts'

/** Download state and dismissal bound into the root overlay entry. */
export interface SessionLogDownloadDialogInjected {
  sources: { sessionLogDownload: ObservableSnapshot<SessionLogDownloadState> }
  dismiss: (sessionId: SessionId) => void
}

/** Root runtime, localized copy, and injected download state and actions. */
export type SessionLogDownloadDialogProps =
  ComposedProps<'shell.overlay', string, never, undefined, SessionLogDownloadDialogInjected, never, typeof NS>

const DownloadStateRead = atomRead('session-log-download/download', (state: SessionLogDownloadState) => state)

/** The earliest open export, which is the one this root overlay displays. */
function pendingExport(bySession: SessionLogDownloadState['bySession']): [SessionId, SessionLogDownloadEntry] | undefined {
  const pending = Object.entries(bySession)
    .filter((pair): pair is [string, SessionLogDownloadEntry] => pair[1]?.open === true)
    .sort((a, b) => a[1].order - b[1].order)[0]
  return pending === undefined ? undefined : [pending[0] as SessionId, pending[1]]
}

/**
 * Show the earliest open export independently of the displayed conversation.
 * The footer and the dialog's own dismissal request both close that export.
 */
export const SessionLogDownloadDialog = Html.component({
  name: 'SessionLogDownloadDialog',
  props: componentProps<SessionLogDownloadDialogProps>(),
  model: Schema.Null,
  message: Schema.Literal('Close'),
  reads: { download: { owner: DownloadStateRead, select: (_model, props) => props.sources.sessionLogDownload } },
}).make({
  init: () => null,
  update: ($) => {
    const pending = pendingExport($.reads.download.bySession)
    if (pending !== undefined) $.props.dismiss(pending[0])
    return $.model
  },
  view: (h) => {
    const pending = pendingExport(h.reads.download.bySession)
    if (pending === undefined) return h.span.attr('hidden', '')
    const [sessionId, entry] = pending
    const { status } = entry
    const title = (() => {
      if (status === 'downloading') return h.props.t('dialog.preparingTitle')
      if (status === 'success') return h.props.t('dialog.successTitle')
      return h.props.t('dialog.errorTitle')
    })()
    const description = (() => {
      if (status === 'downloading') return h.props.t('dialog.preparingDescription')
      if (status === 'success') return h.props.t('dialog.successDescription')
      return entry.error || h.props.t('dialog.commandFailed')
    })()
    return Modal(h, {
      props: {
        open: true,
        title,
        description: `${h.props.t('dialog.session', { sessionId })} ${description}`,
        closeLabel: h.props.t('dialog.close'),
      },
      onEmit: { RequestedClose: () => 'Close' as const },
      slots: {
        footer: Button(h, { variant: 'primary' })
          .on('click', () => { h.props.dismiss(sessionId) })
          .children(h.props.t('dialog.close')),
      },
    })
  },
})
