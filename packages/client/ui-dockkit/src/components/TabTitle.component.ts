/** Title content shared by strip chips and floating-panel headers. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './dockkit.module.css'

/**
 * Effect UI port of the tab title: the same `span.tabTitle[data-dockkit-tab-title]`
 * shell the React {@link ./TabTitle.tsx | TabTitle} renders. The React twin takes
 * arbitrary ReactNode children; the Effect port takes the resolved title text —
 * caller-side composition stays at the surface wiring layer.
 *
 * @module
 */

/** Props: the title text; extra caller classes ride `className`. */
export interface TabTitleEffectProps {
  readonly title: string
  readonly className?: string
}

export const TabTitleEffect = Html.component({
  name: 'TabTitle',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    title: Schema.String,
    className: Schema.optional(Schema.String),
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h =>
    h.span
      .class(css.tabTitle, h.props.className ?? false)
      .attr('data-dockkit-tab-title', '')
      .children(h.props.title),
})
