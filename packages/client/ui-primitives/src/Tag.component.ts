/**
 * Effect UI port of Tag (read-only capsule badge): same DOM shape as the React
 * {@link ./Tag.tsx | Tag} — one `span` carrying the CSS-module `tag` class and a
 * `data-tone` attribute — so both engines render identically.
 *
 * Interop contract: consumers keep using the React `Tag` for slot components;
 * Effect-mounted trees (M5+ waves) consume this component. Tone and label come
 * through the props schema; interactivity belongs to Pill.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './Tag.module.css'

/** Tone literal shared with the React Tag surface. */
export const TagToneEffect = Schema.Literals([
  'outline', 'solid', 'neutral', 'quiet', 'success', 'info', 'warning', 'danger',
])

/** Props: the visible tone, an extra class token, and the badge text. */
export interface TagEffectProps {
  readonly tone?: typeof TagToneEffect.Type
  readonly className?: string
  readonly label: string
}

export const TagEffect = Html.component({
  name: 'Tag',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    tone: Schema.optional(TagToneEffect),
    className: Schema.optional(Schema.String),
    label: Schema.String,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h =>
    h.span
      .class(css.tag, h.props.className ?? false)
      .attr('data-tone', h.props.tone ?? 'outline')
      .children(h.props.label),
})
