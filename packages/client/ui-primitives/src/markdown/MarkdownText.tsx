/**
 * Untrusted assistant-Markdown renderer over the direct mdast pipeline:
 * `parse.ts` grammars, the incremental streaming parser, and `render.tsx`.
 * While a message streams, all but the trailing two blocks freeze as cached
 * React elements and only the source tail behind them re-parses per chunk,
 * so per-chunk work tracks the tail size instead of the whole reply. Frozen
 * blocks keep their source-offset keys when they cross the freeze boundary,
 * so React reconciles instead of remounting. Known deviation while
 * streaming: a reference-style link or footnote whose definition sits on the
 * other side of the freeze boundary renders literally until the settled
 * full parse self-heals it.
 */

import { Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { componentProps } from '../props.ts'
import type { MarkdownDelegate } from './MarkdownDelegate.tsx'
import { copyKatexAsTex } from './copy-tex.ts'
import { IncrementalMarkdownParser } from './incremental.ts'
import { parseGfm, parseGfmWithMath } from './parse.ts'
import {
  collectReferenceTargets, createReferenceTargets, renderBlocks, renderFootnoteSection,
  wrapBlockChildren,
} from './render.tsx'
import type { MarkdownFileMentions, MarkdownLabels, MarkdownPathImages, MarkdownRenderContext, ReferenceTargets } from './render.tsx'
import 'katex/dist/katex.min.css'
import css from './MarkdownText.module.css'

export type { MarkdownCodeLabels, MarkdownFileMentions, MarkdownLabels, MarkdownPathImages } from './render.tsx'

/** One settled full render: parse with math, resolve references, append the footnote section. */
function renderSettled<Msg>(
  h: Html.H<Msg>,
  text: string,
  labels: MarkdownLabels,
  fileMentions: MarkdownFileMentions | undefined,
  pathImages: MarkdownPathImages | undefined,
  omitHtml: boolean,
  delegate: MarkdownDelegate,
): Array<View.Children<Msg>[number]> {
  const root = parseGfmWithMath(text)
  const targets = createReferenceTargets()
  collectReferenceTargets(root.children, targets)
  const context: MarkdownRenderContext = {
    streaming: false,
    delegate,
    labels,
    fileMentions,
    pathImages,
    omitHtml,
    targets,
    footnoteOrder: [],
    footnoteCounts: new Map(),
  }
  const blocks = wrapBlockChildren(
    renderBlocks(h, root.children.map((node, index) => ({
      node,
      /* v8 ignore next -- parseFull uses parseGfm, which stamps every top-level node. */
      key: node.position?.start.offset ?? -(index + 1),
    })), context),
    false,
  )
  const section = renderFootnoteSection(h, context)
  return section === null ? blocks : [...blocks, '\n', ...section]
}

/**
 * Streaming render state for one growing message: the incremental parser,
 * the frozen blocks' cached elements, and the reference/footnote state their
 * rendering consumed (footnote numbering assigned to frozen references is
 * final, so the tail continues from a copy of it each frame).
 */
class StreamingRenderer<Msg> {
  private readonly parser = new IncrementalMarkdownParser(parseGfm)
  private generation = -1
  private frozenCount = 0
  private frozenElements: Array<View.Children<Msg>[number]> = []
  private frozenTargets: ReferenceTargets = createReferenceTargets()
  private frozenFootnoteOrder: string[] = []
  private frozenFootnoteCounts = new Map<string, number>()
  private lastText: string | null = null
  private lastRendered: Array<View.Children<Msg>[number]> = []

  /**
   * @param labels - Localized Markdown chrome baked into cached elements; the owner replaces the renderer when it changes.
   * @param omitHtml - Whether raw HTML renders nothing; the owner replaces the renderer when it changes.
   */
  constructor(private readonly labels: MarkdownLabels, readonly omitHtml: boolean, readonly delegate: MarkdownDelegate) {}

  /**
   * Render the current accumulated text. Idempotent per text value, so React
   * may re-execute the calling render freely.
   * @param text - The full accumulated markdown source.
   * @returns Frozen elements, re-rendered tail, and the footnote section.
   */
  render(h: Html.H<Msg>, text: string): Array<View.Children<Msg>[number]> {
    if (text === this.lastText) return this.lastRendered
    const { frozen, tail, generation } = this.parser.update(text)
    if (generation !== this.generation) {
      this.generation = generation
      this.frozenCount = 0
      this.frozenElements = []
      this.frozenTargets = createReferenceTargets()
      this.frozenFootnoteOrder = []
      this.frozenFootnoteCounts = new Map()
    }
    const newlyFrozen = frozen.slice(this.frozenCount)
    collectReferenceTargets(newlyFrozen.map(block => block.node), this.frozenTargets)
    // Targets visible this frame: everything frozen so far plus the current
    // tail parse — a newly frozen block's references resolved against the
    // same parse tree its definitions came from.
    const frameTargets: ReferenceTargets = {
      definitions: new Map(this.frozenTargets.definitions),
      footnotes: new Map(this.frozenTargets.footnotes),
    }
    collectReferenceTargets(tail.map(block => block.node), frameTargets)
    if (newlyFrozen.length > 0) {
      const frozenContext: MarkdownRenderContext = {
        streaming: true,
        delegate: this.delegate,
        labels: this.labels,
        fileMentions: undefined,
        pathImages: undefined,
        omitHtml: this.omitHtml,
        targets: frameTargets,
        footnoteOrder: this.frozenFootnoteOrder,
        footnoteCounts: this.frozenFootnoteCounts,
      }
      // Separator newlines are cached alongside the elements so the
      // assembled children match the settled pipeline's block wrapping.
      const batch = [...this.frozenElements]
      for (const element of renderBlocks(h, newlyFrozen, frozenContext)) {
        if (batch.length > 0) batch.push('\n')
        batch.push(element)
      }
      this.frozenElements = batch
      this.frozenCount = frozen.length
    }
    const tailContext: MarkdownRenderContext = {
      streaming: true,
      delegate: this.delegate,
      labels: this.labels,
      fileMentions: undefined,
      pathImages: undefined,
      omitHtml: this.omitHtml,
      targets: frameTargets,
      footnoteOrder: [...this.frozenFootnoteOrder],
      footnoteCounts: new Map(this.frozenFootnoteCounts),
    }
    const children = [...this.frozenElements]
    for (const element of renderBlocks(h, tail, tailContext)) {
      if (children.length > 0) children.push('\n')
      children.push(element)
    }
    const section = renderFootnoteSection(h, tailContext)
    if (section !== null) children.push('\n', ...section)
    this.lastText = text
    this.lastRendered = children
    return this.lastRendered
  }
}

/**
 * Render untrusted assistant-authored Markdown as semantic React elements.
 * @param props - Markdown source text preserved by the session projection;
 * `streaming` parses incrementally across chunks and highlights fences as
 * they grow (each fence re-tokenizes only appended text; TeX stays literal
 * until the finalize swap so incomplete formulae never flash errors);
 * `labels` forwards localized fence and footnote chrome — pass a
 * reference-stable object (memoized per locale revision), because a new
 * identity discards the streaming render cache mid-message. `fileMentions`
 * links inline-code tokens its resolver recognizes as real files, and
 * `pathImages` rewrites image destinations that are local file paths into
 * displayable URLs its resolver vouches for. Those two vocabularies are the
 * single streaming gate — they apply to settled renders only, because a
 * streaming message's vocabulary is not final and frozen cached elements
 * must not bake in handlers that could go stale. A surrounding
 * `MarkdownDelegateProvider` can delegate ordinary HTTP(S) activation while
 * modified clicks retain native behavior. `variant="compact"` uses secondary
 * text sizing, uniform bold headings, and tight block spacing; the default
 * `body` variant uses the full document typography. `omitHtml` renders raw
 * HTML as nothing instead of literal text, for documents written for HTML
 * renderers, such as package READMEs. `textInteractionSource` marks the
 * existing root as a source for text selection interactions.
 * The provider's `openFile` enables local Markdown links in settled messages,
 * including `#L24` / `#L24-L30` fragments and `:24` / `:24-30` / `:24:5` suffixes
 * (ranges open at their first line, columns are ignored, and invalid locations
 * open only the file; see the README for URL/path classification).
 * Copying a selection inside the document writes selected formulas as
 * `$…$` / `$$…$$` TeX source.
 * @returns A GFM document with TeX math rendered through KaTeX; raw HTML never
 * renders as markup, and unsafe protocols are disabled. Local links without an opener remain text;
 * absolute HTTP(S) images render directly.
 */
export interface MarkdownTextProps {
  text: string
  streaming?: boolean
  labels: MarkdownLabels
  fileMentions?: MarkdownFileMentions | undefined
  pathImages?: MarkdownPathImages | undefined
  variant?: 'body' | 'compact'
  omitHtml?: boolean
  textInteractionSource?: boolean
  delegate?: MarkdownDelegate | undefined
}

const emptyDelegate: MarkdownDelegate = {}
class MarkdownRenderCache {
  stream: StreamingRenderer<never> | null = null
  labels: MarkdownLabels | undefined
}

const CopyMath = Mount.make('Markdown.CopyMath', {}, (node: HTMLDivElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const copy = (event: ClipboardEvent) => { copyKatexAsTex(event, node) }
      node.addEventListener('copy', copy)
      return copy
    }),
    copy => Effect.sync(() => { node.removeEventListener('copy', copy) }),
  ).pipe(Effect.flatMap(() => Effect.never)))

export const MarkdownText = Html.component({
  name: 'MarkdownText',
  props: componentProps<MarkdownTextProps>(),
  model: componentProps<MarkdownRenderCache>(),
  message: Schema.Never,
}).make({
  init: () => new MarkdownRenderCache(),
  update: $ => $.model,
  view: (h, cache) => {
    const { text, labels, streaming = false, fileMentions, pathImages, variant = 'body',
      omitHtml = false, textInteractionSource = false, delegate = emptyDelegate } = h.props
    let children: Array<View.Children<never>[number]>
    if (!streaming) {
      cache.stream = null
      children = renderSettled(h, text, labels, fileMentions, pathImages, omitHtml, delegate)
    } else {
      if (cache.stream === null || cache.labels !== labels || cache.stream.omitHtml !== omitHtml
        || cache.stream.delegate !== delegate) {
        cache.stream = new StreamingRenderer(labels, omitHtml, delegate)
        cache.labels = labels
      }
      children = cache.stream.render(h, text)
    }
    return h.div.class(css.markdown, variant === 'compact' && css.compact)
      .attr('data-text-interaction-source', textInteractionSource ? '' : undefined)
      .attr('data-markdown-variant', variant === 'compact' ? variant : undefined)
      .onMount(CopyMath()).children(...children)
  },
})
