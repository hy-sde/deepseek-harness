/**
 * Effect UI port of StateDot: same DOM shapes as the React {@link ./StateDot.tsx | StateDot} —
 * an inline `svg` spinner for `ongoing` (spinner/spinnerMotion/spinnerTrack/spinnerArc
 * classes, `data-state="ongoing"`, viewBox 0 0 24 24) and a `span.step|span.dot` marker
 * with `data-state` plus the inline check glyph for `step`+`done`.
 *
 * Differences from React (documented for M5): the spinner's animation-start pinning
 * (`getAnimations().startTime = 0`) is not ported — it exists to keep the arc's phase
 * aligned across remounts, and the Effect kernel has no ref-based mount hook for it in
 * this tranche. The check glyph is inlined (`data-icon` + `use`) instead of calling the
 * React productIcon factory, which keeps this component React-free.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './StateDot.module.css'

/** State literal shared with the React StateDot surface. */
export const StateDotStateEffect = Schema.Literals(['done', 'warning', 'ongoing', 'error', 'idle'])

/** Props: lifecycle state, optional pixel size, optional step appearance, extra class. */
export interface StateDotEffectProps {
  readonly state: StateDotState
  readonly size?: number
  readonly appearance?: 'dot' | 'step'
  readonly className?: string
}

export type StateDotState = Schema.Schema.Type<typeof StateDotStateEffect>

const CHECK_ICON_ID = 'dsw-icon-check-outline-regular'

export const StateDotEffect = Html.component({
  name: 'StateDot',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    state: StateDotStateEffect,
    size: Schema.optional(Schema.Number),
    appearance: Schema.optional(Schema.Literals(['dot', 'step'])),
    className: Schema.optional(Schema.String),
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const state = h.props.state
    const appearance = h.props.appearance ?? 'dot'
    const edge = h.props.size ?? (state === 'ongoing' ? 14 : 10)
    const className = h.props.className ?? false
    if (state === 'ongoing') {
      return h.svg
        .class(css.spinner, className)
        .attr('data-state', 'ongoing')
        .attr('width', String(edge))
        .attr('height', String(edge))
        .attr('viewBox', '0 0 24 24')
        .attr('aria-hidden', 'true')
        .children(
          h.g.class(css.spinnerMotion).children(
            h.circle.class(css.spinnerTrack).attr('cx', '12').attr('cy', '12').attr('r', '9.5'),
            h.circle.class(css.spinnerArc).attr('cx', '12').attr('cy', '12').attr('r', '9.5'),
          ),
        )
    }
    const glyph =
      appearance === 'step' && state === 'done'
        ? h.svg
          .attr('data-icon', CHECK_ICON_ID)
          .attr('aria-hidden', 'true')
          .attr('width', String(edge - 2))
          .attr('height', String(edge - 2))
          .children(h.use.attr('href', `#${CHECK_ICON_ID}`))
        : undefined
    return h.span
      .class(appearance === 'step' ? css.step : css.dot, className)
      .attr('data-state', state)
      .attr('style', `width:${edge}px;height:${edge}px`)
      .attr('aria-hidden', 'true')
      .children(glyph)
  },
})
