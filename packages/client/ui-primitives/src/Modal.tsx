import { Component, Mount, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { IconCloseOutlineRegular, IconWarningOutlineRegular } from './icons/index.ts'
import { ModalLayer } from './useModalLayer.ts'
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

/**
 * A headless card has no close button, so it needs no close-button copy.
 * One flat interface rather than a discriminated union: the union made the
 * slot type instantiate without bound in consumers.
 */
export interface ModalProps extends ModalBaseProps {
  headless?: boolean
  closeLabel?: string
}

const CaptureKeys = Mount.make('DshModalCaptureKeys', {
  args: { handler: Schema.optional(Schema.declare<(event: KeyboardEvent) => void>((value): value is (event: KeyboardEvent) => void => typeof value === 'function')) },
}, (node: HTMLDivElement, args, changes) => Effect.scoped(Effect.gen(function*() {
  let handler = args.handler
  const capture = (event: KeyboardEvent): void => { handler?.(event) }
  yield* Effect.acquireRelease(
    Effect.sync(() => { node.addEventListener('keydown', capture, true) }),
    () => Effect.sync(() => { node.removeEventListener('keydown', capture, true) }),
  )
  yield* Stream.runForEach(changes, current => Effect.sync(() => { handler = current.handler }))
  return Component.noop
})))

/**
 * Controlled native dialog. The body and footer are parent-owned named slots;
 * every dismissal requests closure without changing the owner's open state.
 * Initial-focus controls use data-modal-autofocus to preserve invoking focus.
 */
/**
 * Owner-provided named content and the event mapping for one {@link Modal}.
 */
export interface ModalInvocation<Msg> {
  readonly key?: string | undefined
  readonly props: ModalProps
  readonly slots?: {
    readonly body?: View.Input<Msg>
    readonly footer?: View.Input<Msg>
  }
  readonly onEmit?: { readonly RequestedClose: () => Msg | undefined }
}

/**
 * Render a controlled native dialog.
 *
 * A builder rather than a slot-declaring component: slot content typed through
 * the component's slot machinery instantiates without bound for element
 * builders carrying a large message union. Body and footer are plain content.
 * @param h - the owning view helper.
 * @param options - modal props, named content, and event mapping.
 * @returns the dialog, or a hidden placeholder while closed.
 */
export function Modal<Msg>(h: Html.H<Msg>, options: ModalInvocation<Msg>) {
  const { props } = options
  const { open, title, closeLabel, description, className, contentClassName, onKeyDownCapture,
    headless = false, backdropBlur = true, shortcutModal, tone } = props
  const close = () => options.onEmit?.RequestedClose()
  const closeEvent = () => options.onEmit?.RequestedClose() ?? Component.noop
  if (!open) return h.div.attr('hidden', '')
  const body = options.slots?.body ?? null
  const footer = options.slots?.footer ?? null
  const root = h.div.class(css.root).popover('manual', true).attr('role', 'presentation')
    .key(options.key ?? '')
  return root
    .onMount(CaptureKeys({ handler: onKeyDownCapture }))
    .children(
      h.div.class(css.mask).attr('style', backdropBlur ? undefined : 'backdrop-filter:none')
        .attr('aria-hidden', 'true').on('click', close),
      h.div.class(css.dialog, !headless && tone === 'warning' && css.warning, className ?? false)
        .attr('tabindex', '-1').attr('data-shortcut-modal', shortcutModal === undefined ? undefined : String(shortcutModal))
        .attr('role', 'dialog').attr('aria-modal', 'true').attr('aria-label', title)
        .onMount(ModalLayer({ open: true }).pipe(Mount.map(() => closeEvent())))
        .children(headless ? body : [
          h.div.class(css.content, contentClassName ?? false).children(
            h.div.class(css.header).children(
              h.h2.class(css.title).children(
                tone === 'warning' ? IconWarningOutlineRegular(h, { props: { size: 18, className: css.warningIcon } }) : null,
                title,
              ),
              closeLabel === undefined ? null : h.button.attr('type', 'button').class(css.close).attr('aria-label', closeLabel)
                .on('click', close)
                .children(IconCloseOutlineRegular(h, { props: { size: 14 } })),
            ),
            description !== undefined && description !== '' ? h.p.class(css.description).children(description) : null,
            body === null ? null : h.div.class(css.body).children(body),
          ),
          footer === null ? null : h.div.class(css.footer).children(footer),
        ]),
    )
}
