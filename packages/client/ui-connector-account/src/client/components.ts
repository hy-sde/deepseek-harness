/**
 * The account surfaces a connector account shows: the Settings page section with the confirmation a button asks for,
 * and the notice an outcome raises anywhere in the app.
 */
import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, componentProps, IconWarningOutlineRegular, Modal, StateDot, Toast, type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, Translate } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the settings shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {
  ConnectorAccountButton, ConnectorAccountCommand, ConnectorAccountPhase,
  ConnectorOperationId,
} from '../types.ts'
import css from './ConnectorAccount.module.css'
import type { ConnectorAccountKey } from './locales.ts'
import { openAuthorizationPage } from './state.ts'
import type {
  ConnectorAccountFace, ConnectorAccountsState, ConnectorBundleAccountFace,
} from './types.ts'
import type { NS } from './locales.ts'

type FaceProps = ComposedProps<'shell.overlay', string, never, undefined, ConnectorAccountFace, never, typeof NS>
type SectionProps = ComposedProps<
  'settings.section', string, never, undefined, ConnectorBundleAccountFace, never, typeof NS
>

const TONE: Record<ConnectorAccountPhase, StateDotState> = {
  checking: 'ongoing', connecting: 'ongoing', connected: 'done', disconnected: 'idle', unavailable: 'warning',
}

const AccountsRead = atomRead('ConnectorAccount.accounts', (state: ConnectorAccountsState) => state)

const Message = UiSchema.TaggedEnum({
  Run: { key: Schema.String, kind: Schema.Literals(['start', 'cancel']), operation: Schema.optional(Schema.String) },
  Settled: { failed: Schema.Boolean },
  Ask: {
    title: Schema.String, body: Schema.String, label: Schema.String,
    kind: Schema.Literals(['start', 'cancel', 'open']), operation: Schema.optional(Schema.String),
  },
  CloseConfirm: {},
  Confirm: { key: Schema.String, label: Schema.String, kind: Schema.Literals(['start', 'cancel', 'open']), operation: Schema.optional(Schema.String) },
  Dismissed: {},
})

const RunAccount = Command.make('ConnectorAccount.run', {
  args: {
    key: Schema.String,
    kind: Schema.Literals(['start', 'cancel']),
    operation: Schema.optional(Schema.String),
    start: componentProps<ConnectorAccountFace['start']>(),
    cancel: componentProps<ConnectorAccountFace['cancel']>(),
    follow: componentProps<ConnectorAccountFace['follow']>(),
  },
}, ({ key, kind, operation, start, cancel, follow }) => Effect.match(Effect.tryPromise(async () => {
  if (kind === 'start') {
    const result = await start(key, operation ?? '')
    if (result.ok) follow(key, result.value)
    return result.ok
  }
  if (operation === undefined) return false
  return (await cancel(key, operation as ConnectorOperationId)).ok
}), {
  onFailure: (): typeof Message.Type => Message.Settled({ failed: true }),
  onSuccess: accepted => Message.Settled({ failed: !accepted }),
}))

/** Ask before an action that changes the account outside DSH; the dialog closes before it confirms. */
function Confirm(h: Html.H<typeof Message.Type>, props: {
  readonly t: Translate<ConnectorAccountKey>
  readonly title: string
  readonly body: string
  readonly label: string
  readonly disabled: boolean
  readonly onClose: () => typeof Message.Type
  readonly onConfirm: () => typeof Message.Type
}) {
  return Modal(h, {
    props: { open: true, title: props.title, closeLabel: props.t('close') },
    onEmit: { RequestedClose: props.onClose },
    slots: {
      body: h.p.children(props.body),
      footer: [
        Button(h, { variant: 'ghost' }).attr('type', 'button').on('click', props.onClose()).children(props.t('action.cancel')),
        Button(h, { variant: 'primary' }).attr('type', 'button').attr('data-modal-autofocus', '')
          .prop('disabled', props.disabled).on('click', props.onConfirm()).children(props.label),
      ],
    },
  })
}

/** The `settings.section` entry: one account's section on its Settings page. */
export const ConnectorAccountSectionEntry = Html.component({
  name: 'ConnectorAccountSectionEntry',
  props: componentProps<SectionProps>(),
  model: componentProps<{ busy: boolean; confirming: ConnectorAccountButton | undefined }>(),
  message: Message,
  reads: { accounts: { owner: AccountsRead, select: (_model, props) => props.sources.connectorAccounts } },
}).make({
  init: () => ({ busy: false, confirming: undefined }),
  update: ($, message) => {
    if (message._tag === 'Run') {
      if ($.model.busy) return $.model
      return $.set({ ...$.model, busy: true })
        .run(RunAccount.make({
          key: message.key, kind: message.kind, operation: message.operation,
          start: $.props.start, cancel: $.props.cancel, follow: $.props.follow,
        }))
    }
    if (message._tag === 'Settled') {
      if (message.failed) $.props.failed()
      return $.set({ ...$.model, busy: false })
    }
    if (message._tag === 'Ask') {
      return $.set({ ...$.model, confirming: {
        label: { en: message.label },
        confirm: { title: { en: message.title }, body: { en: message.body }, label: { en: message.label } },
        command: commandOf(message),
      } })
    }
    if (message._tag === 'Confirm') {
      return $.set({ ...$.model, confirming: undefined, busy: true })
        .run(RunAccount.make({
          key: message.key, kind: message.kind as 'start' | 'cancel', operation: message.operation,
          start: $.props.start, cancel: $.props.cancel, follow: $.props.follow,
        }))
    }
    return $.set({ ...$.model, confirming: undefined })
  },
  view: (h, model) => {
    const entry = h.reads.accounts.accounts.get(h.props.account)
    if (entry === undefined) return h.span.attr('hidden', '')
    const { display } = entry
    const disabled = model.busy || !h.reads.accounts.linked
    const labelOf = (item: ConnectorAccountButton) => h.props.resolveText(item.label)
    const button = (item: ConnectorAccountButton) => Button(h, {
      variant: item.variant ?? 'outline', size: 'sm',
    }).attr('type', 'button').prop('disabled', disabled)
      .on('click', () => {
        if (model.busy) return undefined
        if (item.confirm !== undefined) return Message.Ask({
          title: h.props.resolveText(item.confirm.title), body: h.props.resolveText(item.confirm.body),
          label: h.props.resolveText(item.confirm.label),
          kind: item.command.kind, ...'operation' in item.command && item.command.kind === 'start' ? { operation: item.command.operation } : {},
        })
        if (item.command.kind === 'open') { openAuthorizationPage(entry.operation?.authorizationUrl); return undefined }
        return Message.Run({
          key: entry.key, kind: item.command.kind,
          operation: item.command.kind === 'cancel' ? entry.operation?.id : item.command.operation,
        })
      })
      .children(labelOf(item))
    const details = display.failure?.details ?? []
    const failureDetails = details.length === 0 ? null : ` ${h.props.t('failure.details', { details: details.join(' · ') })}`
    const confirm = model.confirming?.confirm
    return h.div.class(css.section).attr('data-connector-account', display.phase)
      .attr('data-connector-account-key', entry.key).children(
        h.h4.class(css.title).children(h.props.resolveText(entry.copy.title)),
        h.div.class(css.status).children(
          StateDot(h, { props: { state: TONE[display.phase] } }),
          h.span.class(css.label).children(h.props.resolveText(display.status)),
          h.div.class(css.actions).children(display.buttons.map(item => h.span.key(labelOf(item)).children(button(item)))),
        ),
        display.detail === undefined ? null : h.p.class(css.detail).children(h.props.resolveText(display.detail)),
        display.notes.map(note => h.div.key(h.props.resolveText(note.text)).class(css.status).children(
          h.span.class(css.detail).children(h.props.resolveText(note.text)),
          note.button === undefined ? null : h.div.class(css.actions).children(button(note.button)),
        )),
        display.failure === undefined ? null : h.p.class(css.failure).attr('role', 'alert').children(
          h.props.resolveText(display.failure.text),
          failureDetails,
        ),
        h.p.class(css.hint).children(h.props.resolveText(entry.copy.hint)),
        model.confirming === undefined || confirm === undefined ? h.span.attr('hidden', '') : Confirm(h, {
          t: h.props.t,
          title: h.props.resolveText(confirm.title),
          body: h.props.resolveText(confirm.body),
          label: h.props.resolveText(confirm.label),
          disabled,
          onClose: () => Message.CloseConfirm(),
          onConfirm: () => {
            const confirming = model.confirming
            if (confirming === undefined) return Message.CloseConfirm()
            let operation: string | undefined
            if (confirming.command.kind === 'cancel') operation = entry.operation?.id
            else if (confirming.command.kind === 'start') operation = confirming.command.operation
            return Message.Confirm({
              key: entry.key, label: labelOf(confirming), kind: confirming.command.kind,
              operation,
            })
          },
        }),
      )
  },
})

/** Translate a label choice back into a command (all its runtime fields already validated by the registrant). */
function commandOf(message: typeof Message.Type & { _tag: 'Ask' }): ConnectorAccountCommand {
  if (message.kind === 'open') return { kind: 'open' }
  if (message.kind === 'cancel') return { kind: 'cancel' }
  return { kind: 'start', operation: message.operation ?? '' }
}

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
