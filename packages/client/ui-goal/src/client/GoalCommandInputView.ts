/** Right-aligned `/goal` input bubble without ordinary message actions. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import { GOAL_COMMAND } from './goal-command-input.ts'
import css from './GoalCommandInputView.module.css'

const GOAL_COMMANDS = [{ start: 0, end: GOAL_COMMAND.length + 1, name: GOAL_COMMAND }] as const

type GoalCommandInputViewProps = ComposedProps<
  'conversation.chat.node', 'command-input', never, undefined, object, never, 'goal'
>

/**
 * The echoed line decorates its leading `/goal` token as a command chip — the
 * run this Node projects is the fact that that token was a command — and keeps
 * the objective, `/goal` mentions included, as plain text.
 */
export const GoalCommandInputView = Html.component({
  name: 'GoalCommandInputView',
  props: componentProps<GoalCommandInputViewProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const data = h.props.node.data
    return h.div.class(css.row).attr('data-command-input', '').attr('role', 'group')
      .attr('aria-label', h.props.t('commandInput.aria')).children(
        h.div.class(css.stack).children(
          h.div.class(css.bubble).children(
            h.props.renderFactorySlot(h, 'conversation.user.text', {
              text: data.text,
              facts: { commands: GOAL_COMMANDS },
              interactive: false,
            }),
          ),
        ),
      )
  },
})
