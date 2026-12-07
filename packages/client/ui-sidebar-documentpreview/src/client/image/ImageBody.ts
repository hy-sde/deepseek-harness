import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Complete image bytes rendered in a shared zoom viewport. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Atom } from 'effect/reactivity'
import { UiAtom } from '@effect/ui'
import { DraggableImage, componentProps, type FileDragActions } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ContextMenuPartFactory, ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { bindImagePan } from './pan.ts'
import type { PropsLocale, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import { pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { DocumentPreviewProps } from '../contract/document.ts'
import { LoadingIndicator } from '@deepseek-ai/dsh-client-ui-primitives'
import { hostFileOf } from '../rpc.ts'
import { ZoomViewport, zoomSurfaceClass } from '../contract/zoom/ZoomViewport.ts'
import { DEFAULT_ZOOM, type ZoomInjected, type ZoomStore } from '../contract/zoom/store.ts'
import type { ZoomLabels, ZoomPreference } from '../contract/zoom/types.ts'
import type {} from './locales.ts'
import css from './ImageBody.module.css'

const IMAGE_MEDIA_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
} as const

type ImageMediaType = typeof IMAGE_MEDIA_TYPES[keyof typeof IMAGE_MEDIA_TYPES]

/** Image-only operations injected alongside the shared zoom lifecycle. */
export interface ImageBodyInjected extends ZoomInjected {
  readonly fileDrag: FileDragActions
}

/** Standard document props plus the image renderer's dictionary. */
export type ImageBodyProps = DocumentPreviewProps & PropsLocale<'sidebarImage'> & PropsStore<ZoomStore> & ImageBodyInjected

type ImageSource =
  | { readonly kind: 'ready'; readonly data: Uint8Array<ArrayBuffer>; readonly mediaType: ImageMediaType; readonly url: string; readonly file: File }
  | { readonly kind: 'failed'; readonly data: Uint8Array<ArrayBuffer>; readonly mediaType: ImageMediaType }

/**
 * Resolve a supported filename to the media type assigned to its Blob.
 * @param path - decoded workspace file path.
 * @returns the image media type, or undefined for an unregistered suffix.
 */
export function imageMediaType(path: string): ImageMediaType | undefined {
  const normalized = path.replaceAll('\\', '/')
  const name = normalized.slice(normalized.lastIndexOf('/') + 1).toLowerCase()
  const extension = name.slice(name.lastIndexOf('.') + 1) as keyof typeof IMAGE_MEDIA_TYPES
  return IMAGE_MEDIA_TYPES[extension]
}

/** One tab's zoom preference. */
const ZoomPreferenceRead = UiAtom.family(propsFamily((props: ImageBodyProps) => Atom.map(props.store,
  state => state.byTab[props.tabId] ?? DEFAULT_ZOOM)), {
  name: 'sidebarImage/zoom',
})

const ImageMessage = UiSchema.TaggedEnum({
  Ready: {
    data: componentProps<Uint8Array<ArrayBuffer>>(),
    mediaType: Schema.String,
    url: Schema.String,
    file: componentProps<File>(),
  },
  Failed: {
    data: componentProps<Uint8Array<ArrayBuffer>>(),
    mediaType: Schema.String,
  },
})

const ImageSourceMount = Mount.makeStream('ImageBody.Source', {
  args: {
    data: componentProps<Uint8Array<ArrayBuffer>>(),
    mediaType: Schema.String,
    path: Schema.String,
  },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof ImageMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  void node
  let url: string | undefined
  const open = (data: Uint8Array<ArrayBuffer>, mediaType: ImageMediaType, path: string): void => {
    if (url !== undefined) URL.revokeObjectURL(url)
    try {
      const file = new File([data], pathPartsOf(path).name, { type: mediaType })
      url = URL.createObjectURL(file)
      Queue.offerUnsafe(queue, ImageMessage.Ready({ data, mediaType, url, file }))
    } catch {
      url = undefined
      Queue.offerUnsafe(queue, ImageMessage.Failed({ data, mediaType }))
    }
  }
  open(initial.data, initial.mediaType as ImageMediaType, initial.path)
  yield* Effect.addFinalizer(() => Effect.sync(() => { if (url !== undefined) URL.revokeObjectURL(url) }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.data !== initial.data || next.mediaType !== initial.mediaType || next.path !== initial.path) {
      open(next.data, next.mediaType as ImageMediaType, next.path)
    }
  }))
  return Component.noop
}))))

const LoadedMessage = UiSchema.TaggedEnum({
  Loaded: { width: Schema.Number },
  Failed: {},
})

const ImageObserve = Mount.makeStream('ImageBody.Observe', {
  args: { url: Schema.String },
}, (node: HTMLElement, _initial, _changes) => Stream.callback<typeof LoadedMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  const image = node.querySelector<HTMLImageElement>('[data-document-image]')
  if (image === null) return
  const release = bindImagePan(image)
  const loaded = (): void => { Queue.offerUnsafe(queue, LoadedMessage.Loaded({ width: image.naturalWidth })) }
  const failed = (): void => { Queue.offerUnsafe(queue, LoadedMessage.Failed()) }
  image.addEventListener('load', loaded)
  image.addEventListener('error', failed)
  if (image.complete && image.naturalWidth > 0) loaded()
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    release()
    image.removeEventListener('load', loaded)
    image.removeEventListener('error', failed)
  }))
  yield* Effect.never
  return Component.noop
}))))

/** Props of the blob-backed image once its URL exists. */
interface LoadedImageProps {
  readonly url: string
  readonly name: string
  readonly file: () => File
  readonly resourceAddress: string
  readonly preference: ZoomPreference
  readonly onPreference: (preference: ZoomPreference) => void
  readonly labels: ZoomLabels
  readonly signal: AbortSignal
  readonly scrollportRef: (node: HTMLElement | null) => void
  readonly fileDrag: FileDragActions
  readonly contextMenu: ContextMenuPartFactory
  readonly context: ContextMenuTarget
  readonly t: PropsLocale<'sidebarImage'>['t']
}

const LoadedImage = Html.component({
  name: 'ImageBody.Loaded',
  props: componentProps<LoadedImageProps>(),
  model: Schema.Struct({ state: Schema.Literals(['loading', 'ready', 'failed']), width: Schema.UndefinedOr(Schema.Number) }),
  message: LoadedMessage,
  slots: ['content'],
}).make({
  init: () => ({ state: 'loading' as const, width: undefined }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Loaded': return { state: 'ready' as const, width: message.width }
      case 'Failed': return { ...$.model, state: 'failed' as const }
    }
  },
  view: (h, model) => {
    const props = h.props
    const image = props.contextMenu(props.context)(
      h.span.style({ display: 'contents' }).children(
        DraggableImage(h, {
          fileDrag: props.fileDrag,
          resourceAddress: props.resourceAddress,
          src: props.url,
          name: props.name,
          alt: props.t('preview', { name: props.name }),
          className: css.image,
          decoding: 'async',
          referrerPolicy: 'no-referrer',
        }).attr('data-document-image', ''),
      ),
    )
    return ZoomViewport(h, {
      props: {
        preference: props.preference,
        intrinsicWidth: model.width,
        horizontalInset: 24,
        labels: props.labels,
        signal: props.signal,
        scrollportRef: props.scrollportRef,
        onPreference: props.onPreference,
      },
      slots: {
        content: h.div.class(css.frame).attr('data-image-preview', '').onMount(ImageObserve({ url: props.url })).children(
          model.state === 'loading' ? LoadingIndicator(h, { label: props.t('loading') }) : null,
          model.state === 'failed' ? h.p.class(css.status).attr('role', 'alert').children(props.t('failed')) : null,
          h.div
            .class(css.surface, zoomSurfaceClass)
            .attr('data-document-zoom-surface', '')
            .style({ '--document-zoom-width': `${model.width ?? 0}px` })
            .attr('hidden', model.state !== 'ready' ? 'hidden' : undefined)
            .children(image),
        ) as never,
      },
    })
  },
})

/**
 * Present complete image bytes with fit-width and fixed-scale viewing.
 */
export const ImageBody = Html.component({
  name: 'ImageBody',
  props: componentProps<ImageBodyProps>(),
  model: componentProps<{ source: ImageSource | undefined }>(),
  message: ImageMessage,
  reads: { preference: { owner: ZoomPreferenceRead, select: (_model, props) => props } },
}).make({
  init: () => ({ source: undefined }),
  update: (_$, message) => {
    switch (message._tag) {
      case 'Ready': return { source: { kind: 'ready', data: message.data, mediaType: message.mediaType as ImageMediaType, url: message.url, file: message.file } }
      case 'Failed': return { source: { kind: 'failed', data: message.data, mediaType: message.mediaType as ImageMediaType } }
    }
  },
  view: (h, model) => {
    const props = h.props
    const path = hostFileOf(props.resourceAddress).path
    const mediaType = imageMediaType(path)
    const data = props.content.kind === 'bytes' ? props.content.data : undefined
    if (data === undefined || mediaType === undefined) {
      return h.p.class(css.status).attr('role', 'alert').children(props.t('unsupported'))
    }
    const source = model.source
    const labels: ZoomLabels = {
      controls: props.t('zoomControls'), menu: props.t('zoomMenu'), out: props.t('zoomOut'), into: props.t('zoomIn'),
      fitWidth: props.t('zoomFitWidth'), value: percent => props.t('zoomValue', { percent }),
    }
    if (source === undefined || source.data !== data || source.mediaType !== mediaType) {
      return h.div
        .style({ display: 'contents' })
        .onMount(ImageSourceMount({ data, mediaType, path }))
        .children(LoadingIndicator(h, { label: props.t('loading') }))
    }
    if (source.kind === 'failed') return h.p.class(css.status).attr('role', 'alert').children(props.t('failed'))
    const { name } = pathPartsOf(path)
    const target: ContextMenuTarget = { kind: 'image', value: { sessionId: props.sessionId, path, url: source.url, mediaType } }
    return LoadedImage(h, {
      key: source.url,
      props: {
        url: source.url,
        name,
        file: () => source.file,
        resourceAddress: props.resourceAddress,
        preference: h.reads.preference,
        onPreference: (value) => { props.actions.zoom(props.tabId, value) },
        labels,
        signal: props.signal,
        scrollportRef: props.scrollportRef,
        fileDrag: props.fileDrag,
        contextMenu: props.contextMenuPart ?? (() => builder => builder),
        context: target,
        t: props.t,
      },
    })
  },
})
