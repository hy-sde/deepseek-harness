import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { IconCloseOutlineRegular, IconWarningOutlineRegular } from './icons/index.tsx'
import { ModalLayer } from './useModalLayer.ts'
import { componentProps } from './props.ts'
import css from './Modal.module.css'

interface ModalBaseProps {
  open: boolean
  title: string
  tone?: 'warning'
  description?: string
  className?: string
  contentClassName?: string
  shortcutModal?: string
  onKeyDownCapture?: (event: KeyboardEvent) => void
  backdropBlur?: boolean
}

/** A headless card has no close button, so it does not require close-button copy. */
export type ModalProps = ModalBaseProps & (
  | { headless: true; closeLabel?: never }
  | { headless?: false; closeLabel: string }
)

const ModalMessage = UiSchema.TaggedEnum({ RequestedClose: {} })
const ModalEvents = UiSchema.TaggedEnum({ RequestedClose: {} })
const CaptureKeys = Mount.make('DshModalCaptureKeys', {
  args: { handler: Schema.optional(Schema.declare<(event: KeyboardEvent) => void>((value): value is (event: KeyboardEvent) => void => typeof value === 'function')) },
}, (node: HTMLDivElement, args, changes) => Effect.gen(function*() {
  let handler = args.handler
  const capture = (event: KeyboardEvent): void => { handler?.(event) }
  yield* Effect.acquireRelease(
    Effect.sync(() => { node.addEventListener('keydown', capture, true) }),
    () => Effect.sync(() => { node.removeEventListener('keydown', capture, true) }),
  )
  yield* Stream.runForEach(changes, current => Effect.sync(() => { handler = current.handler }))
  return Component.noop
}))

/**
 * Controlled native dialog. The body and footer are parent-owned named slots;
 * every dismissal requests closure without changing the owner's open state.
 * Initial-focus controls use data-modal-autofocus to preserve invoking focus.
 */
export const Modal = Html.component({
  name: 'Modal',
  props: componentProps<ModalProps>(),
  model: Schema.Null,
  message: ModalMessage,
  events: ModalEvents,
  slots: ['body', 'footer'],
}).make({
  init: () => null,
  update: ($, _message) => $.emit(ModalMessage.RequestedClose()),
  view: (h, _model) => {
    const { open, title, closeLabel, description, className, contentClassName, onKeyDownCapture,
      headless = false, backdropBlur = true, shortcutModal, tone } = h.props
    if (!open) return h.div.attr('hidden', '')
    return h.div.class(css.root).popover('manual', true).attr('role', 'presentation')
      .onMount(CaptureKeys({ handler: onKeyDownCapture }))
      .children(
        h.div.class(css.mask).attr('style', backdropBlur ? undefined : 'backdrop-filter:none')
          .attr('aria-hidden', 'true').on('click', ModalMessage.RequestedClose()),
        h.div.class(css.dialog, !headless && tone === 'warning' && css.warning, className ?? false)
          .attr('tabindex', '-1').attr('data-shortcut-modal', shortcutModal === undefined ? undefined : String(shortcutModal))
          .attr('role', 'dialog').attr('aria-modal', 'true').attr('aria-label', title)
          .onMount(ModalLayer({ open: true }).pipe(Mount.map(() => ModalMessage.RequestedClose())))
          .children(headless ? h.slots.body : [
            h.div.class(css.content, contentClassName ?? false).children(
              h.div.class(css.header).children(
                h.h2.class(css.title).children(
                  tone === 'warning' ? IconWarningOutlineRegular(h, { props: { size: 18, className: css.warningIcon } }) : null,
                  title,
                ),
                h.button.attr('type', 'button').class(css.close).attr('aria-label', closeLabel)
                  .on('click', ModalMessage.RequestedClose())
                  .children(IconCloseOutlineRegular(h, { props: { size: 14 } })),
              ),
              description !== undefined && description !== '' ? h.p.class(css.description).children(description) : null,
              h.slots.body === undefined ? null : h.div.class(css.body).children(h.slots.body),
            ),
            h.slots.footer === undefined ? null : h.div.class(css.footer).children(h.slots.footer),
          ]),
      )
  },
})
