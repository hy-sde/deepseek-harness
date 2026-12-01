/**
 * Effect UI port of ShortcutKeys: same DOM shape as the React
 * {@link ./ShortcutKeys.tsx | ShortcutKeys} — one `span.keys` whose children are
 * `kbd.key` chips in key order, with `+` rendered as `kbd.separator` and the
 * tooltip-variant classes (`keys.tooltip`, `keys.joined`) preserved.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './ShortcutKeys.module.css'

/** Props: the key chips in display order, optional tooltip variant, extra class. */
export interface ShortcutKeysEffectProps {
  readonly keys: ReadonlyArray<string>
  readonly variant?: 'plain' | 'tooltip'
  readonly className?: string
}

export const ShortcutKeysEffect = Html.component({
  name: 'ShortcutKeys',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    keys: Schema.Array(Schema.String),
    variant: Schema.optional(Schema.Literals(['plain', 'tooltip'])),
    className: Schema.optional(Schema.String),
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const variant = h.props.variant ?? 'plain'
    return h.span
      .class(
        css.keys,
        variant === 'tooltip' && css.tooltip,
        variant === 'tooltip' && h.props.keys.includes('+') && css.joined,
        h.props.className ?? false,
      )
      .children(...h.props.keys.map(key => h.kbd.class(key === '+' ? css.separator : css.key).children(key)))
  },
})
