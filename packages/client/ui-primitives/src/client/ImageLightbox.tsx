/** Full-viewport image viewer that renders through a body-level portal. */
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { IconCloseOutlineRegular } from './icons/index.ts'
import { componentProps } from './props.ts'
import { menuPopupSelector } from './useModalLayer.ts'
import css from './ImageLightbox.module.css'

/** Lightbox strings the owner resolves from its own locale namespace. */
export interface ImageLightboxLabels {
  /** Accessible name of the preview dialog. */
  dialog: string
  /** Accessible label of the close control. */
  close: string
}

/** Dismissal requests the lightbox reports to its consumer. */
export const ImageLightboxEvents = UiSchema.TaggedEnum({
  RequestedClose: {},
})

/** The events the lightbox reports to its owner. */
export type ImageLightboxEvent = typeof ImageLightboxEvents.Type

/** The image object a context menu opens from the lightbox. */
export interface ImageContextMenuTarget {
  readonly kind: 'image'
  readonly value: {
    readonly url: string
    readonly name?: string
    readonly mediaType?: string
    readonly path?: string
  }
}

/** The real image builder a context-menu decorator receives. */
export type ImageContextMenuElement = Html.Element<never, never, Html.EventsOf<'img'>, HTMLImageElement, 'img'>

/** Adds the caller-owned menu gesture to the real image element without a wrapper. */
export type ContextMenuPart = (builder: ImageContextMenuElement) => ImageContextMenuElement

/** Binds an image target to the owning context-menu factory. */
export interface ContextMenuPartFactory {
  (target: ImageContextMenuTarget | (() => ImageContextMenuTarget) | undefined): ContextMenuPart
}

/** Props of the document-level original-image preview. */
export interface ImageLightboxProps {
  /** The original image URL. */
  readonly src: string
  /** The image's alt text. */
  readonly alt: string
  /** Dialog and close-control strings. */
  readonly labels: ImageLightboxLabels
  /** Optional context-menu decorator for the real image element. */
  readonly contextMenuPart?: ContextMenuPartFactory | undefined
  /** Target the decorator opens; defaults to this image URL. */
  readonly contextMenuTarget?: ImageContextMenuTarget | undefined
  /** Optional original-image gesture bindings. */
  readonly contextMenuProps?:
  | {
    readonly onContextMenu?: (event: MouseEvent) => void
    readonly onKeyDown?: (event: KeyboardEvent) => void
    readonly tabIndex?: number
  }
  | undefined
}

const ImageLightboxPortal = Mount.makeStream('ImageLightbox.Portal', {
  args: { props: componentProps<ImageLightboxProps>() },
}, (host: HTMLElement, _initial, changes) =>
  Stream.callback<ImageLightboxEvent>(queue => Effect.scoped(Effect.gen(function*() {
    let backdrop: HTMLElement | undefined
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        window.removeEventListener('keydown', onKeyDown, true)
        backdrop?.remove()
        restore?.focus()
      }))
    const restore = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // A portaled image menu owns Escape and Tab until it returns focus.
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented || document.activeElement?.closest(menuPopupSelector) !== null) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        Queue.offerUnsafe(queue, ImageLightboxEvents.RequestedClose())
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        backdrop?.querySelector<HTMLButtonElement>('button[data-lightbox-close]')?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    const view = host.firstElementChild as HTMLElement | null
    if (view !== null) {
      view.style.zIndex = '1000'
      document.body.append(view)
      backdrop = view
      view.querySelector<HTMLButtonElement>('button[data-lightbox-close]')?.focus()
    }
    // The portal follows later prop renders without moving the dialog again.
    yield* Stream.runForEach(changes, () => Effect.void).pipe(Effect.forkScoped)
    yield* Effect.never
  }))))

/**
 * Document-level original-image preview opened by clicking a thumbnail.
 * Closes on Escape, backdrop press, or the close control, and restores focus
 * to the opener on unmount. Rendered through a body portal: an opener inside
 * a transformed or filtered ancestor would otherwise trap the fixed backdrop
 * in that ancestor's box instead of covering the viewport.
 */
export const ImageLightbox = Html.component({
  name: 'ImageLightbox',
  props: componentProps<ImageLightboxProps>(),
  model: Schema.Void,
  message: ImageLightboxEvents,
  events: ImageLightboxEvents,
}).make({
  init: () => undefined,
  update: ($, _message) => $.emit(ImageLightboxEvents.RequestedClose()),
  view: h =>
    h.span.onMount(ImageLightboxPortal({ props: h.props })).children(
      h.div.class(css.backdrop).attr('role', 'dialog').attr('aria-modal', 'true')
        .attr('aria-label', h.props.labels.dialog)
        .children(
          h.div.class(css.stage).children(
            h.div.class(css.mask).attr('aria-hidden', 'true')
              .on('mousedown', ImageLightboxEvents.RequestedClose()),
            (h.props.contextMenuPart?.(
              h.props.contextMenuTarget ?? { kind: 'image', value: { url: h.props.src } },
            ) ?? (image => image))(
              h.img.class(css.image).attr('src', h.props.src).attr('alt', h.props.alt)
                .attr('tabindex', h.props.contextMenuProps?.tabIndex === undefined ? undefined : String(h.props.contextMenuProps.tabIndex)) as ImageContextMenuElement,
            ),
            h.button.class(css.close).attr('type', 'button').attr('data-lightbox-close', '')
              .attr('aria-label', h.props.labels.close)
              .on('click', ImageLightboxEvents.RequestedClose())
              .children(IconCloseOutlineRegular(h, { props: { size: 16 } })),
          ),
        ),
    ),
})
