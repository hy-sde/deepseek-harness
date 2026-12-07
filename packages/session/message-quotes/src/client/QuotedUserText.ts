/** Literal display for text-derived quote nodes. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps, QuotePreview } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'

/**
 * Display decoded quote text without further interpretation.
 * The excerpt is the shared literal preview, with the clipped full text on hover.
 */
export const QuotedUserText = Html.component({
  name: 'QuotedUserText',
  props: componentProps<ComposedProps<'conversation.user.text.node', 'quote', never, undefined, object>>(),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: $ => $.model,
  view: h => QuotePreview(h, { props: { text: h.props.node.data.text } }),
})
