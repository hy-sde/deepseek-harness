/** Rename dialog shared by Session menus, shortcuts, and title double-clicks. */
import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Button, Modal, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  SessionRenameDialogInjected, SessionRenameDialogProps, SessionRenameTarget,
} from '../contract/slots.ts'
import css from '../rows/WorkspaceBrowser.module.css'

const requestRead = atomRead('SessionRename.request', (value: SessionRenameTarget | null) => value)

/** Local draft and settlement state of one request. */
interface RenameFormModel {
  readonly draft: string
  readonly renaming: boolean
  readonly error: string | null
}

const Message = UiSchema.TaggedEnum({
  Draft: { value: Schema.String },
  Confirm: {},
  Settled: {},
  Failed: { message: Schema.String },
  Close: {},
})

/** Fields one request's form receives. */
interface RenameFormProps {
  readonly request: SessionRenameTarget
  readonly renameSession: SessionRenameDialogInjected['renameSession']
  readonly onSettle: () => void
  readonly t: SessionRenameDialogProps['t']
}

const runAction = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

const Rename = Command.make('SessionRenameDialog.rename', {
  args: {
    request: componentProps<SessionRenameTarget>(),
    title: Schema.String,
    renameSession: componentProps<SessionRenameDialogInjected['renameSession']>(),
  },
}, ({ request, title, renameSession }) => Effect.match(Effect.tryPromise({ try: () => renameSession(request.sessionId, title),
  catch: error => error }), {
  onFailure: (error): typeof Message.Type => Message.Failed({ message: String(error instanceof Error ? error.message : error) }),
  onSuccess: () => Message.Settled(),
}))

const RenameForm = Html.component({
  name: 'SessionRenameForm',
  props: componentProps<RenameFormProps>(),
  model: componentProps<RenameFormModel>(),
  message: Message,
}).make({
  init: ($): RenameFormModel => ({ draft: $.props.request.currentTitle, renaming: false, error: null }),
  update: ($, message) => {
    const model = $.model
    switch (message._tag) {
      case 'Draft': return { ...model, draft: message.value, error: null }
      case 'Confirm': {
        const trimmed = model.draft.trim()
        if (model.renaming || trimmed === '') return model
        return $.set({ ...model, renaming: true, error: null })
          .run(Rename.make({ request: $.props.request, title: trimmed, renameSession: $.props.renameSession }))
      }
      case 'Settled': return $.set({ ...model, renaming: false })
        .run(runAction('SessionRenameDialog.settle', $.props.onSettle))
      case 'Failed': return { ...model, renaming: false, error: message.message }
      case 'Close': return model.renaming ? model : $.set({ ...model, error: null })
        .run(runAction('SessionRenameDialog.close', $.props.onSettle))
    }
  },
  view: (h, model) => {
    const { t } = h.props
    const blocked = model.renaming || model.draft.trim() === ''
    return Modal(h, {
      props: { open: true, title: t('rename.session.title'), closeLabel: t('close') },
      onEmit: { RequestedClose: () => Message.Close() },
      slots: {
        body: h.span.style({ display: 'contents' }).children(
          h.input.class(css.renameInput)
            .attr('aria-label', t('field.sessionName'))
            .attr('data-modal-autofocus', '')
            .prop('disabled', model.renaming)
            .value(model.draft)
            .on('input', ({ value }) => Message.Draft({ value }))
            .on('keydown', ({ key, composing }) => key === 'Enter' && !composing ? Message.Confirm() : undefined),
          model.error !== null ? h.div.class(css.renameError).attr('role', 'alert').children(model.error) : null,
        ),
        footer: h.span.style({ display: 'contents' }).children(
          Button(h, { variant: 'outline' }).prop('disabled', model.renaming)
            .on('click', () => Message.Close()).children(t('cancel')),
          Button(h, { variant: 'primary' }).prop('disabled', blocked)
            .on('click', () => Message.Confirm()).children(t('rename')),
        ),
      },
    })
  },
})

/**
 * The `shell.overlay` entry: nothing while no rename is requested, otherwise
 * one dialog per request (keyed by the Session, so a new request starts a
 * fresh draft). Sessions have no client-side name-conflict rule (the host
 * normalizes), and unlike Workspace rename an unchanged title is NOT
 * blocked. An unnamed Session starts with an empty draft and requires a name.
 */
export const SessionRenameDialog = Html.component({
  name: 'SessionRenameDialog',
  props: componentProps<SessionRenameDialogProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { request: { owner: requestRead, select: (_model, props) => props.sources.renameRequest } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const request = h.reads.request
    if (request === null) return h.span.attr('hidden', '')
    return RenameForm(h, {
      key: request.sessionId,
      props: {
        request, renameSession: h.props.renameSession, onSettle: h.props.settleSessionRename, t: h.props.t,
      },
    })
  },
})
