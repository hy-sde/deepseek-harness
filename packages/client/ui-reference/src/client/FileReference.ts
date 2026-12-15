/** File navigation feedback belongs to the individual inline reference that requested it. */
import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead, createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { Button, componentProps, Modal, ReferenceChip, UserTextRun } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'
import type { PathPresence } from './path-presence.ts'
import type {} from './user-text-rules.ts'

/** Host-confirmed presence of mention paths in the rendering Session. */
export interface PathPresenceInjected {
  readonly keyedSources: {
    /** Presence of one decoded mention path; subscribing starts its Host stat. */
    readonly pathPresence: (path: string) => HostObservable<PathPresence | undefined>
  }
}

/** Session-authorized synchronous navigation; document reading belongs to the preview host. */
export interface FileReferenceInjected extends PathPresenceInjected {
  /**
   * Open or reveal a file in the current Sidebar using the originating Session's authority.
   * @param path - decoded path from the reference.
   * @throws if navigation fails; the reference keeps a local retry/close dialog.
   */
  readonly openFile: (path: string) => void
  /** Resolve a reference from the live workspace root. @param path - Reference path. @returns Host path. */
  readonly resolveFilePath: (path: string) => string
}

/** Props the renderer binds for one inline file reference. */
export type FileReferenceProps = ComposedProps<'conversation.user.text.node', 'file', never, undefined, FileReferenceInjected, never, typeof NS>

type FolderReferenceProps = ComposedProps<'conversation.user.text.node', 'folder', never, undefined, PathPresenceInjected>

const FilePresence = atomRead('FileReference.presence', (presence: PathPresence | undefined) => presence)
const FolderPresence = atomRead('FolderReference.presence', (presence: PathPresence | undefined) => presence)

const FileMessage = UiSchema.TaggedEnum({
  Open: {},
  FailedShown: { path: Schema.NullOr(Schema.String) },
  Close: {},
})

/** Failure publication shared by the chip's activation callback and the component. */
interface FileFailureModel {
  readonly failed: SnapshotStore<string | null>
  readonly failedPath: string | null
}

function failureSubscription(failed: SnapshotStore<string | null>) {
  return Subscription.make('FileReference.failure', Stream.callback<string | null>(queue => Effect.acquireRelease(
    Effect.sync(() => {
      const publish = (value: string | null): void => { Queue.offerUnsafe(queue, value) }
      publish(failed.getSnapshot())
      const un = failed.subscribe(() => { publish(failed.getSnapshot()) })
      return un
    }),
    unsubscribe => Effect.sync(unsubscribe),
  )).pipe(Stream.map(path => FileMessage.FailedShown({ path }))))
}

/**
 * Render a file chip once the Host confirms its path exists, and contain synchronous navigation failures without hiding the reference.
 */
export const FileReference = Html.component({
  name: 'FileReference',
  props: componentProps<FileReferenceProps>(),
  model: componentProps<FileFailureModel>(),
  message: FileMessage,
  reads: { presence: { owner: FilePresence, select: (_model, props) => props.keyedSources.pathPresence(props.node.data.path) } },
}).make({
  init: () => ({ failed: createSnapshotStore<string | null>(null), failedPath: null }),
  update: ($, message) => {
    // The failure store is the single failure source the subscription mirrors;
    // every navigation outcome writes it so a later failure still notifies.
    if (message._tag === 'Open') {
      try {
        $.props.openFile($.props.node.data.path)
        $.model.failed.set(null)
      } catch {
        $.model.failed.set($.props.node.data.path)
      }
      return $.model
    }
    if (message._tag === 'Close') $.model.failed.set(null)
    return $.set({ ...$.model, failedPath: message._tag === 'FailedShown' ? message.path : null })
  },
  subscriptions: ({ model }) => [failureSubscription(model.failed)],
  view: (h, model) => {
    const { node, raw, interactive, t } = h.props
    if (h.reads.presence !== 'present') return UserTextRun(h, { text: raw })
    const { path, label } = node.data
    // Resolve at gesture time: the workspace root can move while the chip is mounted.
    const target = interactive
      ? () => ({ kind: 'file' as const, value: { sessionId: h.props.sessionId, path: h.props.resolveFilePath(path) } })
      : undefined
    const chip = ReferenceChip(h, {
      appearance: 'file',
      label,
      title: raw,
      ...interactive ? {
        onActivate: () => {
          try {
            h.props.openFile(path)
            model.failed.set(null)
          } catch {
            model.failed.set(path)
          }
        },
      } : {},
    })
    const decorate = h.props.contextMenuPart
    const decorated = decorate === undefined ? chip : decorate(target)(
      chip as Html.Element<typeof FileMessage.Type, never, Html.Events, HTMLElement>,
    )
    if (!interactive) return decorated
    return h.span.style({ display: 'contents' }).children(
      decorated,
      Modal(h, {
        props: {
          open: model.failedPath === path,
          closeLabel: t('fileOpen.close'),
          title: t('fileOpen.title'),
          description: t('fileOpen.failed', { path }),
        },
        onEmit: { RequestedClose: () => ({ _tag: 'Close' }) },
        slots: {
          footer: [
            Button(h, { variant: 'outline' }).attr('type', 'button')
              .on('click', { _tag: 'Close' }).children(t('fileOpen.close')),
            Button(h, { variant: 'primary' }).attr('type', 'button')
              .on('click', { _tag: 'Open' }).children(t('fileOpen.retry')),
          ],
        },
      }),
    )
  },
})

/**
 * Render a directory as a label once the Host confirms its path exists, even when the containing text permits file navigation.
 */
export const FolderReference = Html.component({
  name: 'FolderReference',
  props: componentProps<FolderReferenceProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { presence: { owner: FolderPresence, select: (_model, props) => props.keyedSources.pathPresence(props.node.data.path) } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.reads.presence === 'present'
    ? ReferenceChip(h, { appearance: 'folder', label: h.props.node.data.label, title: h.props.raw })
    : UserTextRun(h, { text: h.props.raw }),
})
