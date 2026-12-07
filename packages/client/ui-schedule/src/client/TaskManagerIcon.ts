/** Decorative occupant for the task-manager sidebar entry. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { IconClockOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'

/** Props the sidebar hands its panel icon. */
export type TaskManagerIconProps = ComposedProps<'sidebar.panellist', string, never, undefined, object, never, 'schedule.manager'>

/**
 * Render the clock glyph at the size the sidebar asks for; the sidebar owns
 * its accessible navigation label. The glyph is the row's direct icon child,
 * as on every other panel row.
 */
export const TaskManagerIcon = Html.component({
  name: 'TaskManagerIcon',
  props: componentProps<TaskManagerIconProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => IconClockOutlineRegular(h, { props: { size: h.props.size } }),
})
