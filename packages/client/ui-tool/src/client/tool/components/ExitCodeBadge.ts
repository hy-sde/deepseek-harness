/** Inline exit status for a settled command. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './ExitCodeBadge.module.css'

/** Props: the localized exit code or terminating signal label. */
export interface ExitCodeBadgeProps {
  readonly label: string
}

/**
 * Render a neutral capsule with a failure dot and a localized exit status.
 * @returns the exit status capsule.
 */
export const ExitCodeBadge = Html.component({
  name: 'ExitCodeBadge',
  props: componentProps<ExitCodeBadgeProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => Tag(h, { tone: 'neutral', className: css.badge }).children(
    h.span.class(css.dot).attr('aria-hidden', 'true'),
    h.props.label,
  ),
})
