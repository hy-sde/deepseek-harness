import type { Html } from '@effect/ui/html'
import css from './Pill.module.css'

/** Capsule appearance; interactivity explicitly selects a native button. */
export interface PillProps {
  active?: boolean
  className?: string | undefined
  interactive?: boolean
}

/**
 * Build an interactive capsule with typed native button events and refs.
 * @param h - The owning component's native HTML helper.
 * @param props - Interactive appearance and optional selected state.
 * @returns A native button builder.
 */
export function Pill<Msg>(h: Html.H<Msg>, props: PillProps & { interactive: true }): Html.H<Msg>['button']
/**
 * Build a read-only capsule.
 * @param h - The owning component's native HTML helper.
 * @param props - Optional selected state and placement.
 * @returns A native span builder.
 */
export function Pill<Msg>(h: Html.H<Msg>, props?: PillProps & { interactive?: false }): Html.H<Msg>['span']
/**
 * Build a capsule whose native element follows its interactive flag.
 * @param h - The owning component's native HTML helper.
 * @param props - Capsule appearance and interactive state.
 * @returns A native span or button builder; append content with `.children`.
 */
export function Pill<Msg>(h: Html.H<Msg>, props: PillProps): Html.H<Msg>['span'] | Html.H<Msg>['button']
export function Pill<Msg>(h: Html.H<Msg>, { active = false, className, interactive = false }: PillProps = {}) {
  return interactive
    ? h.button.attr('type', 'button').class(css.pill, css.interactive, active && css.active, className ?? false)
    : h.span.class(css.pill, active && css.active, className ?? false)
}
