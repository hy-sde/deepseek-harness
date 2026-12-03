/**
 * Effect UI port of the assistant reasoning disclosure, mirroring the React
 * {@link ./ReasoningRow.tsx | ReasoningRow}: one collapsed-until-opened row
 * with the derived summary, streaming state, and preview policy.
 *
 * Differences from React (documented for M6): the live `useDisclosure` /
 * `usePresentation` seats arrive as plain props read by the owner (expanded
 * state and preview policy are owner inputs here, and the write face is the
 * same dispatch: toggling reports a `Toggle` message, expanded content keeps
 * rendering the reasoning body children the owner's `renderBody` seat builds
 * from this row's payload). The React row
 * composes the DisclosureRow and TextShimmer primitives; this twin restates
 * their DOM inline against the primitives' own CSS modules, exactly like
 * {@link ./CommandStatusRow.component.ts | CommandStatusRowEffect}.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { reasoningText } from '../reasoning-text.ts'
import cssDisclosure from '@deepseek-ai/dsh-client-ui-primitives/src/DisclosureRow.module.css'
import cssShimmer from '@deepseek-ai/dsh-client-ui-primitives/src/TextShimmer.module.css'
import css from './ReasoningRow.module.css'
import a11yCss from './accessibility.module.css'

/** Props the Effect mount binds for the reasoning row. */
export interface ReasoningRowEffectProps {
  /** Complete or streaming reasoning text. */
  readonly text: string
  /** Whether this block is the streaming tail. */
  readonly running: boolean
  /** Whether the owner resolved this row as a select-to-ask target (React gate: settled && message-bound). */
  readonly textInteractionSource: boolean
  readonly expanded: boolean
  /** Owner-resolved preview policy (React twin reads the usePresentation seat). */
  readonly preview: boolean
  /** Render the reasoning body slot children (owner composes the slot; the row closure carries the per-row payload). */
  readonly renderBody: (row?: { readonly rawText: string; readonly text?: string | undefined; readonly running: boolean }) =>
    View.Input<ReasoningRowEffectMessage, never> | undefined
  /** Locale reader. */
  readonly t: (key: string) => string
}

/** Messages the row's controls report. */
export type ReasoningRowEffectMessage = { readonly _tag: 'Toggle' }

const THINK_ICON_ID = 'dsw-icon-think-outline-regular'
const CHEVRON_UP_ID = 'dsw-icon-chevron-up-outline-regular'

/** First line of the text; whole text when it has no newline. */
function firstLine(text: string): string {
  const newline = text.indexOf('\n')
  return newline === -1 ? text : text.slice(0, newline)
}

/**
 * First line of the last paragraph that started before the text ends, tracking
 * paragraph separators the same way the React twin does for streaming previews.
 */
function latestCompletedParagraphFirstLine(text: string): string {
  let summary = ''
  let paragraphStart = 0
  const separator = /\r?\n(?:[\t ]*\r?\n)+/g
  while (true) {
    const nextParagraph = separator.exec(text)
    const paragraphEnd = nextParagraph === null
      ? text.length
      : nextParagraph.index + nextParagraph[0].indexOf('\n')
    const newline = text.indexOf('\n', paragraphStart)
    if (newline !== -1 && newline <= paragraphEnd) {
      const candidate = text.slice(paragraphStart, newline).trim()
      if (candidate !== '') summary = candidate
    }
    if (nextParagraph === null) return summary
    paragraphStart = nextParagraph.index + nextParagraph[0].length
  }
}

export const ReasoningRowEffect = Html.component({
  name: 'ReasoningRow',
  model: Schema.Struct({}),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  events: Schema.Struct({ _tag: Schema.Literal('Toggled') }),
  props: Schema.Struct({
    text: Schema.String,
    running: Schema.Boolean,
    expanded: Schema.Boolean,
    preview: Schema.Boolean,
    textInteractionSource: Schema.Boolean,
    renderBody: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Toggle') return $.emit({ _tag: 'Toggled' })
    return $.model
  },
  view: (h) => {
    const props = h.props as ReasoningRowEffectProps
    const rawText = props.text
    const running = props.running
    const expanded = props.expanded
    const preview = props.preview
    const textInteractionSource = props.textInteractionSource
    const renderBody = props.renderBody as ReasoningRowEffectProps['renderBody']
    const t = props.t as ReasoningRowEffectProps['t']
    const svgIcon = (id: string) =>
      h.svg
        .attr('data-icon', id)
        .attr('aria-hidden', 'true')
        .attr('width', '14')
        .attr('height', '14')
        .children(h.use.attr('href', `#${id}`))
    const text = reasoningText(rawText)
    const hidden = text !== rawText && text.trim() === ''
    if (hidden) return h.el('span').attr('class', '')
    const summaryText = running ? latestCompletedParagraphFirstLine(text) : firstLine(text)
    const summary = summaryText.replaceAll('**', '')
    const open = expanded
    // React renders the separator span as a sibling before the summary span
    // (not nested): nesting loses the summary's flex sizing and the streaming
    // mask covers the separator.
    const collapsedContent = [
      h.span.class(css.separator).attr('data-shimmer-decoration', '').attr('aria-hidden', 'true'),
      h.span
        .class(css.summary)
        .attr('data-streaming', running ? 'true' : undefined)
        .children(
          h.span
            .class(css.summaryText)
            .children(
              h.span
                .class(cssShimmer.root)
                .attr('data-shimmer', running ? 'true' : '')
                .children(
                  h.span
                    .class(cssShimmer.content)
                    .children(h.span.class(cssShimmer.text).attr('data-shimmer-text', running ? summary : '').children(running ? '' : summary)),
                  running
                    ? h.span
                      .class(cssShimmer.decoration)
                      .attr('aria-hidden', 'true')
                      .children(
                        h.span.class(cssShimmer.sweep).children(
                          h.span.class(`${cssShimmer.content} ${cssShimmer.highlight}`).children(
                            h.span.class(cssShimmer.text).attr('data-shimmer-text', summary).children(''),
                          ),
                        ),
                      )
                    : undefined,
                ),
            ),
        ),
    ]
    const content = expanded
      ? h.div
        .class(css.thinkBody)
        .attr('data-text-interaction-source', textInteractionSource && !running ? '' : undefined)
        .children(renderBody({ rawText, text, running }))
      : undefined
    const leading = open
      ? svgIcon(CHEVRON_UP_ID)
      : h.span.class(cssDisclosure.iconIdle).children(svgIcon(THINK_ICON_ID))
    return h.div
      .class(css.root)
      .attr('data-variant', 'think')
      .attr('data-state', running ? 'running' : 'ok')
      .attr('data-expanded', open ? 'true' : undefined)
      .attr('data-preview', preview ? 'true' : undefined)
      .children(
        running ? h.span.class(a11yCss.visuallyHidden).children(t('row.running')) : undefined,
        h.div
          .class(cssDisclosure.root)
          .attr('data-open', open ? 'true' : undefined)
          .children(
            h.div
              .class(cssDisclosure.header)
              .attr('data-disclosure-header', '')
              .children(
                h.div
                  .class(`${cssDisclosure.row} ${css.row}`)
                  .attr('data-disclosure-row', '')
                  .attr('data-expandable', 'true')
                  .attr('role', 'button')
                  .attr('tabindex', '0')
                  .attr('aria-expanded', open ? 'true' : 'false')
                  .on('click', () => ({ _tag: 'Toggle' }))
                  .on('keydown', (event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return undefined
                    return { _tag: 'Toggle' }
                  })
                  .children(
                    h.span.class(`${cssDisclosure.leading} ${css.leading}`).children(leading),
                    h.span
                      .class(cssShimmer.root)
                      .attr('data-shimmer', running ? 'true' : '')
                      .children(
                        h.span
                          .class(cssShimmer.content)
                          .children(
                            h.span
                              .class(`${cssDisclosure.title} ${css.title} ${cssShimmer.text}`)
                              .attr('data-shimmer-text', running ? t('message.think') : undefined)
                              .children(running ? '' : t('message.think')),
                            ...(open ? [] : collapsedContent),
                          ),
                        running
                          ? h.span
                            .class(cssShimmer.decoration)
                            .attr('aria-hidden', 'true')
                            .children(
                              h.span.class(cssShimmer.sweep).children(
                                h.span.class(`${cssShimmer.content} ${cssShimmer.highlight}`).children(
                                  h.span
                                    .class(`${cssDisclosure.title} ${css.title} ${cssShimmer.text}`)
                                    .attr('data-shimmer-text', t('message.think'))
                                    .children(''),
                                  ...(open ? [] : collapsedContent),
                                ),
                              ),
                            )
                          : undefined,
                      ),
                  ),
              ),
            open ? content : undefined,
          ),
      )
  },
})
