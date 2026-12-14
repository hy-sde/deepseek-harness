import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { IconCheckCircleOutlineRegular } from './icons/index.ts'
import { componentProps } from './props.ts'
import css from './Toast.module.css'

const HOLD_MS = 3000
const FADE_MS = 1000

/** Inline action copy and its owner-controlled command. */
export interface ToastAction {
  readonly label: string
  readonly prefix?: string
  readonly onClick: () => void
}

export interface ToastProps {
  readonly text: string
  readonly tone?: 'success'
  readonly anchor?: HTMLElement | null
  readonly holdMs?: number
  readonly actions?: readonly ToastAction[]
}

const ToastMessage = UiSchema.TaggedEnum({ Done: {}, Action: { index: Schema.Number } })
const ToastEvents = UiSchema.TaggedEnum({ Done: {} })
const ToastLifetime = Mount.makeStream('DshToastLifetime', {
  args: {
    holdMs: Schema.Number,
    anchor: Schema.NullOr(Schema.declare<HTMLElement>((value): value is HTMLElement => value instanceof HTMLElement)),
  },
}, (node, args, changes) => Stream.callback<typeof ToastMessage.Type>(queue => Effect.gen(function*() {
  const el = node as HTMLElement
  let anchor = args.anchor
  let hold: number | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const view = el.ownerDocument.defaultView
  const measure = (): void => {
    if (anchor === null) el.style.removeProperty('left')
    else {
      const rect = anchor.getBoundingClientRect()
      el.style.left = `${rect.left + rect.width / 2}px`
    }
  }
  yield* Effect.acquireRelease(
    Effect.sync(() => { view?.addEventListener('resize', measure) }),
    () => Effect.sync(() => {
      view?.removeEventListener('resize', measure)
      clearTimeout(timer)
    }),
  )
  yield* Stream.runForEach(changes, current => Effect.sync(() => {
    anchor = current.anchor
    measure()
    if (hold === current.holdMs) return
    hold = current.holdMs
    clearTimeout(timer)
    timer = setTimeout(() => { Queue.offerUnsafe(queue, ToastMessage.Done()) }, hold + FADE_MS)
  }))
})))

/**
 * Transient, click-through native banner. Keep its owning state under a
 * surviving shell overlay, not the panel reporting the result. A sequence key
 * starts a fresh hold/fade; ordinary owner renders do not extend its lifetime.
 */
export const Toast = Html.component({
  name: 'Toast',
  props: componentProps<ToastProps>(),
  model: Schema.Null,
  message: ToastMessage,
  events: ToastEvents,
  slots: ['icon'],
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'Done') return $.emit(ToastEvents.Done())
    $.props.actions?.[message.index]?.onClick()
    return $.model
  },
  view: (h) => {
    const { text, tone, anchor, holdMs = HOLD_MS, actions } = h.props
    let toneIcon
    if (tone === 'success') {
      toneIcon = h.span.class(css.icon, css.success).attr('aria-hidden', 'true')
        .children(IconCheckCircleOutlineRegular(h, {}))
    } else if (h.slots.icon !== undefined) {
      toneIcon = h.span.class(css.icon).attr('aria-hidden', 'true').children(h.slots.icon)
    } else {
      toneIcon = null
    }
    return h.div.popover('manual', true).class(css.toast).attr('role', 'alert')
      .attr('data-dsh-toast', '')
      .attr('style', `--dsh-toast-hold:${holdMs}ms`)
      .onMount(ToastLifetime({ holdMs, anchor: anchor ?? null }).pipe(Mount.map(() => ToastMessage.Done())))
      .children(
        toneIcon,
        h.span.class(css.text).children(
          text,
          ...(actions ?? []).flatMap((action, index) => [
            action.prefix,
            h.button.key(action.label).attr('type', 'button').class(css.action)
              .on('click', ToastMessage.Action({ index })).children(action.label),
          ]),
        ),
      )
  },
})
