/** TrajectoryTurn: sticky Turn header plus the padded Message/Step body. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { TrajectoryTurnHeader } from './TrajectoryTurnHeader.ts'
import type { TrajectoryTranslate } from './locales.ts'
import css from './TrajectoryTurn.module.css'

/** Props of one turn section. */
export interface TrajectoryTurnProps {
  readonly turn: number
  readonly children?: View.Input<never>
  readonly t: TrajectoryTranslate
}

/**
 * Render one turn section (sticky header + body).
 * @param h - the owning view's HTML helper.
 * @param props - turn index, body content, and locale seat.
 * @returns the turn section.
 */
export function TrajectoryTurn<Msg>(h: Html.H<Msg>, props: TrajectoryTurnProps): View.Content<Msg> {
  return h.section.class(css.root).attr('data-turn', String(props.turn)).children(
    TrajectoryTurnHeader(h, { turn: props.turn, t: props.t }),
    h.div.class(css.body).children(props.children as View.Input<Msg>),
  )
}
