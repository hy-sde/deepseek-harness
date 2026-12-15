/** Composer attachment rail: draft image/file cards, upload states, drop intake, and original preview. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import type {
  ComposerAttachment, ComposerAttachmentsProps, ComposerImageAttachment, DraftFileUpload,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  IconCloseFillRegular, IconRefreshOutlineRegular, IconWarningOutlineRegular, Tooltip,
  ImageLightbox, componentProps, type ImageLightboxLabels,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsRenderFactories, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import { AttachmentRail } from '../AttachmentRail.ts'
import { DropOverlay } from '../DropOverlay.ts'
import { FileCard } from '../FileCard.ts'
import { attachmentRailLabels, dropOverlayLabels, fileCardLabels, lightboxLabels } from './labels.ts'
import { installDocumentDropEvents } from './drop-events.ts'
import css from './ComposerAttachments.module.css'

/** File transfer lookup injected by this attachment implementation. */
export interface ComposerAttachmentsInjected {
  readonly readFileDrag: (transfer: DataTransfer) => File | undefined
}

/** The owner share and locale seat the attachment rail reads from its slot props. */
type ComposerAttachmentsInput = ComposerAttachmentsProps & PropsRenderSlots<never> & PropsRenderFactories
  & InjectFace<ComposerAttachmentsInjected>

/** Local copy one draft image resolves from the conversation namespace. */
interface ComposerImageLabels {
  readonly pending: string
  readonly openOriginal: string
  readonly original: string
  readonly uploadFailed: string
  readonly lightbox: ImageLightboxLabels
  readonly retry: (name: string) => string
  readonly remove: (name: string) => string
}

const ComposerEvents = UiSchema.TaggedEnum({
  DragActive: { active: Schema.Boolean },
})

/** Messages the composer attachment rail handles internally. */
type ComposerMessage = typeof ComposerEvents.Type

interface ComposerImageItemProps {
  readonly attachment: ComposerImageAttachment
  readonly upload: DraftFileUpload | undefined
  readonly name: string
  readonly refusal: string | undefined
  readonly labels: ComposerImageLabels
  readonly onRemove: () => void
  readonly onRetry: () => void
}

const ImageItemEvents = UiSchema.TaggedEnum({ Open: {}, Close: {} })

/**
 * One draft image: its thumbnail, uploading progress, retry or refusal
 * affordance, removal control, and its own original-image lightbox. The item
 * is keyed by attachment id, so removing the draft unmounts the preview.
 */
const ComposerImageItem = Html.component({
  name: 'ComposerImageItem',
  props: componentProps<ComposerImageItemProps>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: ImageItemEvents,
}).make({
  init: () => ({ open: false }),
  update: (_$, message) => message._tag === 'Open'
    ? { open: true }
    : { open: false },
  view: (h, model) => {
    const props = h.props
    const { attachment, upload, name, refusal, labels } = props
    const uploading = upload?.status === 'uploading'
    const thumbnail = (() => {
      if (refusal !== undefined) {
        return Tooltip(h, {
          key: 'thumbnail',
          props: { label: refusal, side: 'top', delayMs: 300, portal: true, openOnClick: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.button
              .class(css.thumbnail, css.thumbnailFailed, css.thumbnailRefused)
              .attr('type', 'button')
              .attr('aria-label', refusal)
              .children(
                h.img.attr('src', attachment.previewUrl).attr('alt', ''),
                h.span.class(css.failureGlyph).attr('aria-hidden', 'true').children(
                  IconWarningOutlineRegular(h, { props: { size: 16 } }),
                ),
              )),
            tip.open ? tip.popup(h.span) : null,
          ),
        })
      }
      if (upload?.status === 'error') {
        return Tooltip(h, {
          key: 'thumbnail',
          props: { label: labels.uploadFailed, side: 'top', delayMs: 300, portal: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.button
              .class(css.thumbnail, css.thumbnailFailed)
              .attr('type', 'button')
              .attr('aria-label', labels.retry(name))
              .on('click', () => { props.onRetry(); return undefined })
              .children(
                h.img.attr('src', attachment.previewUrl).attr('alt', ''),
                h.span.class(css.failureGlyph).attr('aria-hidden', 'true').children(
                  IconRefreshOutlineRegular(h, { props: { size: 16 } }),
                ),
              )),
            tip.open ? tip.popup(h.span) : null,
          ),
        })
      }
      return h.button
        .key('thumbnail')
        .class(css.thumbnail)
        .attr('type', 'button')
        .attr('title', labels.openOriginal)
        .attr('aria-busy', uploading ? 'true' : 'false')
        .on('click', ImageItemEvents.Open())
        .children(h.img.attr('src', attachment.previewUrl).attr('alt', name))
    })()
    let progress: number | undefined
    if (upload?.status === 'uploading' && upload.total !== undefined && upload.total > 0) {
      progress = Math.min(1, upload.loaded / upload.total)
    }
    const progressBar = progress === undefined
      ? h.span.class(css.progressBar)
      : h.span.class(css.progressBar).style({ width: `${String(progress * 100)}%` })
    return h.div.class(css.imageItem).children(
      thumbnail,
      uploading
        ? h.span.key('progress').class(css.progressTrack).attr('aria-hidden', 'true').children(progressBar)
        : null,
      h.button
        .key('remove')
        .class(css.remove)
        .attr('type', 'button')
        .attr('aria-label', labels.remove(name))
        .on('click', () => { props.onRemove(); return undefined })
        .children(IconCloseFillRegular(h, { props: { size: 12 } })),
      model.open
        ? ImageLightbox(h, {
          key: 'lightbox',
          props: {
            src: attachment.previewUrl,
            alt: attachment.file.name || labels.original,
            labels: labels.lightbox,
          },
          onEmit: (event: { readonly _tag: string }) => event._tag === 'RequestedClose'
            ? ImageItemEvents.Close()
            : undefined,
        })
        : null,
    )
  },
})

const DropArgs = Schema.Struct({
  canAcceptDrop: Schema.Boolean,
  onAddFiles: componentProps<ComposerAttachmentsProps['onAddFiles']>(),
  readFileDrag: componentProps<ComposerAttachmentsInjected['readFileDrag']>(),
})

/**
 * Install this attachment view's document listeners and report whether a
 * file drag is over the page. Owner callbacks can change after mount; the
 * listeners are rebound when any of them does.
 */
const DocumentDrop = Mount.makeStream('ComposerAttachments.Drop', { args: DropArgs }, (_element: HTMLElement, initial, changes) =>
  Stream.callback<ComposerMessage>(queue => Effect.scoped(Effect.gen(function*() {
    const depth = { current: 0 }
    let active = false
    let dispose = (): void => {}
    const install = (args: typeof initial): void => {
      dispose()
      dispose = installDocumentDropEvents(args.canAcceptDrop, args.onAddFiles, depth, (next) => {
        if (next === active) return
        active = next
        Queue.offerUnsafe(queue, ComposerEvents.DragActive({ active: next }))
      }, args.readFileDrag)
    }
    install(initial)
    yield* Effect.addFinalizer(() => Effect.sync(() => { dispose() }))
    let current = initial
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      const rebound = next.canAcceptDrop !== current.canAcceptDrop
        || next.onAddFiles !== current.onAddFiles
        || next.readFileDrag !== current.readFileDrag
      current = next
      if (rebound) install(current)
    }))
    return Component.noop
  }))))

/**
 * Draft image previews, pending-file cards, drop target, and original-image
 * preview. The rail renders only while drafts exist; the drop invitation is
 * a body portal shown only during a foreign file drag.
 */
export const ComposerAttachments = Html.component({
  name: 'ComposerAttachments',
  props: componentProps<ComposerAttachmentsInput>(),
  model: Schema.Struct({ dragActive: Schema.Boolean }),
  message: ComposerEvents,
}).make({
  init: () => ({ dragActive: false }),
  update: ($, message) => ({ ...$.model, dragActive: message.active }),
  view: (h, model) => {
    const props = h.props
    const t = props.t
    const byId = new Map<string, ComposerAttachment>(
      props.attachments.map(attachment => [String(attachment.id), attachment]),
    )
    const imageLabels: ComposerImageLabels = {
      pending: t('image.pending'),
      openOriginal: t('image.openOriginal'),
      original: t('image.original'),
      uploadFailed: t('file.uploadFailed'),
      lightbox: lightboxLabels(t),
      retry: name => t('file.retry', { name }),
      remove: name => t('image.remove', { name }),
    }
    return h.div
      .style({ display: 'contents' })
      .onMount(DocumentDrop({
        canAcceptDrop: props.canAcceptDrop,
        onAddFiles: props.onAddFiles,
        readFileDrag: props.readFileDrag,
      }).pipe(Mount.map((message: ComposerMessage) => message)))
      .children(
        model.dragActive
          ? DropOverlay(h, {
            key: 'drop-overlay',
            props: {
              disabled: !props.canAcceptDrop,
              labels: dropOverlayLabels(t, props.canAcceptDrop, props.dropLimits),
            },
          })
          : null,
        props.attachments.length === 0
          ? null
          : h.div.class(css.rail).children(
            AttachmentRail(h, {
              key: 'rail',
              props: {
                items: props.attachments.map(attachment => ({ id: attachment.id })),
                labels: attachmentRailLabels(t),
                renderItem: (rail, item) => {
                  const attachment = byId.get(item.id)
                  if (attachment === undefined) return rail.span.attr('hidden', '')
                  if (attachment.kind === 'file') {
                    const upload = props.uploads[attachment.id]
                    let fileState: 'uploading' | 'ready' | 'error'
                    if (upload === undefined || upload.status === 'uploading') fileState = 'uploading'
                    else if (upload.status === 'ready') fileState = 'ready'
                    else fileState = 'error'
                    return FileCard(rail, {
                      identity: attachment.id,
                      name: attachment.file.name || t('file.label'),
                      bytes: attachment.file.size,
                      state: fileState,
                      ...upload?.status === 'uploading' && upload.total !== undefined && upload.total > 0
                        ? { progress: upload.loaded / upload.total }
                        : {},
                      labels: fileCardLabels(t, attachment.file.name),
                      onRemove: () => { props.onRemoveAttachment(attachment.id) },
                      onRetry: () => { props.onRetryFile(attachment.id) },
                    })
                  }
                  // An uploading image shows its progress; a failed upload turns the thumbnail into its
                  // retry control, except one the Host refused, which explains why and leaves removal as
                  // the way out. The refusal is the only explanation of its warning, so a tap pins it.
                  const upload = props.uploads[attachment.id]
                  const name = attachment.file.name || t('image.pending')
                  const refusal = upload?.status === 'error' && upload.reason !== undefined
                    ? props.uploadFailureText(upload.reason)
                    : undefined
                  return ComposerImageItem(rail, {
                    key: attachment.id,
                    props: {
                      attachment,
                      upload,
                      name,
                      refusal,
                      labels: imageLabels,
                      onRemove: () => { props.onRemoveAttachment(attachment.id) },
                      onRetry: () => { props.onRetryFile(attachment.id) },
                    },
                  })
                },
              },
            }),
          ),
      )
  },
})
