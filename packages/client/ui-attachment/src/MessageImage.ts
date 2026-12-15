/** Historical message images: bounded thumbnails, retryable loading, and the original-image lightbox. */
import { Component, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ContextMenuPart, ContextMenuPartFactory } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import {
  IconLoadingOutlineRegular, IconRefreshOutlineRegular, DraggableImage, ImageLightbox, componentProps,
  type FileDragActions, type ImageLightboxProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { MessageImageLabels } from '@deepseek-ai/dsh-client-ui-conversation/client'
import css from './MessageImage.module.css'

export type { MessageImageLabels } from '@deepseek-ai/dsh-client-ui-conversation/client'

/** Loads a Gateway-authorized durable image URL and may expose a cached URL synchronously. */
export type ImageLoader = ((attachment: ImageAttachmentRef) => Promise<string>) & {
  peek?: (attachment: ImageAttachmentRef) => string | undefined
}

/** One gallery entry: a durable admitted reference, or a submission echo's local preview. */
export type MessageImageSpec =
  | {
    readonly attachment: ImageAttachmentRef
    /** Presentation-only name for the thumbnail and lightbox; loading uses the original reference. */
    readonly label?: string
  }
  | {
    readonly preview: {
      readonly url: string
      readonly name?: string
      readonly width?: number
      readonly height?: number
    }
  }

/** Display box for a lone image (DeepSeek Chat rule): long edge 240px with
 * the rendered aspect ratio clamped to [0.25, 4] — the overflow is cropped by
 * `object-fit: cover` — and never upscaled past the image's natural size. The
 * crop anchor keeps the top of very tall images and the left of very wide
 * ones, where the informative content usually starts. */
function singleFit(
  dimensions: { readonly width: number; readonly height: number },
): { width: number; height: number; objectPosition: string } {
  const natural = dimensions.width / dimensions.height
  const ratio = Math.min(4, Math.max(0.25, natural))
  const box = ratio >= 1 ? { width: 240, height: 240 / ratio } : { width: 240 * ratio, height: 240 }
  const scale = Math.min(1, dimensions.width / box.width, dimensions.height / box.height)
  let objectPosition: string
  if (natural < 0.25) objectPosition = 'center top'
  else if (natural > 4) objectPosition = 'left center'
  else objectPosition = 'center'
  return {
    width: Math.max(1, Math.round(box.width * scale)),
    height: Math.max(1, Math.round(box.height * scale)),
    objectPosition,
  }
}

/** Intrinsic dimensions of one gallery entry; a preview's stay unknown until its intake probe resolved. */
function dimensionsOf(image: MessageImageSpec): { readonly width: number; readonly height: number } | undefined {
  if ('attachment' in image) return image.attachment
  return image.preview.width !== undefined && image.preview.height !== undefined
    ? { width: image.preview.width, height: image.preview.height }
    : undefined
}

const MessageImageEvents = UiSchema.TaggedEnum({
  Loaded: { attempt: Schema.Number, url: Schema.String },
  Failed: { attempt: Schema.Number },
  Open: {},
  Close: {},
  Retry: {},
})

/** Messages the image handles internally. */
type MessageImageMessage = typeof MessageImageEvents.Type

/** Props of one gallery image. */
export interface MessageImageProps {
  readonly image: MessageImageSpec
  readonly load: ImageLoader
  readonly variant: 'single' | 'tile' | 'thumbnail'
  readonly fileDrag: FileDragActions
  readonly labels: MessageImageLabels
  readonly contextMenuPart?: ContextMenuPartFactory | undefined
}

interface MessageImageModel {
  readonly loaded: string | null
  readonly error: boolean
  readonly open: boolean
  /** Retry token distinguishing a settled load from a stale earlier attempt. */
  readonly attempt: number
}

const LoadResult = UiSchema.TaggedEnum({
  Loaded: { attempt: Schema.Number, url: Schema.String },
  Failed: { attempt: Schema.Number },
})

/** Run one authorized load attempt and report its settled outcome with the attempt token. */
const MessageLoad = Mount.makeStream('MessageImage.Load', {
  args: {
    attachment: Schema.UndefinedOr(componentProps<ImageAttachmentRef>()),
    load: componentProps<ImageLoader>(),
    attempt: Schema.Number,
  },
}, (_element: HTMLElement, initial, changes) => Stream.callback<typeof LoadResult.Type>(queue =>
  Effect.scoped(Effect.gen(function*() {
    let current = initial
    let generation = 0
    const run = (args: typeof initial): void => {
      const attempt = args.attempt
      if (args.attachment === undefined) return
      const token = ++generation
      const settle = (result: typeof LoadResult.Type): void => {
        if (token === generation) Queue.offerUnsafe(queue, result)
      }
      try {
        void args.load(args.attachment).then(
          (url) => { settle(LoadResult.Loaded({ attempt, url })) },
          () => { settle(LoadResult.Failed({ attempt })) },
        )
      } catch {
        settle(LoadResult.Failed({ attempt }))
      }
    }
    run(current)
    yield* Effect.addFinalizer(() => Effect.sync(() => { generation += 1 }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      const changed = next.attachment !== current.attachment
        || next.load !== current.load
        || next.attempt !== current.attempt
      current = next
      if (changed) run(current)
    }))
    return Component.noop
  }))))

/**
 * Compact history renderer with retryable loading and click-to-open original
 * preview. A lone image renders at its `singleFit` size; an image among
 * several renders as a fixed 64px square tile. The preview arm displays its
 * local URL directly — no loader round-trip, no failure/retry surface.
 * List thumbnails use status icons with localized tooltips and accessible names.
 */
export const MessageImage = Html.component({
  name: 'MessageImage',
  props: componentProps<MessageImageProps>(),
  model: componentProps<MessageImageModel>(),
  message: MessageImageEvents,
}).make({
  init: ($) => {
    const props = $.props
    const attachment = 'attachment' in props.image ? props.image.attachment : undefined
    return {
      loaded: attachment === undefined ? null : (props.load.peek?.(attachment) ?? null),
      error: false,
      open: false,
      attempt: 0,
    }
  },
  update: ($, message) => {
    const attachment = 'attachment' in $.props.image ? $.props.image.attachment : undefined
    switch (message._tag) {
      case 'Loaded':
        return message.attempt === $.model.attempt
          ? { ...$.model, loaded: message.url, error: false }
          : $.model
      case 'Failed':
        return message.attempt === $.model.attempt ? { ...$.model, error: true } : $.model
      case 'Open':
        return !$.model.error && ('preview' in $.props.image || $.model.loaded !== null)
          ? { ...$.model, open: true }
          : $.model
      case 'Close':
        return { ...$.model, open: false }
      case 'Retry':
        return {
          ...$.model,
          error: false,
          loaded: attachment === undefined ? null : ($.props.load.peek?.(attachment) ?? null),
          attempt: $.model.attempt + 1,
        }
    }
  },
  view: (h, model) => {
    const props = h.props
    const preview = 'preview' in props.image ? props.image.preview : undefined
    const attachment = 'attachment' in props.image ? props.image.attachment : undefined
    const dimensions = dimensionsOf(props.image)
    let fit: { width: number; height: number; objectPosition: string } | undefined
    if (props.variant === 'single') {
      // A preview whose intake probe has not resolved sizes as a square crop;
      // the durable replacement restores the exact fit.
      fit = dimensions === undefined
        ? { width: 240, height: 240, objectPosition: 'center' }
        : singleFit(dimensions)
    }
    const src = preview?.url ?? model.loaded
    const label = ('attachment' in props.image ? props.image.label : undefined)
      ?? preview?.name ?? attachment?.name ?? props.labels.image
    const mediaTypeProp = attachment === undefined ? {} : { mediaType: attachment.mediaType }
    const target = src === null
      ? undefined
      : {
        kind: 'image' as const,
        value: {
          url: src, name: label,
          ...mediaTypeProp,
        },
      }
    // The feature factory and the primitive decorator type the same builder but
    // expose different requirement generics; this is the one bridge between them.
    const lightboxPart = props.contextMenuPart as ImageLightboxProps['contextMenuPart']
    const loadingThumbnail = props.variant === 'thumbnail' && src === null
    const loadingAttr = loadingThumbnail ? 'true' : undefined
    const loadingContent = loadingThumbnail ? IconLoadingOutlineRegular(h, { props: { className: css.spinner } }) : props.labels.loading
    const frameStyle = fit === undefined ? {} : { objectPosition: fit.objectPosition }
    if (model.error) {
      return h.button
        .class(css.error)
        .attr('type', 'button')
        .attr('data-variant', props.variant)
        .attr('title', props.variant === 'thumbnail' ? props.labels.loadFailed : undefined)
        .attr('aria-label', props.variant === 'thumbnail' ? props.labels.loadFailed : undefined)
        .on('click', MessageImageEvents.Retry())
        .children(
          props.variant === 'thumbnail'
            ? h.span.attr('aria-hidden', 'true').children(IconRefreshOutlineRegular(h, { props: {} }))
            : props.labels.loadFailed,
        )
    }
    const rawFrame = h.button
      .class(css.frame)
      .attr('type', 'button')
      .attr('data-variant', props.variant)
      .attr('title', loadingThumbnail ? props.labels.loading : props.labels.open)
      .attr('aria-label', loadingThumbnail ? props.labels.loading : props.labels.openNamed(label))
      .attr('aria-busy', loadingThumbnail ? 'true' : undefined)
      .on('click', MessageImageEvents.Open())
      .children(
        src === null
          ? h.span.class(css.loading).attr('aria-hidden', loadingAttr).children(loadingContent)
          : DraggableImage(h, {
            fileDrag: props.fileDrag, src, alt: label,
            name: preview?.name ?? attachment?.name ?? 'image',
          }).style(frameStyle),
      )
    const decorate: ContextMenuPart | undefined = props.contextMenuPart?.(target)
    const frame = decorate === undefined ? rawFrame : decorate(rawFrame)
    // The frame may already carry the context-menu trigger mount from its
    // decorator; this wrapper keeps the attachment load as its own mount.
    return h.span.style({ display: 'contents' })
      .onMount(MessageLoad({ attachment, load: props.load, attempt: model.attempt })
        .pipe(Mount.map((result): MessageImageMessage => result._tag === 'Loaded'
          ? MessageImageEvents.Loaded({ attempt: result.attempt, url: result.url })
          : MessageImageEvents.Failed({ attempt: result.attempt }))))
      .children(
        (fit === undefined ? frame : frame.style({ width: `${String(fit.width)}px`, height: `${String(fit.height)}px` }))
          .key('frame'),
        model.open && src !== null
          ? ImageLightbox(h, {
            key: 'lightbox',
            props: {
              src, alt: label, labels: props.labels.lightbox,
              contextMenuPart: lightboxPart,
              contextMenuTarget: target,
              contextMenuProps: { tabIndex: 0 },
            },
            onEmit: { RequestedClose: () => MessageImageEvents.Close() },
          })
          : null,
      )
  },
})

/**
 * Wrapping image group shared by user and assistant history: a lone image
 * renders large unless its owner requests compact tiles or contained list thumbnails.
 * @param h - native builder for the consuming component's messages.
 * @param props - images, loader, alignment and layout hints, copy, and gestures.
 * @returns the aligned group, or an empty span without images.
 */
export function ImageGallery<Msg>(h: Html.H<Msg>, props: {
  images: readonly MessageImageSpec[]
  load: ImageLoader
  align: 'start' | 'end'
  compact?: boolean
  thumbnail?: boolean
  fileDrag: FileDragActions
  labels: MessageImageLabels
  contextMenuPart?: ContextMenuPartFactory | undefined
}): View.Content<Msg> {
  if (props.images.length === 0) return h.span.attr('hidden', '')
  let variant: 'thumbnail' | 'tile' | 'single'
  if (props.thumbnail) variant = 'thumbnail'
  else if (props.compact === true || props.images.length > 1) variant = 'tile'
  else variant = 'single'
  return h.div.class(css.gallery).attr('data-align', props.align).children(
    ...props.images.map((image, index) => MessageImage(h, {
      key: `${'attachment' in image ? image.attachment.attachmentId : image.preview.url}:${String(index)}`,
      props: {
        image,
        load: props.load,
        variant,
        fileDrag: props.fileDrag,
        labels: props.labels,
        contextMenuPart: props.contextMenuPart,
      },
    })),
  )
}
