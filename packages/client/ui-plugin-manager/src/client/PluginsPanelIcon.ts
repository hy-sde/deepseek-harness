/** Decorative pinwheel glyph shown for the plugin-manager entry in the sidebar panel list. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'

const PLUGIN_PINWHEEL_SYMBOL_ID = 'dsw-icon-plugin-pinwheel-outline-regular'

export const PluginsPanelIcon = Html.component({
  name: 'PluginsPanelIcon',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: componentProps<ComposedProps<'sidebar.panellist', string, never, undefined, object, never, 'pluginManager'>>(),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.svg
    .attr('width', String(h.props.size))
    .attr('height', String(h.props.size))
    .attr('data-icon', PLUGIN_PINWHEEL_SYMBOL_ID)
    .attr('aria-hidden', 'true')
    .children(h.use.attr('href', `#${PLUGIN_PINWHEEL_SYMBOL_ID}`)),
})
