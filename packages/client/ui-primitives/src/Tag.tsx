import type { Html } from '@effect/ui/html'
import css from './Tag.module.css'

/** Palette selector; each tone names one shipped appearance. */
export type TagTone =
  /** Hairline outline on tertiary text: the read-only default. */
  | 'outline'
  /** Inverted fill: one tag per group that names the current selection. */
  | 'solid'
  /** Platform-gray fill: a neutral fact with no status meaning. */
  | 'neutral'
  /** Text only, no fill: a fact stated more quietly than `neutral`. */
  | 'quiet'
  /** Tinted green: a healthy or enabled state. */
  | 'success'
  /** Tinted blue: informational classification, not health. */
  | 'info'
  /** Tinted amber: attention needed, not yet a failure. */
  | 'warning'
  /** Tinted red: a failure. */
  | 'danger'

/**
 * Build a read-only capsule badge; native content is appended with `.children`.
 * @param h - The owning component's native HTML helper.
 * @param props - Palette and placement class.
 * @returns A native span builder.
 */
export function Tag<Msg>(h: Html.H<Msg>, { tone = 'outline', className }: {
  tone?: TagTone
  className?: string | undefined
} = {}) {
  return h.span.class(css.tag, className ?? false).attr('data-tone', tone)
}
