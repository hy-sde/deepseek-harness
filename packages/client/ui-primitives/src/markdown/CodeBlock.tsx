import { Command, Component, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from '../props.ts'
import { CodeToolbar, type CodeToolbarLabels } from '../CodeToolbar.tsx'
import { GrammarRevision } from '../code-highlighting.ts'
import { CopyOutput, ResetCopied } from '../output-block-commands.ts'
import { diffFenceTokens, isDiffContent, isDiffFenceLanguage, parseDiffFence } from './diff-fence.ts'
import type { DiffRow } from './diff-fence.ts'
import { StreamingHighlightSession, highlightLines, supportsHighlighting } from './highlight.ts'
import type { HighlightSpan, StreamingHighlightFrame } from './highlight.ts'
import { observeHighlightViewport } from './useViewportHighlighting.ts'
import css from './CodeBlock.module.css'

export interface CodeBlockProps {
  code: string
  lang?: string | undefined
  diff?: boolean | undefined
  streaming?: boolean | undefined
  className?: string | undefined
  contentRef?: ((node: HTMLDivElement | null) => void) | undefined
  lineNumbers?: boolean | undefined
  showHeader?: boolean | undefined
  copyLabel: string
  copiedLabel: string
  toolbarLabels?: CodeToolbarLabels | undefined
  wrap?: boolean | undefined
}

const Message = UiSchema.TaggedEnum({
  Activate: {}, Copy: {}, Copied: { ok: Schema.Boolean }, ResetCopied: {}, Wrap: {},
})
type Message = typeof Message.Type

const ActivateHighlight = Mount.make('CodeBlock.Viewport', { args: { supported: Schema.Boolean } },
  (node: HTMLDivElement, _args, changes) => Effect.gen(function*() {
    yield* Stream.runHead(changes.pipe(Stream.filter(args => args.supported)))
    return yield* Effect.callback<boolean>((resume) => {
      const dispose = observeHighlightViewport(node, () => { resume(Effect.succeed(true)) })
      return Effect.sync(dispose)
    })
  }))

const ContentRef = Mount.make('CodeBlock.ContentRef', { args: { ref: Schema.Any } },
  (node: HTMLDivElement, _args, changes) => Effect.gen(function* () {
    let current: ((node: HTMLDivElement | null) => void) | undefined = undefined
    yield* Effect.addFinalizer(() => Effect.sync(() => { current?.(null) }))
    yield* Stream.runForEach(changes, ({ ref }: { ref: unknown }) => Effect.sync(() => {
      if (current === ref) return
      current?.(null)
      current = ref as CodeBlockProps['contentRef']
      current?.(node)
    }))
    return Component.noop
  }))

const DIFF_ROW_CLASS: Record<DiffRow['kind'], string | undefined> = {
  add: css.diffAdd, del: css.diffDel, hunk: css.diffHunk, meta: css.diffMeta, context: css.diffContext,
}

function tokens<Msg>(h: Html.H<Msg>, spans: readonly HighlightSpan[]) {
  return spans.map((span, index) => h.span.key(String(index)).style(span.style).children(span.text))
}

function line<Msg>(h: Html.H<Msg>, spans: readonly HighlightSpan[], index: number) {
  return h.span.key(String(index)).class('line').children(tokens(h, spans))
}

class HighlightCache {
  session: StreamingHighlightSession | null = null
  frame: StreamingHighlightFrame | undefined
  code: string | undefined
  lang: string | undefined
  lines: View.Content<Message>[] = []
  body: View.Content<Message> | undefined
  settled = false

  render(h: Html.H<Message>, code: string, lang: string | undefined, streaming: boolean): View.Content<Message> | undefined {
    if (!streaming) {
      this.settled = true
      if (this.code === code && this.lang === lang && this.body !== undefined) return this.body
      this.session = null
      this.frame = undefined
      this.lines = []
      this.body = undefined
      return undefined
    }
    if (this.settled) {
      this.session = null
      this.frame = undefined
      this.lines = []
      this.settled = false
    }
    this.session ??= new StreamingHighlightSession()
    const frame = this.session.updateFrame(code, lang)
    if (frame === undefined) { this.body = undefined; return undefined }
    if (this.frame === frame && this.code === code && this.lang === lang) return this.body
    if (this.frame?.generation !== frame.generation) this.lines = []
    for (const spans of frame.appended) this.lines.push(line(h, spans, this.lines.length))
    const tail = frame.tail.map((spans, index) => line(h, spans, this.lines.length + index))
    const children: View.Input<Message>[] = []
    for (const node of [...this.lines, ...tail]) {
      if (children.length > 0) children.push('\n')
      children.push(node)
    }
    this.frame = frame
    this.code = code
    this.lang = lang
    this.body = highlightedPre(h, children)
    return this.body
  }
}

function highlightedPre<Msg>(h: Html.H<Msg>, children: ReadonlyArray<View.Input<Msg>>) {
  return h.pre.class('shiki', 'css-variables').style({
    backgroundColor: 'var(--shiki-background)', color: 'var(--shiki-foreground)',
  }).attr('tabindex', '0').children(h.code.children(...children))
}

interface Model {
  activated: boolean
  copied: boolean
  wrapped: boolean
  cache: HighlightCache
}

/** One diff row: a marker and its highlighted spans for content, or the raw gutter line. */
function diffRowContent<Msg>(
  h: Html.H<Msg>,
  row: DiffRow,
  spans: readonly HighlightSpan[] | undefined,
): View.Input<Msg> {
  if (!isDiffContent(row)) return row.raw
  const body = spans === undefined ? [row.body] : tokens(h, spans)
  return [h.span.class(css.diffMarker).children(row.marker), ...body]
}

export const CodeBlock = Html.component({
  name: 'CodeBlock',
  props: componentProps<CodeBlockProps>(),
  model: componentProps<Model>(),
  message: Message,
  reads: { grammar: GrammarRevision },
}).make({
  init: () => ({ activated: false, copied: false, wrapped: true, cache: new HighlightCache() }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Activate': return $.evolve({ activated: true })
      case 'Wrap': return $.evolve({ wrapped: !$.model.wrapped })
      case 'Copy': {
        if ($.model.copied) return $.model
        const source = $.props.code
        const text = source.endsWith('\n') ? source.slice(0, -1) : source
        return $.run(CopyOutput.make({ text }).pipe(Command.map(ok => Message.Copied({ ok }))))
      }
      case 'Copied': return message.ok
        ? $.evolve({ copied: true }).run(ResetCopied.make().pipe(Command.map(() => Message.ResetCopied())))
        : $.model
      case 'ResetCopied': return $.evolve({ copied: false })
    }
  },
  view: (h, model) => {
    const { code, lang, diff, streaming = false, className, contentRef, lineNumbers = false,
      showHeader = true, copyLabel, copiedLabel, toolbarLabels, wrap } = h.props
    const trimmed = code.endsWith('\n') ? code.slice(0, -1) : code
    const diffRows = (diff ?? isDiffFenceLanguage(lang)) ? parseDiffFence(trimmed) : undefined
    const supported = supportsHighlighting(diffRows === undefined ? lang : 'diff')
    const highlighting = model.activated && supported
    const sourceLines = lineNumbers ? trimmed.split('\n') : undefined
    const wrapped = wrap ?? model.wrapped
    let body: View.Content<Message>
    if (diffRows !== undefined) {
      const highlighted = highlighting ? diffFenceTokens(diffRows) : undefined
      const rows: View.Input<Message>[] = []
      for (const [index, row] of diffRows.rows.entries()) {
        if (index > 0) rows.push('\n')
        const spans = highlighted?.get(index)
        rows.push(h.span.key(String(index)).class('line', css.diffLine, DIFF_ROW_CLASS[row.kind] ?? false).children(
          diffRowContent(h, row, spans),
        ))
      }
      body = h.pre.class(css.plain).children(h.code.children(...rows))
    } else {
      const streamed = highlighting ? model.cache.render(h, trimmed, lang, streaming) : undefined
      const highlighted = highlighting && !streaming && streamed === undefined ? highlightLines(trimmed, lang) : undefined
      if (streamed !== undefined) body = streamed
      else if (highlighted !== undefined) {
        const children: View.Input<Message>[] = []
        for (const [index, spans] of highlighted.entries()) {
          if (index > 0) children.push('\n')
          children.push(line(h, spans, index))
        }
        body = highlightedPre(h, children)
      } else {
        const children: View.Input<Message>[] = []
        if (sourceLines === undefined) children.push(trimmed)
        else for (const [index, text] of sourceLines.entries()) {
          if (index > 0) children.push('\n')
          children.push(h.span.key(String(index)).class('line').children(text))
        }
        body = h.pre.class(css.plain).children(h.code.children(...children))
      }
    }
    const copyText = model.copied ? copiedLabel : copyLabel
    const banner = toolbarLabels !== undefined
      ? CodeToolbar(h, { props: { lang, labels: toolbarLabels, copyLabel, copiedLabel,
        copied: model.copied, wrapped, wrappable: wrap === undefined },
      onEmit: { Copy: () => Message.Copy(), Wrap: () => Message.Wrap() } })
      : h.div.class(css.banner).attr('data-code-block-banner', '').children(
        h.div.class(css.infostring).attr('data-text-interaction-exclude', '').children(lang ?? ''),
        h.div.class(css.action).children(h.button.attr('type', 'button').class(css.copyButton)
          .on('click', Message.Copy()).children(copyText)),
      )
    return h.div.class(css.block, 'md-code-block', lineNumbers && css.numbered,
      diffRows !== undefined && !lineNumbers && css.diffFence, toolbarLabels !== undefined && css.card, className ?? false)
      .attr('data-line-numbers', lineNumbers ? 'true' : undefined)
      .attr('data-code-wrap', toolbarLabels === undefined ? undefined : String(wrapped))
      .style(sourceLines === undefined ? {} : {
        '--dsl-code-block-line-number-width': `${Math.max(2, String(sourceLines.length).length)}ch`,
      })
      .onMount(ActivateHighlight({ supported }).pipe(Mount.map(() => Message.Activate())))
      .children(
        showHeader && h.div.class(css.bannerWrap).children(banner),
        h.div.class(css.content).attr('data-code-block-content', '')
          .onMount(ContentRef({ ref: contentRef })).children(body),
      )
  },
})
