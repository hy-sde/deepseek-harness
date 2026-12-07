/** Display-only command references; command execution stays with the original command input. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps, ReferenceChip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'

/**
 * Render one confirmed command token without adding an activation action.
 */
export const GoalCommandReference = Html.component({
  name: 'GoalCommandReference',
  props: componentProps<ComposedProps<'conversation.user.text.node', 'command', never, undefined, object>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => ReferenceChip(h, { appearance: 'command', label: `/${h.props.node.data.name}`, title: h.props.raw }),
})
