/** Sidebar action that imports a DeepSeek chat export uploaded from the browser into a chosen Workspace. */
import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, fileSizeText, IconChevronDownOutlineRegular, IconFolderCloseRegular, IconUploadOutlineMedium,
  IconUploadOutlineRegular, Modal, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  HocShare, HostObservable, InjectFace, PropsLocale, PropsRenderFactories, PropsRuntime, SlotMap,
} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-api-remote-access/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceId, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { DeepseekChatImportFailureReason, DeepseekChatImportResult } from '../types.ts'
import { MessageBus } from './message-bus.ts'
import type { UploadProgress } from './upload.ts'
import css from './ImportSessions.module.css'

/** Outcome of one import request, already reduced for display. */
export type DeepseekChatImportOutcome =
  | { readonly ok: true; readonly result: DeepseekChatImportResult }
  | {
    readonly ok: false
    readonly reason: DeepseekChatImportFailureReason | 'upload-failed' | 'unknown'
    readonly message: string
    /** Byte limit, present when the browser's own size pre-check rejected the file. */
    readonly limit?: number
  }

/** Upload callbacks and the data reads the sidebar layer needs. */
export interface DeepseekChatImportInjected {
  /**
   * Upload one archive into a Workspace, then refresh the Session list however the attempt ends.
   * @param file - archive chosen in the browser.
   * @param workspaceId - Workspace receiving the Sessions.
   * @param onProgress - upload progress, the reading phase, then Sessions written.
   * @param signal - aborted when the dialog closes.
   * @returns the summary, or the failure category and diagnostic.
   */
  readonly importArchive: (
    file: File, workspaceId: WorkspaceId, onProgress: (progress: UploadProgress) => void, signal: AbortSignal,
  ) => Promise<DeepseekChatImportOutcome>
  readonly sources: {
    /** Whether this Peer may import into the global resource. */
    readonly allowed: HostObservable<boolean>
    readonly sessions: HostObservable<SessionListState>
    readonly workspaces: HostObservable<WorkspaceSnapshot>
  }
}

/** Props composed by the `sidebar.session.action` slot, including the New-session row content it wraps. */
export type ImportSessionsActionProps =
  PropsRuntime<'sidebar.session.action'>
  & HocShare<SlotMap['sidebar.session.action']>
  & PropsRenderFactories
  & InjectFace<DeepseekChatImportInjected>
  & PropsLocale<'deepseekChatImport'>

type Translate = ImportSessionsActionProps['t']

type DialogState =
  | { readonly phase: 'editing'; readonly error: string | null }
  | { readonly phase: 'running'; readonly progress: UploadProgress }
  | { readonly phase: 'done'; readonly result: DeepseekChatImportResult; readonly workspace: string }

/** Captured controls and the abort controller of the one dialog instance. */
interface DialogHandles {
  input?: HTMLInputElement
  anchor?: HTMLButtonElement
  controller: AbortController | null
}

/** The dialog's own upload state. */
interface DialogModel {
  dialog: DialogState
  file: File | null
  workspaceId: WorkspaceId | undefined
  pickerOpen: boolean
  attempt: number
  handles: DialogHandles
  bus: MessageBus<Message>
}

/** Data and capabilities the sidebar layer hands its open dialog. */
interface ImportDialogProps {
  readonly workspaces: WorkspaceSnapshot
  readonly sessions: SessionListState
  readonly importArchive: DeepseekChatImportInjected['importArchive']
  readonly renderFactorySlot: PropsRenderFactories['renderFactorySlot']
  readonly t: Translate
}

const Message = UiSchema.TaggedEnum({
  Close: {},
  TogglePicker: {},
  ClosePicker: {},
  Pick: { workspaceId: componentProps<WorkspaceId>() },
  ChooseFile: { file: componentProps<File>() },
  Submit: { workspaceId: componentProps<WorkspaceId>(), workspace: Schema.String },
  Progress: { progress: componentProps<UploadProgress>() },
  Outcome: { outcome: componentProps<DeepseekChatImportOutcome>(), workspace: Schema.String },
  Failed: { message: Schema.String },
})

type Message = typeof Message.Type

const ParentMessage = UiSchema.TaggedEnum({
  Close: {},
  Open: { workspaceId: Schema.optional(componentProps<WorkspaceId>()) },
})

type ParentMessage = typeof ParentMessage.Type

const Allowed = atomRead('DeepseekChatImport.allowed', (value: boolean) => value)
const Workspaces = atomRead('DeepseekChatImport.workspaces', (value: WorkspaceSnapshot) => value)
const Sessions = atomRead('DeepseekChatImport.sessions', (value: SessionListState) => value)

/** Capture the hidden file input so the row button opens the browser's chooser. */
const CaptureInput = Mount.make('DeepseekChatImport.input', {
  args: { handles: componentProps<DialogHandles>() },
}, (node, { handles }) => Effect.sync(() => {
  handles.input = node as HTMLInputElement
}).pipe(Effect.as(Component.noop)))

/** Capture the workspace trigger as the picker's anchor. */
const CaptureAnchor = Mount.make('DeepseekChatImport.anchor', {
  args: { handles: componentProps<DialogHandles>() },
}, (node, { handles }) => Effect.sync(() => {
  handles.anchor = node as HTMLButtonElement
}).pipe(Effect.as(Component.noop)))

/** Abort the request that outlives a closed or unmounted dialog. */
function abortOnLeave(handles: DialogHandles) {
  return Subscription.make('deepseek-chat-import-abort', Stream.fromEffect(
    Effect.never.pipe(Effect.ensuring(Effect.sync(() => { handles.controller?.abort() }))),
  ))
}

/** Run one upload and stream its progress back to the owning dialog. */
const RunImport = Mount.makeStream('DeepseekChatImport.run', {
  args: {
    attempt: Schema.Number,
    file: componentProps<File>(),
    workspaceId: componentProps<WorkspaceId>(),
    workspace: Schema.String,
    importArchive: componentProps<DeepseekChatImportInjected['importArchive']>(),
    handles: componentProps<DialogHandles>(),
  },
}, (_node, initial) => Stream.callback<Message>(queue => Effect.gen(function*() {
  const controller = new AbortController()
  initial.handles.controller = controller
  const { importArchive, file, workspaceId, workspace } = initial
  const outcome = yield* Effect.promise(async (): Promise<DeepseekChatImportOutcome | { readonly thrown: unknown }> => {
    try {
      return await importArchive(file, workspaceId, (progress) => {
        if (!controller.signal.aborted) Queue.offerUnsafe(queue, Message.Progress({ progress }))
      }, controller.signal)
    } catch (error) {
      return { thrown: error }
    }
  })
  if (controller.signal.aborted) return
  initial.handles.controller = null
  if ('thrown' in outcome) {
    Queue.offerUnsafe(queue, Message.Failed({
      message: outcome.thrown instanceof Error ? outcome.thrown.message : String(outcome.thrown),
    }))
    return
  }
  Queue.offerUnsafe(queue, Message.Outcome({ outcome, workspace }))
})))

/** Pick the `.one` or `.other` form of a summary line. */
function plural<K extends 'result.imported' | 'result.omitted' | 'result.skipped'>(key: K, count: number): `${K}.one` | `${K}.other` {
  return count === 1 ? `${key}.one` : `${key}.other`
}

function runningText(progress: UploadProgress, t: Translate): string {
  switch (progress.phase) {
    case 'uploading': return t('dialog.uploading', { percent: String(Math.floor(progress.fraction * 100)) })
    case 'reading': return t('dialog.importing')
    case 'importing': return t('dialog.importingCount', { done: String(progress.done), total: String(progress.total) })
  }
}

function failureText(outcome: Extract<DeepseekChatImportOutcome, { ok: false }>, t: Translate): string {
  switch (outcome.reason) {
    case 'too-large': return outcome.limit === undefined
      // The Host names the exact limit it rejected, which is not the pre-check one.
      ? outcome.message
      : t('error.too-large', { limit: fileSizeText(outcome.limit) })
    case 'unreadable-archive': return t('error.unreadable-archive')
    case 'missing-manifest': return t('error.missing-manifest')
    case 'missing-index': return t('error.missing-index')
    case 'unsupported-version': return t('error.unsupported-version')
    case 'no-conversations': return t('error.no-conversations')
    case 'workspace-not-found': return t('error.workspace-not-found')
    case 'busy': return t('error.busy')
    case 'upload-failed': return t('error.upload-failed', { message: outcome.message })
    case 'unknown': return t('error.unknown', { message: outcome.message })
  }
}

/** Upload fraction, an indeterminate bar while the Host reads the archive, then Sessions written of the target. */
function ProgressBar<Msg>(h: Html.H<Msg>, progress: UploadProgress, label: string) {
  const value = progress.phase === 'uploading'
    ? { value: progress.fraction, max: 1 }
    : progress.phase === 'importing' ? { value: progress.done, max: progress.total } : {}
  return h.progress.class(css.progress ?? false).attr('aria-label', label)
    .attr('value', value.value === undefined ? undefined : String(value.value))
    .attr('max', value.max === undefined ? undefined : String(value.max))
}

/** Default Workspace for the Session shown in the main view, if any. */
function defaultWorkspaceId(sessions: SessionListState, workspaces: WorkspaceSnapshot): WorkspaceId | undefined {
  const currentSessionId = Object.values(sessions.byId)
    .find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  if (currentSessionId === undefined) return undefined
  return workspaces.items.find(workspace => workspace.sessionIds.includes(currentSessionId))?.workspaceId
}

const DialogEvents = UiSchema.TaggedEnum({ Close: {} })

/** Upload form of one open import dialog; a close requests the parent to unmount it. */
const ImportDialog = Html.component({
  name: 'DeepseekChatImportDialog',
  props: componentProps<ImportDialogProps>(),
  model: componentProps<DialogModel>(),
  message: Message,
  events: DialogEvents,
}).make({
  init: $ => ({
    dialog: { phase: 'editing', error: null },
    file: null,
    workspaceId: defaultWorkspaceId($.props.sessions, $.props.workspaces),
    pickerOpen: false,
    attempt: 0,
    handles: { controller: null },
    bus: new MessageBus<Message>(),
  }),
  subscriptions: $ => [
    Subscription.make('deepseek-chat-import-messages', $.model.bus.stream()),
    abortOnLeave($.model.handles),
  ],
  update: ($, message) => {
    const model = $.model
    switch (message._tag) {
      case 'Close':
        model.handles.controller?.abort()
        model.handles.controller = null
        return $.emit(DialogEvents.Close())
      case 'TogglePicker':
        // The anchor element is captured on mount; nothing changes when it is absent.
        return model.handles.anchor === undefined ? model : { ...model, pickerOpen: !model.pickerOpen }
      case 'ClosePicker': return { ...model, pickerOpen: false }
      case 'Pick': return {
        ...model,
        workspaceId: message.workspaceId,
        pickerOpen: false,
        dialog: { phase: 'editing', error: null },
      }
      case 'ChooseFile': {
        const input = model.handles.input
        if (input !== undefined) input.value = ''
        return { ...model, file: message.file, dialog: { phase: 'editing', error: null } }
      }
      case 'Submit':
        if (model.file === null) return model
        return {
          ...model,
          attempt: model.attempt + 1,
          dialog: { phase: 'running', progress: { phase: 'uploading', fraction: 0 } },
        }
      case 'Progress': return model.dialog.phase === 'running'
        ? { ...model, dialog: { phase: 'running', progress: message.progress } }
        : model
      case 'Outcome': {
        if (model.dialog.phase !== 'running') return model
        const outcome = message.outcome
        return {
          ...model,
          dialog: outcome.ok
            ? { phase: 'done', result: outcome.result, workspace: message.workspace }
            : { phase: 'editing', error: failureText(outcome, $.props.t) },
        }
      }
      case 'Failed': return model.dialog.phase === 'running'
        ? {
          ...model,
          dialog: {
            phase: 'editing',
            error: $.props.t('error.unknown', { message: message.message }),
          },
        }
        : model
    }
  },
  view: (h, model) => {
    const { t, workspaces } = h.props
    const workspace = model.workspaceId === undefined
      ? undefined
      : workspaces.items.find(item => item.workspaceId === model.workspaceId)
    const running = model.dialog.phase === 'running'
    const progressText = model.dialog.phase === 'running'
      ? runningText(model.dialog.progress, t)
      : t('dialog.import')
    const request = model.file === null || model.workspaceId === undefined || workspace === undefined
      ? null
      : { file: model.file, workspaceId: model.workspaceId, workspace: workspace.title }
    const close: Message = Message.Close()
    const fields = h.div.class(css.fields ?? false).children(
      h.div.class(css.field ?? false).children(
        h.span.class(css.label ?? false).children(t('dialog.file')),
        h.div.class(css.value ?? false).children(
          model.file !== null && h.span.class(css.fileName ?? false)
            .attr('title', model.file.name).children(model.file.name),
          model.file !== null && h.span.class(css.fileSize ?? false).children(fileSizeText(model.file.size)),
          Button(h, { variant: 'outline', size: 'sm', className: css.fileButton })
            .attr('data-modal-autofocus', '').attr('disabled', running ? 'true' : undefined)
            .on('click', () => { model.handles.input?.click() })
            .children(model.file === null ? t('dialog.chooseFile') : t('dialog.changeFile')),
          h.input.class(css.hiddenInput ?? false).attr('type', 'file')
            .attr('accept', '.zip,application/zip').attr('aria-label', t('dialog.file'))
            .attr('tabindex', '-1').onMount(CaptureInput({ handles: model.handles }))
            .on('change', event => event.files[0] === undefined
              ? undefined
              : Message.ChooseFile({ file: event.files[0] })),
        ),
      ),
      h.div.class(css.field ?? false).children(
        h.span.class(css.label ?? false).children(t('dialog.workspace')),
        h.div.class(css.value ?? false).children(
          h.button.attr('type', 'button').class(css.workspaceButton ?? false)
            .attr('disabled', running ? 'true' : undefined).attr('aria-haspopup', 'menu')
            .attr('aria-expanded', model.pickerOpen ? 'true' : 'false')
            .attr('title', workspace?.path)
            .onMount(CaptureAnchor({ handles: model.handles }))
            .on('click', Message.TogglePicker())
            .children(
              IconFolderCloseRegular(h, { props: { size: 16 } }),
              h.span.class(css.workspaceTitle ?? false).children(workspace?.title ?? t('dialog.chooseWorkspace')),
              IconChevronDownOutlineRegular(h, { props: { size: 14 } }),
            ),
          h.props.renderFactorySlot(h, 'workspace.picker', {
            open: model.pickerOpen,
            ...(model.handles.anchor === undefined ? {} : { anchor: model.handles.anchor }),
            ...(model.workspaceId === undefined ? {} : { selectedId: model.workspaceId }),
            onPick: (id: WorkspaceId) => { model.bus.send(Message.Pick({ workspaceId: id })) },
            onClose: () => { model.bus.send(Message.ClosePicker()) },
          }),
        ),
      ),
      model.dialog.phase === 'running' && h.span.attr('hidden', '')
        .onMount(RunImport({
          attempt: model.attempt,
          file: model.file as File,
          workspaceId: model.workspaceId as WorkspaceId,
          workspace: workspace?.title ?? '',
          importArchive: h.props.importArchive,
          handles: model.handles,
        })),
      model.dialog.phase === 'running' && ProgressBar(h, model.dialog.progress, progressText),
      model.dialog.phase === 'editing' && model.dialog.error !== null
        && h.div.class(css.error ?? false).attr('role', 'alert').children(model.dialog.error),
    )
    const body: View.Content<Message> = model.dialog.phase === 'done'
      ? h.div.class(css.summary ?? false).attr('role', 'status').children(
        h.p.children(t(plural('result.imported', model.dialog.result.sessionIds.length), {
          count: String(model.dialog.result.sessionIds.length),
          name: model.dialog.workspace,
        })),
        model.dialog.result.omittedByLimit > 0 && h.p.children(t(plural('result.omitted', model.dialog.result.omittedByLimit), {
          count: String(model.dialog.result.omittedByLimit),
        })),
        model.dialog.result.skipped.length > 0 && h.p.children(t(plural('result.skipped', model.dialog.result.skipped.length), {
          count: String(model.dialog.result.skipped.length),
        })),
      )
      : fields
    const footer: View.Content<Message> = model.dialog.phase === 'done'
      ? Button(h, { variant: 'primary' }).on('click', close).children(t('dialog.done'))
      : h.span.style({ display: 'contents' }).children(
        Button(h, { variant: 'outline' }).on('click', close).children(t('dialog.cancel')),
        Button(h, { variant: 'primary' })
          .attr('disabled', running || request === null ? 'true' : undefined)
          .on('click', () => request === null
            ? undefined
            : Message.Submit({ workspaceId: request.workspaceId, workspace: request.workspace }))
          .children(progressText),
      )
    return Modal(h, {
      props: {
        open: true,
        title: t('dialog.title'),
        closeLabel: t('dialog.close'),
        ...(model.dialog.phase === 'done' ? {} : { description: t('dialog.description') }),
      },
      onEmit: { RequestedClose: (): Message => close },
      slots: { body, footer },
    })
  },
})

/**
 * Wrap the New-session row content with the import trigger after it and, while
 * open, its dialog.
 */
export const ImportSessionsAction = Html.component({
  name: 'ImportSessionsAction',
  props: componentProps<ImportSessionsActionProps>(),
  model: Schema.Boolean,
  message: ParentMessage,
  reads: {
    allowed: { owner: Allowed, select: (_model, props) => props.sources.allowed },
    workspaces: { owner: Workspaces, select: (_model, props) => props.sources.workspaces },
    sessions: { owner: Sessions, select: (_model, props) => props.sources.sessions },
  },
}).make({
  init: () => false,
  update: (_$, message) => message._tag === 'Close' ? false : true,
  view: (h, open) => {
    const { t, children } = h.props
    if (!h.reads.allowed) return children
    const trigger = Tooltip(h, {
      props: { label: t('action.label'), delayMs: 500, side: h.props.wide ? 'bottom' : 'right' },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.button.attr('type', 'button')
          .class(css.trigger ?? false, h.props.wide && css.wide)
          .attr('aria-label', t('action.label'))
          .on('click', ParentMessage.Open({
            workspaceId: defaultWorkspaceId(h.reads.sessions, h.reads.workspaces),
          }))
          .children(h.props.wide
            ? IconUploadOutlineMedium(h, { props: { size: 14 } })
            : IconUploadOutlineRegular(h, { props: { size: 18 } }))),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
    const dialog = !open ? null : ImportDialog(h, {
      key: 'deepseek-chat-import-dialog',
      props: {
        workspaces: h.reads.workspaces,
        sessions: h.reads.sessions,
        importArchive: h.props.importArchive,
        renderFactorySlot: h.props.renderFactorySlot,
        t,
      },
      onEmit: { Close: () => ParentMessage.Close() },
    })
    return h.span.style({ display: 'contents' }).children(children, trigger, dialog)
  },
})
