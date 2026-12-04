/** Effect twin of TaskManagerIcon: the sidebar panel-list clock glyph. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './TaskManagerPage.module.css'

/**
 * Sprite id of the shared clock glyph; identical to the React icon's
 * `productIcon('clock-outline', 'regular')` target.
 */
const CLOCK_SYMBOL_ID = 'dsw-icon-clock-outline-regular'

/** Twin of the sidebar panel-list icon: one decorative clock glyph. */
export const TaskManagerIconEffect = Html.component({
  name: 'TaskManagerIcon',
  model: Schema.Struct({}),
  message: Schema.Union([
    Schema.Struct({
      _tag: Schema.Literal('Noop'),
    }),
  ]),
  props: Schema.Struct({
    size: Schema.Number,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h =>
    h.svg
      .class(css.rowGlyph ?? '')
      .attr('width', String(h.props.size as number))
      .attr('height', String(h.props.size as number))
      .attr('data-icon', CLOCK_SYMBOL_ID)
      .attr('aria-hidden', 'true')
      .children(h.use.attr('href', `#${CLOCK_SYMBOL_ID}`)),
})
