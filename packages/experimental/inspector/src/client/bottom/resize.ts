/** Pointer-captured resizing keeps the Inspector and main content within the viewport. */
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './page.module.css'

const MIN_HEIGHT = 20
const MAX_HEIGHT = 80

/** Bounds one requested panel height, in viewport percent. */
function clampHeight(value: number): number {
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, value))
}

const ResizeMessage = UiSchema.TaggedEnum({ Resized: { height: Schema.Number } })
const ResizeEvents = UiSchema.TaggedEnum({ Resized: { height: Schema.Number } })

interface Drag {
  readonly pointerId: number
  readonly y: number
  readonly height: number
}

const ResizeGestures = Mount.makeStream('InspectorResizeHandle.gestures', {
  args: { height: Schema.Number },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof ResizeMessage.Type>(queue => Effect.gen(function*() {
  let current = initial.height
  let drag: Drag | undefined
  const element = node
  const resize = (value: number): void => { Queue.offerUnsafe(queue, ResizeMessage.Resized({ height: clampHeight(value) })) }
  const down = (event: PointerEvent): void => {
    if (event.button !== 0 || drag !== undefined) return
    event.preventDefault()
    element.setPointerCapture(event.pointerId)
    drag = { pointerId: event.pointerId, y: event.clientY, height: current }
  }
  const move = (event: PointerEvent): void => {
    const start = drag
    if (start?.pointerId !== event.pointerId) return
    resize(start.height + (start.y - event.clientY) / window.innerHeight * 100)
  }
  const end = (event: PointerEvent): void => {
    if (drag?.pointerId !== event.pointerId) return
    drag = undefined
    if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId)
  }
  const key = (event: KeyboardEvent): void => {
    const next = { ArrowUp: current + 5, ArrowDown: current - 5, Home: MIN_HEIGHT, End: MAX_HEIGHT }[event.key]
    if (next === undefined) return
    event.preventDefault()
    resize(next)
  }
  const listeners: ReadonlyArray<readonly [string, EventListener]> = [
    ['pointerdown', down as EventListener],
    ['pointermove', move as EventListener],
    ['pointerup', ((event: PointerEvent) => { move(event); end(event) }) as EventListener],
    ['pointercancel', end as EventListener],
    ['lostpointercapture', (() => { drag = undefined })],
    ['keydown', key as EventListener],
  ]
  yield* Effect.acquireRelease(
    Effect.sync(() => { for (const [name, listener] of listeners) element.addEventListener(name, listener) }),
    () => Effect.sync(() => { for (const [name, listener] of listeners) element.removeEventListener(name, listener) }),
  )
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next.height }))
})))

/**
 * The top divider; the owning panel retains the height across collapse.
 * @param props - current height, localized label, and controlled panel id.
 * @returns the pointer- and keyboard-operable horizontal separator.
 */
export const InspectorResizeHandle = Html.component({
  name: 'InspectorResizeHandle',
  props: componentProps<{ height: number; label: string; panelId: string }>(),
  model: Schema.Null,
  message: ResizeMessage,
  events: ResizeEvents,
}).make({
  init: () => null,
  update: ($, message) => $.emit(ResizeEvents.Resized({ height: message.height })),
  view: (h, _model) => {
    const { height, label, panelId } = h.props
    return h.div.class(css.resize).attr('role', 'separator').attr('tabindex', '0').attr('aria-label', label)
      .attr('aria-orientation', 'horizontal').attr('aria-controls', panelId)
      .attr('aria-valuemin', String(MIN_HEIGHT)).attr('aria-valuemax', String(MAX_HEIGHT))
      .attr('aria-valuenow', String(Math.round(height)))
      .onMount(ResizeGestures({ height }))
  },
})
