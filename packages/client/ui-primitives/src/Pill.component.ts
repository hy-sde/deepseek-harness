/**
 * Effect UI port of Pill: same DOM shapes as the React {@link ./Pill.tsx | Pill} —
 * a `span.pill` when inert, a `button[type=button].pill.interactive` when clickable —
 * with the `pill`/`interactive`/`active` CSS-module classes preserved.
 *
 * Interop contract: the React Pill forwards consumer callbacks through `onClick`;
 * the Effect component keeps props as plain data. Click handling is left to M5 wiring
 * (`onEmit`/events codec) — this tranche proves the stateless render surface.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './Pill.module.css'

/** Props: active state, extra class token, label text, and the interactive switch. */
export interface PillEffectProps {
  readonly active?: boolean
  readonly className?: string
  readonly label: string
  readonly interactive: boolean
}

export const PillEffect = Html.component({
  name: 'Pill',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    active: Schema.optional(Schema.Boolean),
    className: Schema.optional(Schema.String),
    label: Schema.String,
    interactive: Schema.optional(Schema.Boolean),
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h =>
    h.props.interactive === true
      ? h.button
        .attr('type', 'button')
        .class(css.pill, css.interactive, h.props.active === true && css.active, h.props.className ?? false)
        .attr('data-label', h.props.label)
        .children(h.props.label)
      : h.span
        .class(css.pill, h.props.active === true && css.active, h.props.className ?? false)
        .attr('data-label', h.props.label)
        .children(h.props.label),
})
