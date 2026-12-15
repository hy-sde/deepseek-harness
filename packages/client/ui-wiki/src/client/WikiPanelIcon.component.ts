/**
 * Effect UI port of the wiki sidebar entry glyph: same DOM as the React
 * {@link ./WikiPanelIcon.tsx | WikiPanelIcon} — one decorative span with the
 * `❖` glyph, sized by the panel icon owner props.
 *
 * The glyph is static, so the twin holds no model: the `size` seat arrives as
 * a plain prop (the closeout wiring reads it from the panel-list owner), and
 * `active`/interaction seats stay opaque until the registration flips.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import css from './WikiPanelIcon.module.css'

/** Props the Effect mount binds for the wiki icon. */
export interface WikiPanelIconEffectProps {
  /** Glyph font size in px (the panel-list owner's `size` seat). */
  readonly size: number
  /** Whether the wiki panel is the active dock entry. */
  readonly active: boolean
}

/** Effect UI wiki sidebar entry glyph sized by the panel-list owner. */
export const WikiPanelIconEffect = Html.component({
  name: 'WikiPanelIcon',
  model: Schema.Struct({}),
  message: Schema.Union([
    Schema.Struct({
      _tag: Schema.Literal('Noop'),
    }),
  ]),
  props: componentProps<ComposedProps<'sidebar.panellist', string, never, undefined, object, never, 'wiki'>>(),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h =>
    h.span
      .class(css.glyph)
      .style({ fontSize: `${h.props.size}px` })
      .attr('aria-hidden', 'true')
      .children('❖'),
})
