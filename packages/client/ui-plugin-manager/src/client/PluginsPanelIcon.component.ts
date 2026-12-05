/** Effect twin of PluginsPanelIcon: the sidebar panel-list glyph. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'

/** Decorative pinwheel glyph shown for the plugin-manager entry in the sidebar panel list. */
const PLUGIN_PINWHEEL_SYMBOL_ID = 'dsw-icon-plugin-pinwheel-outline-regular'
export const PluginsPanelIconEffect = Html.component({
  name: 'PluginsPanelIcon',
  model: Schema.Struct({}),
  message: Schema.Union([Schema.Struct({ _tag: Schema.Literal('Noop') })]),
  props: Schema.Struct({ size: Schema.Number }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const size = h.props.size as number
    return h.svg
      .attr('width', String(size))
      .attr('height', String(size))
      .attr('data-icon', PLUGIN_PINWHEEL_SYMBOL_ID)
      .attr('aria-hidden', 'true')
      .children(h.use.attr('href', `#${PLUGIN_PINWHEEL_SYMBOL_ID}`))
  },
})
