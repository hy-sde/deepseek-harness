/** Full-viewport image viewer that renders through a body-level portal. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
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

interface ImageLightboxProps {
  /** The original image URL. */
  readonly src: string
  /** The image's alt text. */
  readonly alt: string
  /** Dialog and close-control strings. */
  readonly labels: ImageLightboxLabels
  /** Optional original-image gesture bindings. */
  readonly contextMenuProps?:
  | {
    readonly onContextMenu?: (event: MouseEvent) => void
    readonly onKeyDown?: (event: KeyboardEvent) => void
    readonly tabIndex?: number
  }
  | undefined
}

const ImageLightboxPortal = Mount.make('ImageLightbox.Portal',
  {
    args: {
      props: componentProps<ImageLightboxProps>(),
      fire: Schema.declare<() => ImageLightboxEvent>(
        (value): value is () => ImageLightboxEvent => typeof value === 'function',
      ),
    },
  },
  (host: HTMLElement, initial, changes) =>
    Effect.gen(function*() {
      let backdrop: HTMLElement | undefined
      let fire = initial.fire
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
          fire()
        }
        if (event.key === 'Tab') {
          event.preventDefault()
          backdrop?.querySelector<HTMLButtonElement>('button[data-lightbox-close]')?.focus()
        }
      }
      window.addEventListener('keydown', onKeyDown, true)
      yield* Stream.runForEach(changes, ({ fire: latest }) =>
        Effect.sync(() => {
          const view = host.firstElementChild as HTMLElement | null
          if (view === null) return
          view.style.zIndex = '1000'
          document.body.append(view)
          backdrop = view
          view.querySelector<HTMLButtonElement>('button[data-lightbox-close]')?.focus()
          fire = latest
        }))
      return Component.noop
    }))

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
    h.span.onMount(ImageLightboxPortal({
      props: h.props,
      fire: () => ImageLightboxEvents.RequestedClose(),
    })).children(
      h.div.class(css.backdrop).attr('role', 'dialog').attr('aria-modal', 'true')
        .attr('aria-label', h.props.labels.dialog)
        .children(
          h.div.class(css.stage).children(
            h.div.class(css.mask).attr('aria-hidden', 'true')
              .on('mousedown', ImageLightboxEvents.RequestedClose()),
            h.img.class(css.image).attr('src', h.props.src).attr('alt', h.props.alt)
              .attr('tabindex', h.props.contextMenuProps?.tabIndex === undefined ? undefined : String(h.props.contextMenuProps.tabIndex)),
            h.button.class(css.close).attr('type', 'button').attr('data-lightbox-close', '')
              .attr('aria-label', h.props.labels.close)
              .on('click', ImageLightboxEvents.RequestedClose())
              .children(IconCloseOutlineRegular(h, { props: { size: 16 } })),
          ),
        ),
    ),
})
