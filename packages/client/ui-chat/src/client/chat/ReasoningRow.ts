/** Assistant reasoning disclosure, independent of Tool-call presentation. */
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Schema } from 'effect'
import type { Atom } from 'effect/reactivity'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  DisclosureRow, IconThinkOutlineRegular, TextShimmer, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { reasoningText } from '../reasoning-text.ts'
import a11yCss from './accessibility.module.css'
import css from './ReasoningRow.module.css'

const ResetRead = atomRead('chat/reasoning/reset', (value: number) => value)

/** Props of one reasoning row. */
export interface ReasoningRowProps {
  /** Complete or streaming reasoning text. */
  readonly text: string
  /** Whether this block is the streaming tail. */
  readonly running: boolean
  /** Whether this row is a select-to-ask source; ignored while streaming. */
  readonly textInteractionSource?: boolean | undefined
  /** Enclosing-Turn reset generation; a change collapses the row. */
  readonly reset: Atom.Atom<number>
  /** Owner-resolved preview policy. */
  readonly preview: boolean
  /** Expanded body from the owned reasoning Body Slot. */
  readonly body?: (() => View.Content<never>) | undefined
  /** The owning view's locale seat. */
  readonly t: ChatViewSlotProps['t']
}

/** Messages the row and its owning body exchange. */
export type ReasoningRowMessage = { readonly _tag: 'Toggle' }

function firstLine(text: string): string {
  const newline = text.indexOf('\n')
  return newline === -1 ? text : text.slice(0, newline)
}

/**
 * First line of the last paragraph that started before the text ends, tracking
 * paragraph separators for streaming previews.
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

/**
 * Render one assistant reasoning block collapsed until the reader opens it.
 * The collapsed summary omits double-asterisk markers; expanded content renders
 * the complete Markdown with secondary typography. A streaming preview advances
 * when a paragraph's first line completes. Mode changes toggle CSS display
 * without unmounting collapsed summaries.
 */
export const ReasoningRow = Html.component({
  name: 'ReasoningRow',
  props: componentProps<ReasoningRowProps>(),
  model: Schema.Struct({ expandedVersion: Schema.NullOr(Schema.Number) }),
  reads: { reset: { owner: ResetRead, select: (_model, props) => props.reset } },
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({ expandedVersion: null }),
  update: ($, message) => {
    if (message._tag !== 'Toggle') return $.model
    const nextVersion = $.model.expandedVersion === null ? -1 : null
    return $.set({ expandedVersion: nextVersion })
  },
  view: (h, model) => {
    const props = h.props
    const rawText = props.text
    const running = props.running
    const text = reasoningText(rawText)
    const hidden = text !== rawText && text.trim() === ''
    if (hidden) return h.span.attr('hidden', '')
    const expanded = model.expandedVersion !== null
      && (model.expandedVersion === -1 || model.expandedVersion === h.reads.reset)
    const preview = props.preview
    const summaryText = running ? latestCompletedParagraphFirstLine(text) : firstLine(text)
    const summary = summaryText.replaceAll('**', '')
    const textInteractionSourceAttr = props.textInteractionSource === true && !running ? '' : undefined
    const content = expanded
      ? h.div
        .class(css.thinkBody)
        .attr('data-text-interaction-source', textInteractionSourceAttr)
        .children(props.body?.())
      : undefined
    return h.div
      .class(css.root)
      .attr('data-variant', 'think')
      .attr('data-state', running ? 'running' : 'ok')
      .attr('data-expanded', expanded ? 'true' : undefined)
      .attr('data-preview', preview ? 'true' : undefined)
      .children(
        running ? h.span.class(a11yCss.visuallyHidden).children(props.t('row.running')) : undefined,
        DisclosureRow(h, {
          title: props.t('message.think'),
          open: expanded,
          expandable: true,
          running,
          expandOnRowClick: true,
          rowClassName: css.row,
          leadingClassName: css.leading,
          titleClassName: css.title,
          icon: IconThinkOutlineRegular(h, { props: { size: 14 } }),
          onToggle: () => ({ _tag: 'Toggle' }),
          collapsedContent: [
            h.span.class(css.separator).attr('data-shimmer-decoration', '').attr('aria-hidden', 'true'),
            h.span.class(css.summary).attr('data-streaming', running ? 'true' : undefined).children(
              h.span.class(css.summaryText).children(TextShimmer(h, { text: summary, active: running })),
            ),
          ],
        }, content),
      )
  },
})
