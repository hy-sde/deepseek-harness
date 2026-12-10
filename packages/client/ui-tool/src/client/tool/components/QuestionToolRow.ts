/** Question-owned summary action and transcript disclosure. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps, DisclosureRow, IconInspectOutlineRegular, IconQuestionOutlineRegular, TextShimmer } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import { formatToolBody } from '../models/tool-call-model.ts'
import type { AskQuestionCardModel } from '../models/ask-question-card-model.ts'
import type { ToolRowState } from '../models/tool-call-model.ts'
import { AskQuestionCard } from './AskQuestionCard.ts'
import css from './ToolRow.module.css'
import questionCss from './QuestionToolRow.module.css'

/** Question transcript, panel action, and disclosure state. */
export interface QuestionToolRowProps {
  readonly t: TranslateNS<'conversation'>
  readonly summary: string
  readonly bodyRaw?: string | null | undefined
  readonly output?: string | null | undefined
  readonly askQuestion?: AskQuestionCardModel | null | undefined
  readonly state: ToolRowState
  readonly inspect?: (() => void) | undefined
  readonly openPanel: () => boolean
  readonly panelLabel: string
}

/**
 * Render a question with its answer-panel entry point.
 * @returns The question's summary and optional expanded record.
 */
export const QuestionToolRow = Html.component({
  name: 'QuestionToolRow',
  props: componentProps<QuestionToolRowProps>(),
  model: Schema.Struct({ expanded: Schema.optional(Schema.Boolean) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({}),
  update: $ => $.evolve({ expanded: current => current !== true }),
  view: (h, model) => {
    const { t, summary, bodyRaw, output, askQuestion, state, inspect, openPanel, panelLabel } = h.props
    const expandable = bodyRaw != null || output != null || askQuestion != null
    const open = model.expanded === true && expandable
    return h.div.class(css.root).attr('data-variant', 'others').attr('data-tool', 'ask_user_question').attr('data-state', state).children(
      state === 'running' ? h.span.class(css.visuallyHidden).children(t('row.running')) : undefined,
      DisclosureRow(
        h,
        {
          rowClassName: css.row,
          leadingClassName: css.leading,
          titleClassName: css.title,
          chevronClassName: css.chevron,
          icon: IconQuestionOutlineRegular(h, { key: 'leading' }),
          title: t('ask.rowTitle'),
          running: state === 'running',
          open,
          expandable,
          keepContentWhenOpen: true,
          onToggle: () => ({ _tag: 'Toggle' }) as const,
          collapsedContent: summary !== ''
            ? h.span.key('summary').style({ display: 'contents' }).children(
              h.span.class(css.sep).attr('aria-hidden', 'true'),
              h.span.class(css.summary).children(TextShimmer(h, { active: state === 'running', text: summary })),
            )
            : undefined,
          // DisclosureRow shimmers its collapsed content by copying it into an
          // inert decoration while the row runs, and a keyed icon cannot appear
          // twice under one parent. The pill is an independent action, so it
          // rides the accessory slot outside the shimmer and the toggle.
          headerAccessory: h.button
            .class(questionCss.panelButton)
            .attr('type', 'button')
            .on('click', () => (openPanel() ? undefined : { _tag: 'Toggle' } as const))
            .on('keydown', () => undefined)
            .children(IconQuestionOutlineRegular(h, {}), panelLabel),
        },
        open
          ? h.div.class(css.bodyWrap).children(
            askQuestion != null
              ? AskQuestionCard(h, askQuestion)
              : h.div.class(css.ioCard).children(
                bodyRaw != null
                  ? h.div.class(css.ioSection).children(
                    h.span.class(css.ioLabel).children(t('row.input')),
                    h.span.class(css.ioText).children(formatToolBody('others', bodyRaw)),
                  )
                  : undefined,
                bodyRaw != null && output != null ? h.span.class(css.ioDivider).attr('aria-hidden', 'true') : undefined,
                output != null
                  ? h.div.class(css.ioSection).children(
                    h.span.class(css.ioLabel).children(t('row.output')),
                    h.span.class(css.ioText).children(output),
                  )
                  : undefined,
              ),
            inspect !== undefined
              ? h.button.class(css.inspectButton).attr('type', 'button').on('click', () => { inspect(); return undefined })
                .children(IconInspectOutlineRegular(h, {}), t('row.inspect'))
              : undefined,
          )
          : undefined,
      ),
    )
  },
})
