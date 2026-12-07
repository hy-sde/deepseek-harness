/** Built-in Environment section: one shared title over the rows other plugins register. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { EnvironmentSectionProps } from './slots.ts'

/** Render the Environment rows into the section body. */
export const EnvironmentSection = Html.component({
  name: 'EnvironmentSection',
  props: componentProps<EnvironmentSectionProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.span.style({ display: 'contents' }).children(
    h.props.renderSlot(h, 'conversation.session.panel.environment.row', { presentation: h.props.presentation, dismissOverlay: h.props.dismissOverlay }),
  ),
})
