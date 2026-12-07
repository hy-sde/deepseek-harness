/** File-drag failure presentation in the existing application overlay. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { componentProps, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'

/** Localized transient failure, with identity for restarting its presentation lifetime. */
export interface FileDragFailure {
  readonly text: string
  readonly sequence: number
}

/** Registration-owned feedback source and dismissal callback. */
export interface FileDragFeedbackInjected {
  readonly sources: { readonly failure: ObservableSnapshot<FileDragFailure | null> }
  readonly dismiss: () => void
}

const FeedbackMessage = Schema.Union([Schema.Struct({ _tag: Schema.Literal('Done') })])

/**
 * Keep transient failures visible after their originating source unmounts.
 * The owning source and dismissal callback arrive through the registration's
 * inject face; the sequence key restarts the toast's hold and fade.
 */
export const FileDragFeedback = Html.component({
  name: 'FileDragFeedback',
  props: componentProps<ComposedProps<'shell.overlay', string, never, undefined, FileDragFeedbackInjected>>(),
  model: Schema.Null,
  message: FeedbackMessage,
  reads: {
    failure: {
      owner: atomRead('FileDragFeedback.failure', (value: FileDragFailure | null) => value),
      select: (_model, props) => props.sources.failure,
    },
  },
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'Done') $.props.dismiss()
    return $.model
  },
  view: (h) => {
    const failure = h.reads.failure
    if (failure === null) return h.span.attr('hidden', '')
    return Toast(h, {
      key: String(failure.sequence),
      props: { text: failure.text },
      onEmit: { Done: () => ({ _tag: 'Done' as const }) },
    })
  },
})
