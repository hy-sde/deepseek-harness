/** Visual body of an atomic reference; identity and invalidation belong to its Lexical node. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps, ReferenceIconRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReferenceIconKind } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './ReferenceChip.module.css'
import referenceCss from './composer-editor.module.css'

/** Inputs of one reference chip body. */
export interface ReferenceChipProps {
  readonly label: string
  readonly appearance?: ReferenceIconKind | undefined
  readonly invalid: boolean
}

/** Visual body of one atomic reference chip. */
export const ReferenceChip = Html.component({
  name: 'ReferenceChip', props: componentProps<ReferenceChipProps>(),
  model: Schema.Void, message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => h.span.class(referenceCss.reference, css.chip,
    h.props.appearance === 'file' && !h.props.invalid && referenceCss.openable,
    h.props.invalid && css.invalid).attr('title', h.props.label).children(
    h.props.appearance === undefined
      ? h.span.class(css.marker).attr('aria-hidden', 'true').children('@')
      : ReferenceIconRegular(h, { props: { kind: h.props.appearance, size: 14, className: css.icon } }),
    h.span.class(css.label).children(h.props.label),
  ),
})
