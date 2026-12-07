/** Home frame layer: a decorative canvas below the Conversation content, played by clicks on blank home space. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import atlasUrl from '../assets/breach-atlas.webp'
import { WHALE_ARTWORK, type WhaleArtwork } from './artwork.ts'
import { attachPixelWhale, type PixelWhaleHandle } from './renderer.ts'
import css from './PixelWhale.module.css'

/** Interactive descendants whose clicks belong to the control, not to blank home space. */
const CONTROLS = 'button, a, input, textarea, select, label, [contenteditable], [role="button"], [role="dialog"], [role="menu"], [role="listbox"], [data-composer-card]'

/** One mounted whale handle retained for the layer's click gesture. */
interface WhaleSlot {
  current: PixelWhaleHandle | undefined
}

interface CanvasArgs {
  readonly slot: WhaleSlot
  readonly artwork: WhaleArtwork
  readonly atlasUrl: string
}

const WhaleCanvas = Mount.make('PixelWhale.canvas', {
  args: {
    slot: componentProps<WhaleSlot>(),
    artwork: componentProps<WhaleArtwork>(),
    atlasUrl: Schema.String,
  },
}, (element: HTMLCanvasElement, args: CanvasArgs) => Effect.acquireRelease(
  Effect.sync(() => {
    const handle = attachPixelWhale(element, args.artwork, args.atlasUrl)
    args.slot.current = handle
    return handle
  }),
  handle => Effect.sync(() => {
    if (args.slot.current === handle) args.slot.current = undefined
    handle.dispose()
  }),
).pipe(Effect.as(Component.noop)))

/**
 * Classify a click that reached the frame. A click that ends a text selection made inside the frame is not a blank
 * click; a selection elsewhere in the document does not block playback.
 * @param event - the click observed on the frame.
 * @param frame - the layer element.
 * @returns whether the click is a primary click on blank home space.
 */
function isBlankClick(event: MouseEvent, frame: HTMLElement): boolean {
  const target = event.target instanceof Element ? event.target : null
  if (target === null || event.button !== 0 || !frame.contains(target) || target.closest(CONTROLS) !== null) return false
  const selection = window.getSelection()
  return !(selection !== null && !selection.isCollapsed && selection.anchorNode !== null && frame.contains(selection.anchorNode))
}

/** Play the decoration only for a blank press inside the frame while a canvas is mounted. */
const PlayOnBlankClick = Mount.make('PixelWhale.play', { args: { slot: componentProps<WhaleSlot>() } }, (element: HTMLElement, args: { slot: WhaleSlot }) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const listener = (event: MouseEvent): void => {
        if (args.slot.current !== undefined && isBlankClick(event, element)) args.slot.current.play()
      }
      element.addEventListener('click', listener)
      return listener
    }),
    listener => Effect.sync(() => { element.removeEventListener('click', listener) }),
  ).pipe(Effect.as(Component.noop)))

/** Frame owner state and the wrapped native content. */
export type PixelWhaleProps = ComposedProps<'conversation.hero.frame', string, never, undefined, object>

/**
 * Wrap the Conversation scroll body; while the home is shown, paint the whale canvas below the Conversation content.
 */
export const PixelWhale = Html.component({
  name: 'PixelWhale',
  props: componentProps<PixelWhaleProps>(),
  model: componentProps<WhaleSlot>(),
  message: Schema.Never,
}).make({
  init: () => ({ current: undefined }),
  update: $ => $.model,
  view: (h, model) => h.div.class(css.layer)
    .onMount(PlayOnBlankClick({ slot: model }))
    .children(
      h.props.hero
        ? h.canvas.class(css.canvas).attr('data-home-whale', '').attr('aria-hidden', 'true')
          .onMount(WhaleCanvas({ slot: model, artwork: WHALE_ARTWORK, atlasUrl }))
        : null,
      h.props.children,
    ),
})
