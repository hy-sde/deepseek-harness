/** Workspace rename and removal dialogs, keyed by their captured request. */
import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Button, Modal, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { WorkspaceActionRequest } from '../contract/slots.ts'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import css from './WorkspaceBrowser.module.css'

/** Fields the captured request, current list, mutations, and copy provide. */
export interface WorkspaceDialogsProps {
  readonly request: WorkspaceActionRequest
  readonly workspaces: readonly WorkspaceView[]
  readonly renameWorkspace: (workspaceId: WorkspaceId, title: string) => Promise<void>
  readonly deleteWorkspace: (workspaceId: WorkspaceId) => Promise<void>
  readonly settleWorkspaceAction: () => void
  readonly t: PropsLocale<'workspace'>['t']
}

/** Local draft and settlement state of the open dialog. */
interface DialogsModel {
  readonly draft: string
  readonly renaming: boolean
  readonly renameError: string | null
  readonly deleting: boolean
  readonly deleteCommittedId: WorkspaceId | null
  readonly deleteError: string | null
}

const Message = UiSchema.TaggedEnum({
  Draft: { value: Schema.String },
  ConfirmRename: {},
  RenameSettled: {},
  RenameFailed: { message: Schema.String },
  CloseRename: {},
  ConfirmDelete: {},
  DeleteCommitted: { workspaceId: Schema.String },
  DeleteSettled: {},
  DeleteFailed: { message: Schema.String },
  CloseDelete: {},
})

const runAction = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

const Rename = Command.make('WorkspaceDialogs.rename', {
  args: {
    request: componentProps<WorkspaceActionRequest>(),
    title: Schema.String,
    renameWorkspace: componentProps<(workspaceId: WorkspaceId, title: string) => Promise<void>>(),
  },
}, ({ request, title, renameWorkspace }) => Effect.match(Effect.tryPromise({ try: () => renameWorkspace(request.workspaceId, title),
  catch: error => error }), {
  onFailure: (error): typeof Message.Type => Message.RenameFailed({ message: String(error instanceof Error ? error.message : error) }),
  onSuccess: () => Message.RenameSettled(),
}))

const Delete = Command.make('WorkspaceDialogs.delete', {
  args: {
    request: componentProps<WorkspaceActionRequest>(),
    deleteWorkspace: componentProps<(workspaceId: WorkspaceId) => Promise<void>>(),
  },
}, ({ request, deleteWorkspace }) => Effect.match(Effect.tryPromise({ try: () => deleteWorkspace(request.workspaceId),
  catch: error => error }), {
  onFailure: (error): typeof Message.Type => Message.DeleteFailed({ message: String(error instanceof Error ? error.message : error) }),
  onSuccess: () => Message.DeleteCommitted({ workspaceId: request.workspaceId }),
}))

/** Select the rename draft on focus, as the dialog's autofocus target. */
const SelectOnFocus = Mount.make('WorkspaceDialogs.SelectOnFocus', {}, (node: HTMLInputElement) => Effect.sync(() => {
  const select = () => { node.select() }
  node.addEventListener('focus', select)
  return Effect.sync(() => { node.removeEventListener('focus', select) })
}).pipe(Effect.andThen(Effect.never)) as never)

/** Settle a deletion once the rendered Workspace list no longer contains the committed id. */
const SettleGone = Mount.make('WorkspaceDialogs.SettleGone', {
  args: { missing: Schema.Boolean, settle: componentProps<() => void>() },
}, (_node, initial, changes) => Effect.scoped(Effect.gen(function*() {
  let current = initial
  if (current.missing) current.settle()
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const settled = next.missing && !current.missing
    current = next
    if (settled) next.settle()
  }))
  return Component.noop
})))

/** The rename message an Enter key submits, ignoring Enter while an input method composes. */
function submitRename(key: string, composing: boolean): { readonly _tag: 'ConfirmRename' } | undefined {
  return key === 'Enter' && !composing ? { _tag: 'ConfirmRename' } : undefined
}

/**
 * The active Workspace dialog: rename or delete, keyed by the request.
 * @param props - captured request, current Workspace list, existing mutations, and copy.
 * @returns the open dialog.
 */
export const WorkspaceDialogs = Html.component({
  name: 'WorkspaceDialogs',
  props: componentProps<WorkspaceDialogsProps>(),
  model: componentProps<DialogsModel>(),
  message: Message,
}).make({
  init: ($): DialogsModel => ({
    draft: $.props.request.displayTitle,
    renaming: false,
    renameError: null,
    deleting: false,
    deleteCommittedId: null,
    deleteError: null,
  }),
  update: ($, message) => {
    const props = $.props
    const model = $.model
    switch (message._tag) {
      case 'Draft': return { ...model, draft: message.value, renameError: null }
      case 'ConfirmRename': {
        const target = props.request.action === 'rename' ? props.request : null
        const trimmed = model.draft.trim()
        const duplicate = target !== null && trimmed !== '' && props.workspaces.some(workspace =>
          workspace.workspaceId !== target.workspaceId && workspace.title === trimmed)
        if (target === null || model.renaming || trimmed === '' || trimmed === target.storedTitle || duplicate) return model
        return $.set({ ...model, renaming: true, renameError: null })
          .run(Rename.make({ request: target, title: trimmed, renameWorkspace: props.renameWorkspace }))
      }
      case 'RenameSettled': return $.set({ ...model, renaming: false })
        .run(runAction('WorkspaceDialogs.settleRename', props.settleWorkspaceAction))
      case 'RenameFailed': return { ...model, renaming: false, renameError: message.message }
      case 'CloseRename': return model.renaming ? model : $.set({ ...model, renameError: null })
        .run(runAction('WorkspaceDialogs.closeRename', props.settleWorkspaceAction))
      case 'ConfirmDelete':
        if (model.deleting || props.request.action !== 'delete') return model
        return $.set({ ...model, deleting: true, deleteCommittedId: null, deleteError: null })
          .run(Delete.make({ request: props.request, deleteWorkspace: props.deleteWorkspace }))
      case 'DeleteCommitted': return { ...model, deleteCommittedId: message.workspaceId as WorkspaceId }
      case 'DeleteSettled': return $.set({ ...model, deleting: false, deleteCommittedId: null })
        .run(runAction('WorkspaceDialogs.settleDelete', props.settleWorkspaceAction))
      case 'DeleteFailed': return { ...model, deleting: false, deleteError: message.message }
      case 'CloseDelete': return model.deleting ? model : $.set({ ...model, deleteError: null })
        .run(runAction('WorkspaceDialogs.closeDelete', props.settleWorkspaceAction))
    }
  },
  view: (h, model) => {
    const { request, workspaces, t } = h.props
    const draft = model.draft
    const renameTarget = request.action === 'rename' ? request : null
    const trimmed = draft.trim()
    const duplicate = renameTarget !== null && trimmed !== ''
      && workspaces.some(workspace => workspace.workspaceId !== renameTarget.workspaceId && workspace.title === trimmed)
    const renameBlocked = model.renaming || trimmed === ''
      || renameTarget === null || trimmed === renameTarget.storedTitle || duplicate
    const renameFailure = model.renameError === null
      ? null
      : h.div.class(css.renameError).attr('role', 'alert').children(model.renameError)
    const duplicateError = duplicate
      ? h.div.class(css.renameError).attr('role', 'alert').children(t('conflict.named', { name: trimmed }))
      : null
    const deleteTarget = request.action === 'delete' ? request : null
    return h.span.style({ display: 'contents' }).children(
      Modal(h, {
        props: {
          open: renameTarget !== null, title: t('rename.workspace.title'), closeLabel: t('close'),
        },
        onEmit: { RequestedClose: () => Message.CloseRename() },
        slots: {
          body: renameTarget === null ? null : h.span.style({ display: 'contents' }).children(
            h.input.class(css.renameInput)
              .attr('aria-label', t('field.workspaceName'))
              .attr('data-modal-autofocus', '')
              .prop('disabled', model.renaming)
              .value(draft)
              .onMount(SelectOnFocus() as never)
              .on('input', ({ value }) => Message.Draft({ value }))
              .on('keydown', ({ key, composing }) => submitRename(key, composing)),
            duplicateError,
            renameFailure,
          ),
          footer: h.span.style({ display: 'contents' }).children(
            Button(h, { variant: 'outline' }).prop('disabled', model.renaming)
              .on('click', () => Message.CloseRename()).children(t('cancel')),
            Button(h, { variant: 'primary' }).prop('disabled', renameBlocked)
              .on('click', () => Message.ConfirmRename()).children(t('rename')),
          ),
        },
      } as never),
      Modal(h, {
        props: {
          open: deleteTarget !== null, title: t('delete.workspace'), closeLabel: t('close'),
          ...deleteTarget === null ? {} : { description: t('delete.desc', { name: deleteTarget.displayTitle }) },
        },
        onEmit: { RequestedClose: () => Message.CloseDelete() },
        slots: {
          body: h.span.style({ display: 'contents' }).children(
            model.deleting
              ? h.div.class(css.deleteStatus).attr('role', 'status').children(t('delete.pending'))
              : null,
            model.deleteError !== null
              ? h.div.class(css.renameError).attr('role', 'alert').children(model.deleteError)
              : null,
            model.deleteCommittedId !== null && !workspaces.some(workspace => workspace.workspaceId === model.deleteCommittedId)
              ? h.span.style({ display: 'contents' }).onMount(SettleGone({
                missing: true, settle: h.props.settleWorkspaceAction,
              }) as never)
              : null,
          ),
          footer: h.span.style({ display: 'contents' }).children(
            Button(h, { variant: 'outline' }).prop('disabled', model.deleting)
              .on('click', () => Message.CloseDelete()).children(t('cancel')),
            Button(h, { variant: 'outline', className: css.deleteAction }).prop('disabled', model.deleting)
              .on('click', () => Message.ConfirmDelete()).children(t('delete.workspace')),
          ),
        },
      } as never),
    )
  },
})
