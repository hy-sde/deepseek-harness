import { Command, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { componentProps } from './props.ts'
import { CopyOutput, ResetCopied } from './output-block-commands.ts'
import { FoldToggle } from './FoldToggle.tsx'
import { CodeToolbar, type CodeToolbarLabels } from './CodeToolbar.tsx'
import cardCss from './CodeCard.module.css'
import { highlightLines, supportsHighlighting } from './markdown/highlight.ts'
import { GrammarRevision } from './code-highlighting.ts'
import { observeHighlightViewport } from './markdown/useViewportHighlighting.ts'
import css from './ReadBlock.module.css'

/**
 * Content lines shown before the height cap collapses the middle. Matches
 * TerminalBlock's default so a long read and a long command output cut at the
 * same place in the same flow.
 */
export const DEFAULT_READ_MAX_LINES = 16

/** One line of the read window: its file line number and its text (no trailing newline). */
export interface ReadBlockLine {
  /** 1-based line number in the file (a window past an offset keeps the file's own numbering). */
  number: number
  /** The line's text, already truncated to the read tool's per-line cap. */
  text: string
}

export interface ReadBlockProps {
  /** Banner label (the file path, or a tool-supplied replacement title); omitted draws no label. */
  label?: string | undefined
  /** The returned window's lines, in file order, each keeping its file line number. */
  lines: readonly ReadBlockLine[]
  /** Localized chrome supplied by the owning render site. */
  labels: ReadBlockLabels
  /** Exact total line count in the file, for the "showing N of M" note when the read is a window. */
  totalLines: number
  /** Grammar hint (a file-extension-derived language id); unknown or absent = plain monospace. */
  lang?: string | undefined
  /** Height cap in content lines before the middle collapses (default {@link DEFAULT_READ_MAX_LINES}). */
  maxLines?: number | undefined
  /** Extra class merged onto the wrapper (callers position; this component draws). */
  className?: string | undefined
}

/** Localized chrome for {@link ReadBlock}. */
export interface ReadBlockLabels extends CodeToolbarLabels {
  window: (shown: number, total: number) => string
  copy: string
  copied: string
  collapseAria: string
  expandAria: (hidden: number) => string
  collapse: string
  expand: (hidden: number) => string
}

const ActivateHighlighting = Mount.make('ReadBlock.ActivateHighlighting', {}, (element: HTMLDivElement) =>
  Effect.callback<boolean>((resume) => {
    const release = observeHighlightViewport(element, () => { resume(Effect.succeed(true)) })
    return Effect.sync(release)
  }))

/** Native file window with viewport-lazy highlighting and scoped copy feedback. */
export const ReadBlock = Html.component({
  name: 'ReadBlock',
  props: componentProps<ReadBlockProps>(),
  model: Schema.Struct({ expanded: Schema.Boolean, copied: Schema.Boolean, wrapped: Schema.Boolean, activated: Schema.Boolean }),
  message: UiSchema.TaggedEnum({ Toggle: {}, Wrap: {}, Activate: {}, Copy: {}, Copied: { ok: Schema.Boolean }, ResetCopied: {} }),
  reads: { grammar: GrammarRevision },
}).make({
  init: () => ({ expanded: false, copied: false, wrapped: false, activated: false }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle': return $.evolve({ expanded: !$.model.expanded })
      case 'Wrap': return $.evolve({ wrapped: !$.model.wrapped })
      case 'Activate': return $.evolve({ activated: true })
      case 'Copy': return $.model.copied || $.props.lines.length === 0 ? $.model
        : $.run(CopyOutput.make({ text: $.props.lines.map(line => line.text).join('\n') })
          .pipe(Command.map(ok => ({ _tag: 'Copied' as const, ok }))))
      case 'Copied': return message.ok
        ? $.evolve({ copied: true }).run(ResetCopied.make().pipe(Command.map(() => ({ _tag: 'ResetCopied' as const }))))
        : $.model
      case 'ResetCopied': return $.evolve({ copied: false })
    }
  },
  view: (h, model) => {
    const { label, labels, lines, totalLines, lang, maxLines = DEFAULT_READ_MAX_LINES, className } = h.props
    const { expanded, copied, wrapped, activated } = model
    const raw = lines.map(line => line.text).join('\n')
    const highlighted = activated && supportsHighlighting(lang) ? highlightLines(raw, lang) : undefined
    const hidden = lines.length - maxLines
    const capped = hidden > 0 && !expanded
    const headLines = Math.ceil(maxLines / 2)
    const tailLines = maxLines - headLines
    const gutterDigits = lines.reduce((digits, line) => Math.max(digits, String(line.number).length), 3)
    const paired = lines.map((line, index) => ({ line, spans: highlighted?.[index] }))
    const rows = (slice: typeof paired) => slice.map(({ line, spans }) => h.div.key(String(line.number)).class(css.line).children(
      h.span.class(css.gutter).attr('aria-hidden', 'true').children(String(line.number)),
      h.span.class(css.content).children(spans === undefined ? line.text
        : spans.map(span => h.span.style(span.style).children(span.text))),
    ))
    const root = h.div.class(cardCss.card, css.block, className ?? false).attr('data-read', '')
      .attr('data-code-wrap', String(wrapped)).style({ '--dsl-read-gutter': `${gutterDigits}ch` })
    return (supportsHighlighting(lang) ? root.onMount(ActivateHighlighting().pipe(Mount.map(() => ({ _tag: 'Activate' as const })))) : root).children(
      CodeToolbar(h, { props: {
        lang, title: label, status: lines.length < totalLines ? labels.window(lines.length, totalLines) : undefined,
        labels, copyLabel: labels.copy, copiedLabel: labels.copied, copied, wrapped,
        copyable: lines.length > 0, wrappable: true,
      }, onEmit: { Copy: () => ({ _tag: 'Copy' }), Wrap: () => ({ _tag: 'Wrap' }) } }),
      h.div.class(cardCss.body).children(
        ...rows(capped ? paired.slice(0, headLines) : paired),
        hidden > 0 ? FoldToggle(h, { className: css.expand, expanded, hidden, labels }).on('click', { _tag: 'Toggle' }) : undefined,
        ...rows(capped && tailLines > 0 ? paired.slice(paired.length - tailLines) : []),
      ),
    )
  },
})
