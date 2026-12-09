/**
 * The notice surface a connector account reports through: an outcome raised while the browser is anywhere in the
 * app, shown as a toast and dismissed by the person who reads it.
 */
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConnectorAccountFace, ConnectorAccountsState } from './types.ts'
import type { NS } from './locales.ts'

type FaceProps = ComposedProps<'shell.overlay', string, never, undefined, ConnectorAccountFace, never, typeof NS>

const AccountsRead = atomRead('ConnectorAccount.accounts', (state: ConnectorAccountsState) => state)

const Message = UiSchema.TaggedEnum({ Dismissed: {} })

/** The `shell.overlay` entry: account outcomes reported outside any panel's lifetime. */
export const ConnectorAccountToastEntry = Html.component({
  name: 'ConnectorAccountToastEntry',
  props: componentProps<FaceProps>(),
  model: Schema.Null,
  message: Message,
  reads: { accounts: { owner: AccountsRead, select: (_model, props) => props.sources.connectorAccounts } },
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'Dismissed') $.props.dismissNotice()
    return $.model
  },
  view: (h) => {
    const notice = h.reads.accounts.notice
    if (notice === undefined) return h.span.attr('hidden', '')
    return notice.kind === 'action-failed'
      ? Toast(h, {
        key: String(notice.seq),
        props: { text: h.props.t('notice.action-failed') },
        onEmit: { Done: () => Message.Dismissed() },
        slots: { icon: IconWarningOutlineRegular(h, { props: {} }) },
      })
      : Toast(h, {
        key: String(notice.seq),
        props: { text: h.props.resolveText(notice.text), tone: 'success' },
        onEmit: { Done: () => Message.Dismissed() },
      })
  },
})
