import type { Html } from '@effect/ui/html'
import css from './ShortcutKeys.module.css'

/** Platform-owned effective shortcut presentation. */
export interface ShortcutKeysProps {
  keys: readonly string[]
  variant?: 'plain' | 'tooltip'
  className?: string | undefined
}

/**
 * Build one command's keycaps without owning defaults or localized copy.
 * @param h - The owning component's native HTML helper.
 * @param props - Effective key labels, variant and placement.
 * @returns Unboxed keys, or tooltip keycaps with joined combinations.
 */
export function ShortcutKeys<Msg>(h: Html.H<Msg>, { keys, variant = 'plain', className }: ShortcutKeysProps) {
  return h.span.class(css.keys, variant === 'tooltip' && css.tooltip,
    variant === 'tooltip' && keys.includes('+') && css.joined, className ?? false)
    .children(...keys.map(key => h.kbd.class(key === '+' ? css.separator : css.key).children(key)))
}
