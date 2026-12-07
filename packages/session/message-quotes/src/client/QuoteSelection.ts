/** Quote action rendered through the Chat text-interaction Slot. */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import css from './QuoteSelection.module.css'

/** Whether the Session still accepts a composer insertion. */
function writableSession(session: SessionSnapshot): boolean {
  return !session.removed
    && (session.subagent === null || session.subagent.address.mode === 'continuable')
}

const WritableRead = atomRead('message-quotes/writable', writableSession)

const Validity = Mount.makeStream('QuoteSelection.Validity', {
  args: { writable: Schema.Boolean },
}, (_node, initial, changes) => Stream.callback<'Dismiss'>(queue => Effect.gen(function*() {
  const report = (writable: boolean): void => {
    if (!writable) Queue.offerUnsafe(queue, 'Dismiss')
  }
  report(initial.writable)
  yield* Stream.runForEach(changes, next => Effect.sync(() => { report(next.writable) }))
})))

/**
 * Render the action for a selection admitted by the Quote plugin.
 * The action disappears as soon as the Session stops accepting composer input,
 * and that transition dismisses the surrounding interaction surface.
 */
export const QuoteSelectionAction = Html.component({
  name: 'QuoteSelectionAction',
  props: componentProps<ComposedProps<'conversation.chat.text-interaction', 'quote', never, undefined, object, never, 'messageQuotes'>>(),
  model: Schema.Null,
  message: Schema.Literal('Dismiss'),
  reads: { writable: { owner: WritableRead, select: (_model, props) => props.sources.session } },
}).make({
  init: () => null,
  update: ($) => {
    $.props.dismiss()
    return $.model
  },
  view: (h) => {
    const writable = h.reads.writable
    return h.span.style({ display: 'contents' })
      .onMount(Validity({ writable }))
      .children(writable
        ? h.button
          .attr('type', 'button')
          .class(css.action)
          .attr('aria-label', h.props.t('quote.add'))
          .on('pointerdown', () => undefined, { preventDefault: true })
          .on('click', () => {
            const text = h.props.readText()
            if (text === null) { h.props.dismiss(); return undefined }
            if (!h.props.inputActions.insertQuote(text)) return undefined
            h.props.clearSelection()
            h.props.dismiss()
            return undefined
          })
          .children(h.props.t('quote.add'))
        : null)
  },
})
