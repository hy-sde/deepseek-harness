/** Sticky per-turn bar with Input/Output/Think/Time labels. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import css from './TrajectoryTurnHeader.module.css'
import type { TrajectoryKey, TrajectoryTranslate } from './locales.ts'

const COLUMN_LABEL_KEYS: readonly TrajectoryKey[] = ['column.input', 'column.output', 'column.think', 'column.time']

/** Props of the sticky turn header. */
export interface TrajectoryTurnHeaderProps {
  readonly turn: number
  readonly t: TrajectoryTranslate
}

/**
 * Render the sticky turn header row.
 * @param h - the owning view's HTML helper.
 * @param props - turn index and locale seat.
 * @returns the sticky header.
 */
export function TrajectoryTurnHeader<Msg>(h: Html.H<Msg>, props: TrajectoryTurnHeaderProps) : View.Content<Msg> {
  const { turn, t } = props
  return h.div.class(css.root).children(
    h.div.class(css.inner).children(
      h.span.class(css.title).children(t('turn.label', { turn })),
      h.div.class(css.columns).attr('aria-hidden', 'true').children(
        COLUMN_LABEL_KEYS.map(key => h.span.key(key).class(css.column).children(t(key))),
      ),
    ),
  )
}
