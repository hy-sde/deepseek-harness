/** Review a local checkpoint or confirm deletion through the user-owned storage path. */
import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { Button, Modal, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { Checkpoint, CHECKPOINT_BYTES } from '../checkpoint.ts'
import type { Tree, TimelineView } from '../records.ts'
import type { ImportRequest } from './actions.ts'
import type { UserEditResult } from '../protocol.ts'
import { measureAll } from '../tasks.ts'
import { formatProgress } from './Progress.ts'
import type { ProgressPrecision } from '../policy.ts'

/** Import and removal requests the transfer dialog performs. */
export interface TreeTransferActions {
  importTree: (request: ImportRequest) => Promise<Extract<UserEditResult, { action: 'import' }>>
  removeTree: (tree: Tree['id']) => Promise<Extract<UserEditResult, { action: 'remove' }>>
}

/** Download the acknowledged plan; no model request or host filesystem write is needed. */
export function exportTree(tree: Tree, annotations: TimelineView['annotations'], sessionId: string): void {
  const text = Checkpoint.fromTree(tree, annotations, Date.now(), sessionId, process.env.DSH_CLIENT_VERSION).toString()
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${tree.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 80)}.timeline.json`
    anchor.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Props of the checkpoint import and tree deletion dialog. */
export interface TreeTransferProps extends TreeTransferActions, PropsLocale<'timeline'> {
  readonly mode: 'import' | 'remove' | null
  readonly sessionId: string
  readonly tree: Tree | undefined
  readonly view: TimelineView
  readonly running: boolean
  readonly decimals: ProgressPrecision
  readonly close: () => void
  readonly imported: (tree: Tree['id'], warning: boolean) => void
  readonly removed: (warning: boolean) => void
}

interface TransferHandles {
  input?: HTMLInputElement
  version: number
  requestId: string
  saving: boolean
}

interface ChosenFile {
  readonly name: string
  readonly content: string
  readonly checkpoint: Checkpoint
}

const CaptureInput = Mount.make('TimelineTransfer.input', {
  args: { handles: componentProps<TransferHandles>() },
}, (node, { handles }) => Effect.sync(() => { handles.input = node as HTMLInputElement })
  .pipe(Effect.as(Component.noop)))

const Message = UiSchema.TaggedEnum({
  Close: {},
  ChooseFile: { file: componentProps<File>() },
  Read: { version: Schema.Number, file: Schema.NullOr(componentProps<ChosenFile>()), error: Schema.NullOr(Schema.String) },
  ToggleProceed: { checked: Schema.Boolean },
  ToggleCopy: { checked: Schema.Boolean },
  Submit: {},
  Export: {},
  Failed: { message: Schema.String },
  Done: {},
})

const readFile = Command.make('TimelineTransfer.read', {
  args: {
    file: componentProps<File>(),
    version: Schema.Number,
    handles: componentProps<TransferHandles>(),
  },
}, ({ file, version, handles }) => Effect.promise(async (): Promise<typeof Message.Type> => {
  try {
    if (file.size > CHECKPOINT_BYTES) throw new Error('Timeline checkpoint exceeds 2 MiB')
    const content = await file.text()
    if (handles.version !== version) return Message.Read({ version, file: null, error: null })
    const checkpoint = Checkpoint.fromString(content)
    handles.requestId = randomUUID()
    return Message.Read({ version, file: { name: file.name, content, checkpoint }, error: null })
  } catch (error) {
    return handles.version === version
      ? Message.Read({
        version,
        file: null,
        error: error instanceof Error ? error.message.slice(0, 1000) : 'The checkpoint could not be read.',
      })
      : Message.Read({ version, file: null, error: null })
  }
}))

const SubmitTransfer = Command.make('TimelineTransfer.submit', {
  args: {
    remove: Schema.Boolean,
    tree: Schema.NullOr(componentProps<Tree>()),
    file: Schema.NullOr(componentProps<ChosenFile>()),
    requestId: Schema.String,
    copy: Schema.Boolean,
    proceed: Schema.Boolean,
    close: componentProps<() => void>(),
    imported: componentProps<(tree: Tree['id'], warning: boolean) => void>(),
    removed: componentProps<(warning: boolean) => void>(),
    importTree: componentProps<TreeTransferActions['importTree']>(),
    removeTree: componentProps<TreeTransferActions['removeTree']>(),
  },
}, args => Effect.promise(async (): Promise<typeof Message.Type> => {
  try {
    if (args.remove && args.tree !== null) {
      const result = await args.removeTree(args.tree.id)
      args.removed(result.removed && !result.notified && !result.draft)
    } else if (args.file !== null) {
      const result = await args.importTree({
        id: args.requestId, content: args.file.content, copy: args.copy, continue: args.proceed,
      })
      args.imported(result.tree, args.proceed && !result.notified)
    }
    args.close()
    return Message.Done()
  } catch (error) {
    return Message.Failed({
      message: error instanceof Error ? error.message.slice(0, 1000) : 'The tree transfer failed.',
    })
  }
}))

function modalState(mode: 'import' | 'remove' | null, tree: Tree | undefined, t: PropsLocale<'timeline'>['t']) {
  const remove = mode === 'remove' && tree !== undefined
  return {
    title: t(mode === 'remove' ? 'deleteTree' : 'importTree'),
    description: remove && tree !== undefined ? t('deleteTreeHint', { title: tree.title }) : t('checkpointHint'),
  }
}

/** Checkpoint import and deletion confirmation in one dialog. */
export const TreeTransfer = Html.component({
  name: 'TimelineTreeTransfer',
  props: componentProps<TreeTransferProps>(),
  model: Schema.Struct({
    file: Schema.NullOr(componentProps<ChosenFile>()),
    proceed: Schema.Boolean,
    copy: Schema.Boolean,
    busy: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    handles: componentProps<TransferHandles>(),
  }),
  message: Message,
}).make({
  init: () => ({
    file: null,
    proceed: false,
    copy: false,
    busy: false,
    error: null,
    handles: { version: 0, requestId: randomUUID(), saving: false },
  }),
  update: ($, message) => {
    const model = $.model
    switch (message._tag) {
      case 'Close': return model.busy ? model : $.set({ ...model, file: null, error: null, busy: false }).run(
        Command.make('TimelineTransfer.close', { args: { close: componentProps<() => void>() } },
          ({ close }) => Effect.sync(() => { close() }).pipe(Effect.as(Message.Done()))).make({
          close: $.props.close,
        }),
      )
      case 'ChooseFile': {
        const version = ++model.handles.version
        return $.set({ ...model, busy: true, file: null, error: null }).run(readFile.make({
          file: message.file, version, handles: model.handles,
        }))
      }
      case 'Read':
        if (message.version !== model.handles.version) return model
        return { ...model, busy: false, file: message.file, error: message.error }
      case 'ToggleProceed':
        model.handles.requestId = randomUUID()
        return { ...model, proceed: message.checked }
      case 'ToggleCopy':
        model.handles.requestId = randomUUID()
        return { ...model, copy: message.checked }
      case 'Export': {
        const { tree, view, sessionId, t } = $.props
        if (tree === undefined) return model
        try {
          exportTree(tree, view.annotations, sessionId)
          return model
        } catch (error) {
          return {
            ...model,
            error: error instanceof Error ? error.message : t('treeTransferFailed'),
          }
        }
      }
      case 'Submit': {
        const { mode, tree, running, importTree, removeTree, close, imported, removed } = $.props
        const remove = mode === 'remove' && tree !== undefined
        if (model.busy || running || model.handles.saving || (!remove && model.file === null)) return model
        model.handles.saving = true
        return $.set({ ...model, busy: true, error: null }).run(SubmitTransfer.make({
          remove,
          tree: tree ?? null,
          file: model.file,
          requestId: model.handles.requestId,
          copy: model.copy,
          proceed: model.proceed,
          close,
          imported,
          removed,
          importTree,
          removeTree,
        }))
      }
      case 'Failed':
        model.handles.saving = false
        return { ...model, busy: false, error: message.message }
      case 'Done':
        model.handles.saving = false
        return { ...model, busy: false }
    }
  },
  view: (h, model) => {
    const { mode, tree, running, decimals, close, t } = h.props
    const remove = mode === 'remove' && tree !== undefined
    const submit = remove || (mode === 'import' && model.file !== null)
    const progress = model.file === null ? 0 : (measureAll(model.file.checkpoint.tasks).get(null)?.progress ?? 0)
    const info = modalState(mode, tree, t)
    return Modal(h, {
      props: {
        open: mode !== null,
        title: info.title,
        closeLabel: t('cancel'),
        className: 'timeline-transfer',
        description: info.description,
      },
      onEmit: { RequestedClose: () => Message.Close() },
      slots: {
        body: h.span.style({ display: 'contents' }).children(
          mode === 'import' && h.div.class('timeline-transfer-options').children(
            h.input.attr('type', 'file').attr('accept', '.json,application/json').attr('hidden', '')
              .attr('aria-label', t('chooseCheckpoint'))
              .onMount(CaptureInput({ handles: model.handles }))
              .on('change', event => event.files[0] === undefined ? undefined : Message.ChooseFile({ file: event.files[0] })),
            Button(h, { variant: 'outline' }).attr('data-modal-autofocus', '')
              .attr('disabled', model.busy ? 'true' : undefined)
              .on('click', () => { model.handles.input?.click() }).children(t('chooseCheckpoint')),
            model.file !== null && h.div.children(
              h.strong.children(model.file.checkpoint.toJson().title),
              h.p.class('timeline-muted').children(model.file.name),
              h.p.children(
                t('taskCount', { count: model.file.checkpoint.tasks.length }), ' · ',
                `${formatProgress(progress, decimals)}%`,
              ),
            ),
            h.label.children(
              h.input.attr('type', 'checkbox').prop('checked', model.proceed)
                .attr('disabled', model.busy ? 'true' : undefined)
                .on('change', event => Message.ToggleProceed({ checked: event.checked })),
              t('continueCheckpoint'),
            ),
            h.label.children(
              h.input.attr('type', 'checkbox').prop('checked', model.copy)
                .attr('disabled', model.busy ? 'true' : undefined)
                .on('change', event => Message.ToggleCopy({ checked: event.checked })),
              t('copyCheckpoint'),
            ),
          ),
          running && h.p.attr('role', 'status').children(t('treeIdleRequired')),
          model.error !== null && h.p.class('timeline-error').attr('role', 'alert').children(model.error),
        ),
        footer: h.span.style({ display: 'contents' }).children(
          remove && h.span.style({ display: 'contents' }).children(
            Button(h, {}).attr('disabled', model.busy ? 'true' : undefined)
              .on('click', Message.Export()).children(t('exportTree')),
            ' ',
          ),
          Button(h, {}).attr('disabled', model.busy ? 'true' : undefined)
            .on('click', () => { if (!model.busy) close() }).children(t('cancel')),
          Button(h, { variant: mode === 'remove' ? 'outline' : 'primary', className: mode === 'remove' ? 'timeline-delete' : undefined })
            .attr('disabled', model.busy || running || !submit ? 'true' : undefined)
            .on('click', () => submit ? Message.Submit() : undefined)
            .children(t(model.busy ? 'saving' : mode === 'remove' ? 'deleteTree' : 'importTree')),
        ),
      },
    })
  },
})
