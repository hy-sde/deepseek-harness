/** Plan-review presentation over one pending question: approve, or return to the composer. */
import { Effect, Schema } from 'effect'
import { Command } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  Button, componentProps, extractMarkdownPlainText, IconEditOutlineRegular, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives'

import type { PendingQuestion, PlanReview, QuestionComposerProps } from './contract/slots.ts'
import css from './PlanReviewPanel.module.css'

/** The panel's own props: the question domain face, the narrowed review, and the locale seat. */
export type PlanReviewPanelProps =
  { pending: PendingQuestion; review: PlanReview }
  & Pick<QuestionComposerProps, 'renderSlot'>
  & { t: QuestionComposerProps['t'] }

type PanelMessage =
  | { readonly _tag: 'Decide'; readonly label: string; readonly remote: boolean }
  | { readonly _tag: 'Discuss' }
  | { readonly _tag: 'Settled'; readonly failure: string | null; readonly remote: boolean }
  | { readonly _tag: 'Dismissed'; readonly failure: string | null }

/**
 * Render plan review controls; the submitted document opens in the sidebar.
 * @returns The plan-review takeover for this request.
 */
export const PlanReviewPanel = Html.component({
  name: 'PlanReviewPanel',
  props: componentProps<PlanReviewPanelProps>(),
  model: Schema.Struct({ busy: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: componentProps<PanelMessage>(),
}).make({
  init: () => ({ busy: false, error: null }),
  update: ($, message: PanelMessage) => {
    const { pending } = $.props
    if (message._tag === 'Settled') {
      if (message.failure !== null) return $.set({ busy: false, error: message.failure })
      if (!message.remote) return $.set({ busy: false, error: null })
      const Dismiss = Command.make('question/plan-dismiss', { args: {} }, () =>
        Effect.match(Effect.tryPromise({ try: () => pending.dismiss(), catch: cause => cause }), {
          onFailure: (cause): PanelMessage => ({
            _tag: 'Dismissed',
            failure: cause instanceof Error ? cause.message : String(cause),
          }),
          onSuccess: (): PanelMessage => ({ _tag: 'Dismissed', failure: null }),
        }))
      return $.set({ busy: false, error: null }).run(Dismiss.make({}))
    }
    if (message._tag === 'Dismissed') {
      return message.failure === null ? $.model : $.set({ busy: false, error: $.props.t('status.sent') })
    }
    if ($.model.busy) return $.model
    if (message._tag === 'Discuss') {
      const Dismiss = Command.make('question/plan-discuss', { args: {} }, () =>
        Effect.match(Effect.tryPromise({ try: () => pending.dismiss(), catch: cause => cause }), {
          onFailure: (cause): PanelMessage => ({
            _tag: 'Settled', failure: cause instanceof Error ? cause.message : String(cause), remote: false,
          }),
          onSuccess: (): PanelMessage => ({ _tag: 'Settled', failure: null, remote: false }),
        }))
      return $.set({ busy: true, error: null }).run(Dismiss.make({}))
    }
    const send = () => pending.answer({ answers: [{ id: $.props.review.id, selected: [message.label] }] })
    const Decide = Command.make('question/plan-decide', { args: {} }, () =>
      Effect.match(Effect.tryPromise({ try: send, catch: cause => cause }), {
        onFailure: (cause): PanelMessage => ({
          _tag: 'Settled', failure: cause instanceof Error ? cause.message : String(cause), remote: message.remote,
        }),
        onSuccess: (): PanelMessage => ({ _tag: 'Settled', failure: null, remote: message.remote }),
      }))
    return $.set({ busy: true, error: null }).run(Decide.make({}))
  },
  view: (h, model) => {
    const { pending, review, t, renderSlot } = h.props
    const title = extractMarkdownPlainText(review.plan, { mode: 'first-line' })
    const description = extractMarkdownPlainText(review.plan, { mode: 'first-paragraph' })
    const busy = model.busy
    return h.div.class(css.frame).attr('data-plan-review-key', pending.key).children(
      h.section.class(css.card).attr('aria-label', review.question).attr('aria-busy', busy ? 'true' : undefined).children(
        h.div.class(css.strip).children(
          StateDot(h, { props: { state: busy ? 'ongoing' : 'warning' } }),
          t('plan.header'),
          h.div.class(css.previewActions).children(
            renderSlot(h, 'conversation.plan-review.actions', { review, requestKey: pending.key }),
          ),
        ),
        h.div.class(css.summary).children(
          h.h3.class(css.title).children(title),
          description === title ? undefined : h.p.class(css.description).children(description),
        ),
        h.div.class(css.footer).children(
          h.div.class(css.feedback).attr('role', 'status').children(model.error),
          h.div.class(css.actions).children(
            Button(h, { variant: 'outline', className: css.discuss })
              .attr('disabled', busy ? 'true' : undefined)
              .on('click', () => ({ _tag: 'Discuss' }))
              .children(
                IconEditOutlineRegular(h, { props: { size: 14 } }),
                t('plan.discuss'),
              ),
            Button(h, { variant: 'primary' })
              .attr('title', review.approve.description)
              .attr('disabled', busy ? 'true' : undefined)
              .on('click', () => ({
                _tag: 'Decide',
                label: review.approve.label,
                remote: pending.snapshot().channel === 'rpc',
              }))
              .children(t('plan.approve')),
          ),
        ),
      ),
    )
  },
})
