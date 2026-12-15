/** Settled question batches rendered with the shared user-message surface. */
import { Schema } from 'effect'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { componentProps, ClipboardCopy, IconCheckOutlineRegular, IconCopyOutlineRegular, Tooltip, UserMessageBubble } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type { QuestionReplyData } from './question-reply.ts'
import { replyAnswerValues, replyClipboardText } from './question-reply.ts'
import css from './QuestionReplyView.module.css'

type QuestionReplyViewProps =
  PropsRuntime<'conversation.chat.node', 'question-reply'> & PropsRenderSlots<never> & PropsRenderFactories


  & PropsLocale<'question'>

/**
 * Render one answered batch with questions above their corresponding answers.
 * @param h - the owning view's HTML helper.
 * @param data - reply data.
 * @param t - question locale translator.
 * @returns The right-aligned, fully visible question-and-answer bubble.
 */
export function QuestionReplyBubble<Msg>(
  h: Html.H<Msg>,
  data: QuestionReplyData,
  t: PropsLocale<'question'>['t'],
): View.Content<Msg> {
  const copyText = replyClipboardText(data, t)
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false }).format(data.time)
  return h.div
    .class(css.row)
    .attr('data-question-reply', data.callId)
    .attr('data-reply-outcome', data.outcome)
    .attr('role', 'group')
    .attr('aria-label', t('reply.label'))
    .children(
      h.div.class(css.bubbleWidth).children(
        UserMessageBubble(h, { className: css.bubble }).children(
          data.questions.length === 0
            ? h.p.class(css.text).children(data.text)
            : h.dl.class(css.details).children(
              data.questions.map(question => h.div.key(question.id).children(
                h.dt.class(css.question).children(
                  question.header !== undefined && question.header !== question.question
                    ? h.span.class(css.header).children(question.header)
                    : undefined,
                  h.span.children(question.question),
                ),
                h.dd.class(css.answer).children(
                  replyAnswerValues(data, question.id).length === 0
                    ? t('reply.skipped')
                    : replyAnswerValues(data, question.id).join(', '),
                ),
              )),
            ),
        ),
      ),
      h.div.class(css.actions).children(
        h.span.class(css.time).children(time),
        ClipboardCopy(h, {
          props: { text: copyText },
          view: ({ copied, trigger }) => Tooltip(h, {
            props: { label: copied ? t('copied') : t('copy'), side: 'bottom' },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(
                trigger(h.button.class(css.action).attr('type', 'button').attr('aria-label', copied ? t('copied') : t('copy'))),
              ).children(copied
                ? IconCheckOutlineRegular(h, {})
                : IconCopyOutlineRegular(h, {})),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        }),
      ),
    )
}

/** Render recorded questions and answers without an expandable process row. */
export const QuestionReplyView = Html.component({
  name: 'QuestionReplyView',
  props: componentProps<QuestionReplyViewProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => QuestionReplyBubble(h, h.props.node.data, h.props.t),
})
