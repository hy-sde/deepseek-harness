/** The `settings.section.view` Factory: one settings page entry, wherever a surface shows it. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'

/**
 * Render the requested entry with the caller's leave action.
 * @param h - the owning view helper.
 * @returns the entry, or nothing when no entry has that id.
 */
export const SettingsSectionView = Html.component({
  name: 'SettingsSectionView',
  props: componentProps<FactoryComponentPropsOf<'settings.section.view'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.span.style({ display: 'contents' }).children(
    h.props.renderSlot(h, 'settings.section', { close: h.props.close }, { only: h.props.id }),
  ),
})
