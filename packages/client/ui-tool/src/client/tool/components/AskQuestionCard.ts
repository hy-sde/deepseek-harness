/** Ask-user transcript rendering from validated plain card data. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { AskQuestionCardModel } from '../models/ask-question-card-model.ts'
import css from './AskQuestionCard.module.css'

/**
 * Render a validated ask-user transcript from plain card data.
 * @param h - the row's HTML helper.
 * @param card - localized transcript card data.
 * @returns the readable answered or unanswered question list.
 */
export function AskQuestionCard<Msg>(h: Html.H<Msg>, card: AskQuestionCardModel): View.Content<Msg> {
  if (card.kind === 'unanswered') {
    return h.div.class(css.card).children(
      h.p.class(css.verdict).children(card.verdict),
      h.ul.class(css.questionList).children(
        card.questions.map(question => h.li.key(question.id).class(css.unansweredQuestion).children(question.question)),
      ),
    )
  }
  return h.dl.class(css.card).children(
    card.questions.map(question => h.div.key(question.id).class(css.item).children(
      h.dt.class(css.question).children(question.question),
      h.dd.class(css.answer).children(
        question.answers.length === 0
          ? h.span.class(css.skipped).children(card.skippedLabel)
          : question.answers.map((answer, index) => h.span
            .key(`${question.id}-${String(index)}`)
            .class(css.answerLine)
            .children(answer)),
      ),
    )),
  )
}
