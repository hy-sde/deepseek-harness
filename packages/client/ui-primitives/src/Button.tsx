import type { Html } from '@effect/ui/html'
import css from './Button.module.css'

/** Visual family backed by the corresponding button tokens. */
export type ButtonVariant = 'primary' | 'ghost' | 'outline' | 'toolbar'

/** Button appearance; native attributes, messages and refs stay on the builder. */
export interface ButtonProps {
  variant?: ButtonVariant
  size?: 'md' | 'sm'
  className?: string | undefined
}

/**
 * Build a token-styled native button; append content with `.children`.
 * @param h - The owning component's native HTML helper.
 * @param props - Visual family, control size and placement class.
 * @returns A button builder accepting native events, attributes and refs.
 */
export function Button<Msg>(h: Html.H<Msg>, { variant = 'ghost', size = 'md', className }: ButtonProps = {}) {
  return h.button.attr('type', 'button').class(css.button, css[variant], css[size], className ?? false)
}

/**
 * Build the optional leading icon box used as the button's first child.
 * @param h - The owning component's native HTML helper.
 * @returns The icon span; append a native icon with `.children`.
 */
export function ButtonIcon<Msg>(h: Html.H<Msg>) {
  return h.span.class(css.icon)
}
