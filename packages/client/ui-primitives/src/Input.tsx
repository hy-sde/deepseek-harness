import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import css from './Input.module.css'

/** Placement of the input frame; field attributes belong on the returned builder. */
export interface InputProps {
  className?: string | undefined
}

/**
 * Build a framed input while keeping `.on`, `.value` and `.ref` on the field.
 * @param h - The owning component's native HTML helper.
 * @param props - The wrapper's placement class.
 * @param icon - Optional native leading icon content, outside the field.
 * @returns A typed input builder rendering the original frame and icon box.
 */
export function Input<Msg, R = never>(h: Html.H<Msg>, { className }: InputProps = {}, ...icon: ReadonlyArray<View.Input<Msg, R>>) {
  return h.input.class(css.input).forward(node =>
    h.span.class(css.wrap, className ?? false).children(
      icon.length > 0 ? h.span.class(css.icon).children(...icon) : undefined,
      node,
    ),
  )
}
