/**
 * The account surfaces the Plugins page shows for registered connector accounts: a bundle's section with the
 * confirmation a button asks for, the title tag, the activation prompt, and the notice.
 */
import { Command, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, componentProps, IconWarningOutlineRegular, Modal, StateDot, Tag, Toast,
  type StateDotState, type TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {
  ConnectorAccountButton, ConnectorAccountCommand, ConnectorAccountEntry, ConnectorAccountPhase,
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
type BundleFaceProps = ComposedProps<
  'plugins.bundle.config', string, never, undefined, ConnectorBundleAccountFace, never, typeof NS
>

const TONE: Record<ConnectorAccountPhase, StateDotState> = {
  checking: 'ongoing', connecting: 'ongoing', connected: 'done', disconnected: 'idle', unavailable: 'warning',
}

const BADGE_TONE: Record<ConnectorAccountPhase, TagTone> = {
  checking: 'outline', connecting: 'info', connected: 'success', disconnected: 'outline', unavailable: 'warning',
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

/** The `plugins.bundle.config` entry: the account section on its bundle's page. */
export const ConnectorAccountSectionEntry = Html.component({
  name: 'ConnectorAccountSectionEntry',
  props: componentProps<BundleFaceProps>(),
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
          details.length === 0 ? null : ` ${h.props.t('failure.details', { details: details.join(' · ') })}`,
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
            return Message.Confirm({
              key: entry.key, label: labelOf(confirming), kind: confirming.command.kind,
              operation: confirming.command.kind === 'cancel'
                ? entry.operation?.id
                : confirming.command.kind === 'start' ? confirming.command.operation : undefined,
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

function accountOf(state: ConnectorAccountsState, packageName: string): ConnectorAccountEntry | undefined {
  for (const entry of state.accounts.values()) if (entry.packageName === packageName) return entry
  return undefined
}

/** The `plugins.detail.badge` entry shared by every bundle that owns an account. */
export const ConnectorAccountBadgeEntry = Html.component({
  name: 'ConnectorAccountBadgeEntry',
  props: componentProps<ComposedProps<'plugins.detail.badge', string, never, undefined, ConnectorAccountFace, never, typeof NS>>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { accounts: { owner: AccountsRead, select: (_model, props) => props.sources.connectorAccounts } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const packageName = h.props.subject.kind === 'item' || !h.props.subject.pkg.enabled ? undefined : h.props.subject.pkg.name
    const entry = packageName === undefined ? undefined : accountOf(h.reads.accounts, packageName)
    const badge = entry?.display.badge
    if (entry === undefined || badge === undefined) return h.span.attr('hidden', '')
    return Tag(h, { tone: BADGE_TONE[entry.display.phase] }).children(h.props.resolveText(badge))
  },
})

const ActivationRead = atomRead('ConnectorAccount.activation', (state: ConnectorAccountsState) => state)

/** The `plugins.bundle.activation` entry: guidance after the bundle is switched on while disconnected. */
export const ConnectorAccountActivationEntry = Html.component({
  name: 'ConnectorAccountActivationEntry',
  props: componentProps<ComposedProps<
    'plugins.bundle.activation', string, never, undefined, ConnectorBundleAccountFace, never, typeof NS
  >>(),
  model: componentProps<{ busy: boolean }>(),
  message: Message,
  reads: { accounts: { owner: ActivationRead, select: (_model, props) => props.sources.connectorAccounts } },
}).make({
  init: () => ({ busy: false }),
  update: ($, message) => {
    if (message._tag === 'Dismissed') { $.props.onDismiss(); return $.model }
    if (message._tag === 'Run') {
      if ($.model.busy) return $.model
      return $.set({ busy: true }).run(RunAccount.make({
        key: message.key, kind: message.kind, operation: message.operation,
        start: $.props.start, cancel: $.props.cancel, follow: $.props.follow,
      }))
    }
    if (message._tag === 'Settled') { if (message.failed) $.props.failed(); return $.set({ busy: false }) }
    return $.model
  },
  view: (h, model) => {
    const entry = h.reads.accounts.accounts.get(h.props.account)
    const phase = entry?.display.phase
    if (entry === undefined) return h.span.attr('hidden', '')
    const { activation } = entry.copy
    const { connect } = entry.display
    const onConnect = () => {
      h.props.onOpenDetails()
      if (connect === undefined) return undefined
      return Message.Run({ key: entry.key, kind: 'start', operation: connect.operation })
    }
    return h.span.style({ display: 'contents' }).onMount(WatchSettled({ phase: phase ?? 'unavailable' })).children(Modal(h, {
      props: {
        open: phase === 'disconnected', title: h.props.resolveText(activation.title), closeLabel: h.props.t('close'),
      },
      onEmit: { RequestedClose: () => Message.Dismissed() },
      slots: {
        body: h.p.children(h.props.resolveText(activation.body)),
        footer: [
          Button(h, { variant: 'ghost' }).attr('type', 'button').on('click', Message.Dismissed()).children(h.props.t('activation.later')),
          Button(h, { variant: 'primary' }).attr('type', 'button').attr('data-modal-autofocus', '')
            .prop('disabled', !h.reads.accounts.linked || model.busy)
            .on('click', onConnect).children(h.props.resolveText(activation.connect)),
        ],
      },
    }))
  },
})

const WatchSettled = Mount.makeStream('ConnectorAccountActivation.settledPhase', {
  args: Schema.Struct({ phase: Schema.String }),
}, (_node, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
  let previous = initial.phase
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const settled = next.phase === 'connected' || next.phase === 'unavailable'
    if (settled && previous !== next.phase) Queue.offerUnsafe(queue, Message.Dismissed())
    previous = next.phase
  }))
})))

/** The `shell.overlay` entry: account outcomes reported outside the Plugins panel's lifetime. */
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
