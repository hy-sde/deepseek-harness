import type { Html } from '@effect/ui/html'
import { IconCheckOutlineRegular } from './icons/index.ts'
import css from './Checkbox.module.css'

/** Controlled checkbox data and caller-localized label. */
export interface CheckboxProps {
  checked: boolean
  label: string
  disabled?: boolean
  title?: string | undefined
  className?: string | undefined
  modalAutofocus?: boolean
}

/**
 * Build a labeled checkbox with native keyboard and form semantics.
 * @param h - The owning component's native HTML helper.
 * @param props - Checked state, label, disabled state and label placement.
 * @returns An input builder; `.on('change', ({checked}) => message)` and refs target the input, not its label.
 */
export function Checkbox<Msg>(
  h: Html.H<Msg>,
  { checked, label, disabled = false, title, className, modalAutofocus = false }: CheckboxProps,
) {
  return h.input.attr('type', 'checkbox').checked(checked).prop('disabled', disabled)
    .attr('data-modal-autofocus', modalAutofocus ? 'true' : undefined)
    .forward(node => h.label.class(css.checkbox, className ?? false).attr('title', title).children(
      h.span.class(css.control).children(
        node,
        h.span.class(css.mark).attr('aria-hidden', 'true').children(
          IconCheckOutlineRegular(h, { props: { size: 12 } }),
        ),
      ),
      h.span.children(label),
    ))
}
