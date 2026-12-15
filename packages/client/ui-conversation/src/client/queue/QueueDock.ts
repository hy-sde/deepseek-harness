/** Queue strip for messages waiting for their own turn. */
import { Command, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Context } from '@deepseek-ai/cordis'
import { Effect, Schema } from 'effect'
import type { FileAttachmentRef, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { atomRead, shallowEqual } from '@deepseek-ai/dsh-client-store'
import {
  FileTypeIcon, fileSizeText, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconCloseOutlineRegular,
  IconCheckOutlineRegular, IconEditOutlineRegular, IconQueueOutlineRegular, IconSendOutlineRegular, IconTrashOutlineRegular,
  InlineEditor, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionProjectionMap } from '@deepseek-ai/dsh-session-projection/types'
import type { SessionRequestId } from '@deepseek-ai/dsh-api-session-controller/types'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { QueueAction } from '@deepseek-ai/dsh-api-session-controller/types'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { UserTextFacts } from '../index.ts'
import { NS } from '../locales.ts'
import css from './QueueDock.module.css'

const QUEUE_TEXT_FACTS: Readonly<Partial<UserTextFacts>> = {
  collapseWhitespace: true,
  trimWhitespace: true,
}

/** Queue operations injected by the session-scoped registration. */
export interface QueueDockInjected {
  updateQueue: (itemId: MessageId, action: QueueAction) => Promise<void>
  notify: (level: 'info' | 'error', text: string) => void
  /** Resolve one durable queued image into a session-scoped browser URL. */
  loadImage: (attachment: ImageAttachmentRef) => Promise<string>
}

/** Full props of a dock entry: InputZone owner share + session standard kit + global seat + the locale seat. */
export type QueueDockProps = PropsRuntime<'conversation.input.dock'> & QueueDockInjected & PropsLocale<'conversation'>
  & PropsRenderFactories & PropsRenderSlots<never>

/** One inbox row narrowed from its wire JSON form. */
interface QueuedRow {
  readonly id: MessageId
  readonly content: readonly QueuedBlock[]
  readonly source: { readonly kind: string; readonly rpcId?: string }
}

/** One content block as the wire carries it. */
interface QueuedBlock {
  readonly type: string
  readonly text?: string
  readonly attachment?: unknown
}

/** Durable id for one wire row; the row's id is the same durable message id. */
function asMessageId(id: string): MessageId {
  return id as MessageId
}

/** Narrow one wire inbox row; malformed rows are skipped rather than trusted. */
function queuedRow(value: JsonValue): QueuedRow | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  if (!('id' in value) || typeof value.id !== 'string') return undefined
  if (!('content' in value) || !Array.isArray(value.content)) return undefined
  const content: QueuedBlock[] = []
  for (const block of value.content) {
    if (typeof block !== 'object' || block === null || Array.isArray(block) || !('type' in block) || typeof block.type !== 'string') continue
    content.push({
      type: block.type,
      ...('text' in block && typeof block.text === 'string' ? { text: block.text } : {}),
      ...('attachment' in block && typeof block.attachment === 'object' && block.attachment !== null
        ? { attachment: block.attachment }
        : {}),
    })
  }
  const source = 'source' in value && typeof value.source === 'object' && value.source !== null && !Array.isArray(value.source)
    ? value.source
    : {}
  return {
    id: asMessageId(value.id),
    content,
    source: {
      kind: 'kind' in source && typeof source.kind === 'string' ? source.kind : '',
      ...('rpcId' in source && typeof source.rpcId === 'string' ? { rpcId: source.rpcId } : {}),
    },
  }
}
type PendingSubmission = SessionSnapshot['pendingSubmissions'][number]

const InboxRead = atomRead('QueueDock.inbox', (inbox: SessionProjectionMap['inbox'] | undefined) => inbox)
const QueueSessionRead = atomRead('QueueDock.session', (session: SessionSnapshot) => ({
  running: session.running,
  queueMutable: session.subagent === null || session.subagent.address.mode === 'continuable',
  pending: session.pendingSubmissions,
}), shallowEqual)

/** Text projection of a row, or null when it holds non-text blocks. */
function textOf(content: QueuedRow['content']): string | null {
  if (!content.every(block => block.type === 'text')) return null
  return content.map(block => block.text ?? '').join('')
}

/**
 * Durable references carried by one queued row. Inbox projections are wire data
 * despite their typed face, so an image block without a reference is skipped
 * rather than trusted.
 * @param content - the row's wire content blocks.
 * @returns the row's durable image references in block order.
 */
function queueAttachments(content: QueuedRow['content']): Array<
  | { readonly type: 'image'; readonly attachment: ImageAttachmentRef }
  | { readonly type: 'file'; readonly attachment: FileAttachmentRef }
> {
  const attachments: Array<
    | { readonly type: 'image'; readonly attachment: ImageAttachmentRef }
    | { readonly type: 'file'; readonly attachment: FileAttachmentRef }
  > = []
  for (const block of content) {
    if (block.attachment === undefined) continue
    if (block.type === 'image') attachments.push({ type: 'image', attachment: block.attachment as ImageAttachmentRef })
    if (block.type === 'file') attachments.push({ type: 'file', attachment: block.attachment as FileAttachmentRef })
  }
  return attachments
}

/** Compact file identity beside queue thumbnails. */
function QueueFile<Msg>(h: Html.H<Msg>, attachment: FileAttachmentRef, label: string) {
  return h.span.class(css.file).attr('aria-label', label).attr('title', attachment.name).children(
    h.span.class(css.fileIcon).attr('aria-hidden', 'true').children(FileTypeIcon(h, { props: { path: attachment.name, size: 16 } })),
    h.span.class(css.fileName).children(attachment.name),
    h.span.class(css.fileSize).children(fileSizeText(attachment.bytes)),
  )
}

const ThumbMessage = UiSchema.TaggedEnum({ Loaded: { url: Schema.String }, Failed: {} })

/** One durable queued image as a fixed-size thumbnail; a load failure keeps the empty placeholder. */
const QueueThumb = Html.component({
  name: 'QueueThumb',
  props: componentProps<{ readonly attachment: ImageAttachmentRef; readonly loadImage: QueueDockInjected['loadImage']; readonly label: string }>(),
  model: Schema.Struct({ url: Schema.optional(Schema.String), failed: Schema.Boolean }),
  message: ThumbMessage,
}).make({
  init: () => ({ failed: false }),
  update: ($, message) => $.evolve(message._tag === 'Loaded'
    ? { url: message.url, failed: false }
    : { failed: true }),
  view: (h, model) => model.url === undefined
    ? h.span.class(css.thumb).attr('aria-hidden', 'true')
      .onMount(LoadThumb({ input: { attachment: h.props.attachment, loadImage: h.props.loadImage } }))
    : h.img.class(css.thumb).attr('src', model.url).attr('alt', h.props.label),
})

const LoadThumb = Mount.make('QueueThumb.Load', {
  args: { input: componentProps<{ readonly attachment: ImageAttachmentRef; readonly loadImage: QueueDockInjected['loadImage'] }>() },
}, (_node, initial) => Effect.match(
  Effect.tryPromise(() => initial.input.loadImage(initial.input.attachment)),
  {
    onSuccess: url => ThumbMessage.Loaded({ url }),
    // The durable transcript surfaces read errors; the placeholder stays.
    onFailure: () => ThumbMessage.Failed(),
  },
))

/** Queue operations the row actions report. */
const QueueDockMessage = UiSchema.TaggedEnum({
  ToggleCollapsed: {},
  Edit: { id: Schema.String, text: Schema.String },
  EditChanged: { text: Schema.String },
  EditSaved: {},
  EditCancelled: {},
  Remove: { id: Schema.String },
  Steer: { id: Schema.String },
  Settled: { ok: Schema.Boolean },
})

type QueueDockMessageType = typeof QueueDockMessage.Type

const RunQueueAction = Command.make('QueueDock.RunAction', {
  args: {
    input: componentProps<{
      readonly id: MessageId
      readonly action: QueueAction
      readonly failure: string
      readonly notify: QueueDockInjected['notify']
      readonly updateQueue: QueueDockInjected['updateQueue']
    }>(),
  },
}, ({ input: { id, action, failure, notify, updateQueue } }) => Effect.match(
  Effect.tryPromise(() => updateQueue(id, action)),
  {
    onSuccess: (): QueueDockMessageType => QueueDockMessage.Settled({ ok: true }),
    onFailure: (): QueueDockMessageType => {
      notify('error', failure)
      return QueueDockMessage.Settled({ ok: false })
    },
  },
))

/** Queue strip: one item renders directly; multiple items default to a collapsible count header. */
export const QueueDock = Html.component({
  name: 'QueueDock',
  props: componentProps<QueueDockProps>(),
  model: componentProps<{
    editing: { readonly id: MessageId; readonly text: string } | null
    busy: MessageId | null
    collapsed: boolean
  }>(),
  message: QueueDockMessage,
  reads: {
    inbox: { owner: InboxRead, select: (_model, props) => props.keyedSources.projection('inbox') },
    session: { owner: QueueSessionRead, select: (_model, props) => props.sources.session },
  },
}).make({
  init: () => ({ editing: null, busy: null, collapsed: true }),
  update: ($, message) => {
    const { t, updateQueue, notify } = $.props
    switch (message._tag) {
      case 'ToggleCollapsed': return $.evolve({ collapsed: !$.model.collapsed })
      case 'Edit': return $.evolve({ editing: { id: message.id as MessageId, text: message.text } })
      case 'EditChanged': return $.model.editing === null ? $.model : $.evolve({ editing: { ...$.model.editing, text: message.text } })
      case 'EditCancelled': return $.evolve({ editing: null })
      case 'EditSaved': {
        const editing = $.model.editing
        if (editing === null || editing.text.trim() === '' || $.model.busy !== null) return $.model
        return $.evolve({ busy: editing.id, editing: null }).run(RunQueueAction.make({
          input: {
            id: editing.id,
            action: { kind: 'edit', content: [{ type: 'text', text: editing.text }] },
            failure: t('queue.editFailed'),
            notify,
            updateQueue,
          },
        }))
      }
      case 'Remove': case 'Steer': {
        if ($.model.busy !== null) return $.model
        const id = message.id as MessageId
        const action: QueueAction = message._tag === 'Remove' ? { kind: 'remove' } : { kind: 'steer' }
        return $.evolve({ busy: id, editing: null }).run(RunQueueAction.make({
          input: {
            id,
            action,
            failure: t(message._tag === 'Remove' ? 'queue.removeFailed' : 'queue.steerFailed'),
            notify,
            updateQueue,
          },
        }))
      }
      case 'Settled': return $.evolve({ busy: null })
    }
  },
  view: (h, model) => {
    const props = h.props
    const { t } = props
    const inbox = h.reads.inbox
    const { running, queueMutable, pending } = h.reads.session
    const rows = (inbox?.['next-turn'] ?? []).flatMap(value => queuedRow(value) ?? [])
    const inChat = new Set(pending.filter(item => item.placement === 'transcript').map(item => item.requestId))
    const queue = inChat.size === 0 ? rows : rows.filter(({ source }) => (
      source.kind !== 'user' || source.rpcId === undefined || !inChat.has(source.rpcId as SessionRequestId)
    ))
    const admitted = new Set(queue.flatMap(({ source }) => (
      source.kind === 'user' && source.rpcId !== undefined ? [source.rpcId as SessionRequestId] : []
    )))
    const pendingQueue: readonly PendingSubmission[] = pending.filter(submission => (
      submission.placement === 'queued' && !admitted.has(submission.requestId)
    ))
    const rowCount = queue.length + pendingQueue.length
    if (rowCount === 0) return h.el('span').attr('style', 'display: contents')
    // A shrinking queue or a locked Session ends an open edit.
    const editing = model.editing !== null && queueMutable && queue.some(row => row.id === model.editing?.id)
      ? model.editing
      : null
    const interactionActive = queueMutable && (editing !== null || model.busy !== null)
    const expanded = !model.collapsed || interactionActive
    const listVisible = rowCount === 1 || expanded
    const listId = 'dsh-queue-list'
    const actionButton = (key: string, label: string, disabled: boolean, message: QueueDockMessageType,
      icon: View.Content<QueueDockMessageType>, title?: string) =>
      Tooltip(h, {
        key,
        props: { label, side: 'bottom', delayMs: 500, disabled, portal: true },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button.class(css.action).attr('type', 'button').attr('aria-label', label).attr('title', title)
            .attr('disabled', disabled ? 'true' : undefined)
            .on('click', message).children(icon)),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
    const textSummary = (text: string) => props.renderFactorySlot(h, 'conversation.user.text', {
      text, facts: QUEUE_TEXT_FACTS, interactive: false, ellipsis: true,
    })
    const header = (() => {
      if (rowCount <= 1) return null
      const pendingStatus = !listVisible && pendingQueue.length > 0
        ? h.span.class(css.status).attr('role', 'status').children(t('queue.sending'))
        : null
      const chevron = expanded
        ? IconChevronDownOutlineRegular(h, { props: {} })
        : IconChevronUpOutlineRegular(h, { props: {} })
      return h.button.class(css.header).attr('type', 'button').attr('aria-controls', listId)
        .attr('aria-expanded', expanded ? 'true' : 'false').attr('disabled', interactionActive ? 'true' : undefined)
        .on('click', QueueDockMessage.ToggleCollapsed()).children(
          h.span.class(css.lead).attr('aria-hidden', 'true').children(IconQueueOutlineRegular(h, { props: {} })),
          h.span.class(css.count).children(t('queue.count', { n: rowCount })),
          pendingStatus,
          h.span.class(css.chevron).attr('aria-hidden', 'true').children(chevron),
        )
    })()
    return h.div.class(css.dock).attr('data-queue-dock', '').children(
      h.div.class(css.panel).children(
        header,
        h.ul.id(listId).class(css.list).attr('hidden', listVisible ? undefined : '').children(
          listVisible ? queue.map((row) => {
            const attachments = queueAttachments(row.content)
            const text = textOf(row.content)
            const activeEdit = editing?.id === row.id ? editing : null
            const rowContent = (() => {
              if (activeEdit !== null) {
                return InlineEditor(h, {
                  key: `${row.id}:editor`,
                  props: { value: activeEdit.text, label: t('queue.edit') },
                  onEmit: {
                    Changed: ({ value }) => QueueDockMessage.EditChanged({ text: value }),
                    Saved: () => QueueDockMessage.EditSaved(),
                    Cancelled: () => QueueDockMessage.EditCancelled(),
                  },
                })
              }
              const attachmentsView = attachments.length > 0
                ? h.span.class(css.attachments).children(attachments.map((item, index) => item.type === 'image'
                  ? QueueThumb(h, {
                    key: `${item.attachment.attachmentId}:${index}`,
                    props: { attachment: item.attachment, loadImage: props.loadImage, label: t('queue.image') },
                  })
                  : QueueFile(h, item.attachment, t('queue.file', { name: item.attachment.name }))))
                : null
              return [
                attachmentsView,
                h.span.class(css.preview).children(textSummary(textOf(row.content) ?? '')),
              ]
            })()
            const actions = (() => {
              if (!queueMutable) return null
              if (activeEdit !== null) {
                return h.div.class(css.actions).children([
                  actionButton(`${row.id}:save`, t('queue.save'), model.busy !== null || activeEdit.text.trim() === '',
                    QueueDockMessage.EditSaved(), IconCheckOutlineRegular(h, { props: { size: 14 } })),
                  actionButton(`${row.id}:cancel`, t('queue.cancelEdit'), model.busy !== null,
                    QueueDockMessage.EditCancelled(), IconCloseOutlineRegular(h, { props: { size: 14 } })),
                ])
              }
              return h.div.class(css.actions).children([
                actionButton(`${row.id}:edit`, t('queue.edit'), model.busy !== null || text === null,
                  QueueDockMessage.Edit({ id: row.id, text: text ?? '' }), IconEditOutlineRegular(h, { props: { size: 14 } }),
                  text === null ? t('queue.edit.unsupported') : undefined),
                actionButton(`${row.id}:remove`, t('queue.remove'), model.busy !== null,
                  QueueDockMessage.Remove({ id: row.id }), IconTrashOutlineRegular(h, { props: { size: 14 } })),
                actionButton(`${row.id}:steer`, t('queue.steer'), model.busy !== null || !running,
                  QueueDockMessage.Steer({ id: row.id }), IconSendOutlineRegular(h, { props: {} }),
                  running ? undefined : t('queue.steer.unavailable')),
              ])
            })()
            return h.li.key(row.id).class(css.row).children(
              rowCount === 1
                ? h.span.class(css.lead).attr('aria-hidden', 'true').children(IconQueueOutlineRegular(h, { props: {} }))
                : null,
              rowContent,
              actions,
            )
          }) : null,
          pendingQueue.length > 0
            ? pendingQueue.map(submission => h.li.key(submission.requestId).class(css.row, css.pendingRow).attr('data-submission-echo', '').children(
              rowCount === 1
                ? h.span.class(css.lead).attr('aria-hidden', 'true').children(IconQueueOutlineRegular(h, { props: {} }))
                : null,
              submission.attachments.length > 0
                ? h.span.class(css.attachments).children(submission.attachments.map((attachment, index) => attachment.type === 'image'
                  ? h.img.key(`${attachment.value.previewUrl}:${index}`).class(css.thumb)
                    .attr('src', attachment.value.previewUrl).attr('alt', t('queue.image'))
                  : QueueFile(h, attachment.value, t('queue.file', { name: attachment.value.name }))))
                : null,
              h.span.class(css.preview).children(textSummary(submission.text)),
              h.span.class(css.status).attr('role', 'status').children(t('queue.sending')),
              queueMutable
                ? h.div.class(css.actions).children(
                  h.button.class(css.action).attr('type', 'button').attr('aria-label', t('queue.edit'))
                    .attr('title', t('queue.sending')).attr('disabled', 'true').children(IconEditOutlineRegular(h, { props: { size: 14 } })),
                  h.button.class(css.action).attr('type', 'button').attr('aria-label', t('queue.remove'))
                    .attr('title', t('queue.sending')).attr('disabled', 'true').children(IconTrashOutlineRegular(h, { props: { size: 14 } })),
                  h.button.class(css.action).attr('type', 'button').attr('aria-label', t('queue.steer'))
                    .attr('title', t('queue.sending')).attr('disabled', 'true').children(IconSendOutlineRegular(h, { props: {} })),
                )
                : null,
            ))
            : null,
        ),
      ),
    )
  },
})

/** Registers queue actions backed by the session-scoped conversation service. */
export const queueDockEntry = {
  name: 'conversation-queue-dock',
  inject: ['slots', 'conversation', 'sessions', 'uiConversation'],
  apply(ctx: Context): void {
    ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'queue',
      order: 20,
      locale: NS,
      inject: (sessionId: SessionId): QueueDockInjected => {
        const actx = ctx.sessions.scope(sessionId)
        if (actx === undefined) throw new Error(`queue dock: session "${sessionId}" resolved no scope`)
        const conversation = actx.get('conversation')
        if (conversation === undefined) throw new Error('queue dock: conversation service unavailable')
        return {
          updateQueue: (itemId, action) => conversation.updateQueue(itemId, action),
          notify: (level, text) => { conversation.input.for(actx).notify(level, text) },
          loadImage: attachment => ctx.uiConversation.imageUrl(sessionId, attachment),
        }
      },
    }, QueueDock))
  },
}
