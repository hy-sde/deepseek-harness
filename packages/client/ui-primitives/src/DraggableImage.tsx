/** Original-image drag gestures owned by a presentation primitive. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Stream } from 'effect'
import { bindImageDrag } from './image-drag.ts'
import type { FileDragActions } from './file-drag-actions.ts'
import { componentProps } from './props.ts'

export interface DraggableImageProps {
  readonly fileDrag: FileDragActions
  readonly src: string
  readonly name: string
  readonly resourceAddress?: string | undefined
  readonly original?: File | undefined
  readonly alt?: string | undefined
  readonly className?: string | undefined
  readonly title?: string | undefined
  readonly loading?: 'eager' | 'lazy' | undefined
  readonly decoding?: 'async' | 'sync' | 'auto' | undefined
  readonly referrerPolicy?: ReferrerPolicy | undefined
  readonly width?: number | string | undefined
  readonly height?: number | string | undefined
}

const ImageDrag = Mount.make('DraggableImage.Gestures', { args: { props: componentProps<DraggableImageProps>() } },
  (image: HTMLImageElement, _initial, changes) => Effect.gen(function*() {
    let dispose = (): void => {}
    yield* Effect.addFinalizer(() => Effect.sync(() => { dispose() }))
    yield* Stream.runForEach(changes, ({ props }) => Effect.sync(() => {
      dispose()
      dispose = bindImageDrag(image, props.fileDrag, props.src, props.name, props.original, props.resourceAddress)
    }))
    return Component.noop
  }))

/** Native image builder: callers retain the actual image's attributes, events and reference. */
export function DraggableImage<Msg>(h: Html.H<Msg>, props: DraggableImageProps) {
  return h.img.attr('src', props.src).attr('alt', props.alt).attr('title', props.title)
    .class(props.className ?? false).attr('loading', props.loading).attr('decoding', props.decoding)
    .attr('referrerpolicy', props.referrerPolicy)
    .attr('width', props.width === undefined ? undefined : String(props.width))
    .attr('height', props.height === undefined ? undefined : String(props.height))
    .prop('draggable', true).onMount(ImageDrag({ props }))
}
