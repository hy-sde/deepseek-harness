/** Visual body of a claimed command; the node and input shell own its lifecycle. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import css from './ReferenceChip.module.css'
import referenceCss from './composer-editor.module.css'

/** Inputs of one command chip body. */
export interface CommandChipProps {
  readonly token: string
}

/** Visual body of one claimed command. */
export const CommandChip = Html.component({
  name: 'CommandChip', props: Schema.Struct({ token: Schema.String }),
  model: Schema.Void, message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => h.span.class(referenceCss.reference, css.chip).children(
    h.span.class(css.label).children(h.props.token),
  ),
})
