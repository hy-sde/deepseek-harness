/**
 * Direct mdast→native HTML markdown renderer. Streaming retains frozen
 * blocks with source-stable keys; whitespace and rendered DOM follow the
 * fixtures in `tests/fixtures/markdown-dom`.
 *
 * External links reject executable and embedded-document protocols; settled
 * local file links use an explicit owner callback. Images additionally require
 * absolute HTTP(S), raw HTML renders as literal text (no HTML enters the
 * DOM), and KaTeX runs without trusted commands. Fragment-only URLs are not
 * absolute, so footnote references and back-references render as plain
 * text rather than in-page links.
 *
 * Merge-extensible node unions fall through the documented default (render
 * nothing) rather than ending in assertNever: grammars registered elsewhere
 * may add node types this renderer has no mapping for.
 */

import { Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import clsx from 'clsx'
import type * as Md from 'mdast'
import type {} from 'mdast-util-math'
import { normalizeUri } from 'micromark-util-sanitize-uri'
import type { CodeToolbarLabels } from '../CodeToolbar.tsx'
import { FenceCodeBlock, FenceMathBlock } from './FenceBlocks.tsx'
import { isExplicitFilePath, parseFileLink } from './file-link.ts'
import { renderTexToHtml } from './katex.tsx'
import { LinkIconMedium, classifyLinkPath } from '../LinkIcon.ts'
import type { MarkdownDelegate, MarkdownTriggerProps } from './MarkdownDelegate.tsx'
import { HoverCard } from '../HoverCard.tsx'
import { DraggableImage } from '../DraggableImage.tsx'
import { ImageLightbox } from '../ImageLightbox.tsx'
import { ImagePreview } from '../ImagePreview.tsx'
import type { PositionedBlock } from './incremental.ts'
import { componentProps } from '../props.ts'
import css from './MarkdownText.module.css'

/** Copy-button labels forwarded to fence CodeBlocks (this package is cordis-free, so copy arrives via props). */
export interface MarkdownCodeLabels {
  /** Copy-button idle label. */
  copyLabel: string
  /** Copy-button label during the post-copy confirmation window. */
  copiedLabel: string
  /** Shared card controls; omitted for custom toolbar layouts. */
  toolbarLabels?: CodeToolbarLabels | undefined
}

/** Localized chrome for a Markdown document. */
export interface MarkdownLabels {
  code: MarkdownCodeLabels
  footnotes: string
}

function sanitizeUrl(url: string): string {
  if (isExplicitFilePath(url)) return ''
  try {
    switch (new URL(url).protocol) {
      case 'javascript:':
      case 'vbscript:':
      case 'data:':
      case 'blob:':
        return ''
      default:
        return url
    }
  } catch {
    // Relative and otherwise unparsable destinations are disallowed alongside
    // disallowed protocols; new URL() has no other failure mode for strings.
    return ''
  }
}

function remoteImageUrl(url: string): string | undefined {
  try {
    const protocol = new URL(url).protocol
    return protocol === 'http:' || protocol === 'https:' ? url : undefined
  } catch {
    // Same single failure mode as above: not an absolute URL.
    return undefined
  }
}

/** Authenticated Host media routes as the Desktop application addresses them. */
const DESKTOP_MEDIA_ROUTES = [
  'dsh-app://app/api/file?', 'dsh-app://app/api/plugin-market/detail-file?', 'dsh-app://app/api/plugin-manager/detail-file?',
]

/** Rewritten images may use Web media protocols or the Desktop application's media routes. */
function vocabularyImageUrl(url: string): string | undefined {
  try {
    const protocol = new URL(url).protocol
    return protocol === 'http:' || protocol === 'https:' || protocol === 'blob:' || protocol === 'data:'
      || DESKTOP_MEDIA_ROUTES.some(route => url.startsWith(route))
      ? url
      : undefined
  } catch {
    // A vocabulary result must be an absolute URL; anything else stays a miss.
    return undefined
  }
}

/**
 * The displayable source for one image destination: absolute HTTP(S) as
 * authored, otherwise the context's local-path vocabulary when it vouches for
 * the destination. Either miss leaves the authored fallback (alt text) to the
 * caller.
 * @param url - The authored markdown destination.
 * @param pathImages - Rewriting vocabulary, when the render pass has one.
 * @param load - The mounted image's load number for rewritten URLs.
 * @returns The displayable image URL, or undefined.
 */
function imageSource(url: string, pathImages: MarkdownPathImages | undefined, load: number): string | undefined {
  const remote = remoteImageUrl(sanitizeUrl(normalizeUri(url)))
  if (remote !== undefined) return remote
  const rewritten = pathImages?.resolve(url)
  const allowed = rewritten === undefined ? undefined : vocabularyImageUrl(rewritten)
  return allowed === undefined ? undefined : freshImageUrl(allowed, load)
}

// Each mount needs a distinct URL, including equal tree positions in different sessions.
let imageLoads = 0
const nextImageLoad = (): number => ++imageLoads

/**
 * Tag a Host file-route image URL with its mount's load number. Browsers reuse
 * a same-URL image within one document despite `no-store`, so without the tag
 * a newly rendered image of a rewritten file would show the earlier bytes.
 * @param url - Absolute resolved image URL; URLs outside the `api/file` route stay unchanged.
 * @param load - Number allocated once per mounted image or file link.
 * @returns The URL with a `load` query parameter, or the unchanged URL.
 */
function freshImageUrl(url: string, load: number): string {
  let fresh: URL
  try { fresh = new URL(url) }
  catch { return url } // Only an unparsable owner-supplied URL throws; it is emitted as before.
  if (!fresh.pathname.endsWith('/api/file')) return url
  // Appending preserves the resolver's existing query encoding.
  fresh.search = `${fresh.search === '' ? '?' : `${fresh.search}&`}load=${load}`
  return fresh.href
}

/** Link/image reference targets collected from a document (first definition per identifier wins, as in CommonMark). */
export interface ReferenceTargets {
  /** Link/image definitions keyed by upper-cased identifier. */
  definitions: Map<string, Md.Definition>
  /** Footnote definitions keyed by upper-cased identifier. */
  footnotes: Map<string, Md.FootnoteDefinition>
}

/**
 * Create an empty {@link ReferenceTargets}.
 * @returns Fresh empty maps.
 */
export function createReferenceTargets(): ReferenceTargets {
  return { definitions: new Map(), footnotes: new Map() }
}

/**
 * Record every definition and footnote definition under `nodes` into
 * `targets`, depth-first, keeping the first definition per identifier.
 * @param nodes - Subtrees to walk (top-level blocks or any nested children).
 * @param targets - Accumulator, typically shared across incremental segments.
 */
export function collectReferenceTargets(
  nodes: readonly Md.RootContent[],
  targets: ReferenceTargets,
): void {
  for (const node of nodes) {
    if (node.type === 'definition') {
      const id = node.identifier.toUpperCase()
      if (!targets.definitions.has(id)) targets.definitions.set(id, node)
    } else if (node.type === 'footnoteDefinition') {
      const id = node.identifier.toUpperCase()
      if (!targets.footnotes.has(id)) targets.footnotes.set(id, node)
    }
    if ('children' in node) collectReferenceTargets(node.children, targets)
  }
}

/**
 * Local-path image vocabulary for image destinations: the owner maps an
 * authored destination that fails the remote-URL allowlist (an absolute local
 * file path, for example) to a displayable URL it can vouch for. Absent
 * wherever no such vocabulary exists, authored local destinations keep their
 * documented fallback (the image's alt text). Rewritten destinations must be
 * absolute; the renderer re-checks their protocol before emitting them.
 */
export interface MarkdownPathImages {
  /**
   * Resolve one authored image destination.
   * @param value - The destination exactly as the markdown author wrote it.
   * @returns A displayable absolute URL, or undefined when the destination
   * names no displayable image — it then stays inert alt text. The renderer
   * appends a per-mount `load` query parameter to `api/file` route results.
   */
  resolve(value: string): string | undefined
}

/**
 * File-mention affordance for inline code: the owner resolves an authored
 * token to the file it names, using its own vocabulary of real files — the
 * renderer never guesses at what looks like a path.
 */
export interface MarkdownFileMentions {
  /**
   * Resolve one inline-code token.
   * @param value - The authored token, exactly as written.
   * @returns The opener with its accessible label and full-path title, or
   * undefined when the token names no known file — it then stays inert code.
   */
  resolve(value: string): {
    open: () => void
    contextMenuProps?: MarkdownTriggerProps
    label: string
    title: string
  } | undefined
}

/**
 * One render pass's state: immutable options and targets plus the footnote
 * numbering accumulated in document order while references render.
 */
export interface MarkdownRenderContext {
  /** Explicit owner navigation and fence composition capabilities. */
  readonly delegate?: MarkdownDelegate | undefined
  /** Streaming arm: fences highlight incrementally as they grow; TeX (including ```math fences) stays literal until the settled pass. */
  readonly streaming: boolean
  /** Localized fence copy-button labels. */
  readonly labels: MarkdownLabels
  /** Inside a blockquote's children: tables there always fill the quote's width. */
  readonly inBlockquote?: boolean
  /** Inline-code file mentions; absent wherever no opener vocabulary exists. */
  readonly fileMentions: MarkdownFileMentions | undefined
  /** Local-path image vocabulary; absent wherever no rewriting owner exists. */
  readonly pathImages: MarkdownPathImages | undefined
  /** Raw HTML renders nothing instead of literal text. */
  readonly omitHtml: boolean
  /** Inside an anchor's children: interactive mentions must not nest there. */
  readonly inLink?: boolean
  /** Reference targets visible to this pass. */
  readonly targets: ReferenceTargets
  /** Footnote identifiers in first-reference order; a footnote's number is its 1-based index here. */
  readonly footnoteOrder: string[]
  /** References rendered per identifier; drives the section's back-reference count. */
  readonly footnoteCounts: Map<string, number>
}

/**
 * Render blocks with source-stable keys, dropping definitions before adding
 * separator newlines. Footnote numbering mutates in document order.
 */
export function renderBlocks<Msg>(
  h: Html.H<Msg>, blocks: readonly PositionedBlock[], context: MarkdownRenderContext,
): View.Children<Msg, never> {
  return blocks.flatMap(block => renderNode(h, block.node, block.key, context))
}

/** Interleave block newlines, including both edges when requested. */
export function wrapBlockChildren<Child>(elements: readonly Child[], edges: boolean): (Child | string)[] {
  const wrapped: (Child | string)[] = []
  for (const element of elements) {
    if (edges || wrapped.length > 0) wrapped.push('\n')
    wrapped.push(element)
  }
  if (edges && elements.length > 0) wrapped.push('\n')
  return wrapped
}

type BlockEntry<Msg> = { paragraph: View.Children<Msg, never> } | { elements: View.Children<Msg, never> }

function renderBlockEntries<Msg>(
  h: Html.H<Msg>, blocks: readonly Md.RootContent[], context: MarkdownRenderContext,
): BlockEntry<Msg>[] {
  const entries: BlockEntry<Msg>[] = []
  for (const [index, block] of blocks.entries()) {
    if (block.type === 'paragraph') entries.push({ paragraph: renderChildren(h, block.children, context) })
    else {
      const elements = renderNode(h, block, index, context)
      if (elements.length > 0) entries.push({ elements })
    }
  }
  return entries
}

function renderChildren<Msg>(
  h: Html.H<Msg>, nodes: readonly Md.RootContent[], context: MarkdownRenderContext,
): View.Children<Msg, never> {
  return nodes.flatMap((node, index) => renderNode(h, node, index, context))
}

function renderNode<Msg>(
  h: Html.H<Msg>, node: Md.RootContent, key: string | number, context: MarkdownRenderContext,
): View.Children<Msg, never> {
  const identity = String(key)
  switch (node.type) {
    case 'text': return [node.value]
    case 'paragraph': return [h.p.key(identity).children(...renderChildren(h, node.children, context))]
    case 'heading': return [h.el(`h${node.depth}`).key(identity).children(...renderChildren(h, node.children, context))]
    case 'blockquote':
      return [h.blockquote.key(identity).children(...wrapBlockChildren(
        renderChildren(h, node.children, { ...context, inBlockquote: true }), true,
      ))]
    case 'thematicBreak': return [h.hr.key(identity)]
    case 'break': return [h.br.key(identity), '\n']
    case 'strong': return [h.strong.key(identity).children(...renderChildren(h, node.children, context))]
    case 'emphasis': return [h.em.key(identity).children(...renderChildren(h, node.children, context))]
    case 'delete': return [h.del.key(identity).children(...renderChildren(h, node.children, context))]
    case 'inlineCode': {
      // CommonMark inline code normalizes line endings, but URL spelling stays authored.
      const value = node.value.replace(/\r?\n|\r/g, ' ')
      const href = inlineCodeHttpUrl(value)
      if (href !== undefined) return [h.code.key(identity).children(...renderSafeLink(h, href, [value], 'link', context))]
      // Interactive mentions must not nest in anchors.
      const mention = context.inLink === true ? undefined : context.fileMentions?.resolve(value)
      if (mention !== undefined) {
        const button = bindTrigger(h.button.attr('type', 'button').class(css.fileMention)
          .attr('title', mention.title).attr('aria-label', mention.label)
          .on('click', () => { mention.open(); return undefined }), mention.contextMenuProps)
        return [h.code.key(identity).children(button.children(
          LinkIconMedium(h, { props: { kind: classifyLinkPath(value), className: css.linkIcon } }), value,
        ))]
      }
      return [h.code.key(identity).children(value)]
    }
    case 'html': return context.omitHtml ? [] : [node.value]
    case 'code': return [renderCode(h, node, identity, context)]
    case 'math': return [renderTexToHtml(h, node.value, true)]
    case 'inlineMath': return [renderTexToHtml(h, node.value, false)]
    case 'list': return [renderList(h, node, identity, context)]
    case 'listItem': return [renderListItem(h, node, listItemLoose(node), identity, context)]
    case 'table': return [renderTable(h, node, identity, context)]
    case 'link':
      return renderAnchor(h, node.url, renderChildren(h, node.children, { ...context, inLink: true }),
        identity, context, !anchorWrapsOnlyImages(node.children))
    case 'linkReference': return renderLinkReference(h, node, identity, context)
    case 'image': return [renderImage(h, node.url, node.alt ?? '', identity, context)]
    case 'imageReference': return renderImageReference(h, node, identity, context)
    case 'footnoteReference': return [renderFootnoteReference(h, node, identity, context)]
    case 'definition':
    case 'footnoteDefinition': return []
    // The mdast union is merge-extensible; unmapped grammar contributions are inert.
    default: return []
  }
}

function renderCode<Msg>(h: Html.H<Msg>, node: Md.Code, key: string, context: MarkdownRenderContext): View.Content<Msg> {
  const language = node.lang ?? undefined
  if (node.value === '') return h.pre.key(key).children(h.code.class(language === undefined ? false : `language-${language}`))
  // Match the former hast language-class parser's truncation.
  const lang = language === undefined ? undefined : /^[\w-]+/.exec(language)?.[0]
  const props = { code: node.value, streaming: context.streaming, labels: context.labels.code }
  if (lang === undefined) return FenceCodeBlock(h, props).key(key)
  const delegate = context.delegate?.renderCode
  if (delegate !== undefined) {
    return h.div.key(key).class(css.fenceSeat).children(
      delegate(h, { lang: lang.toLowerCase(), code: node.value, streaming: context.streaming, meta: node.meta ?? undefined }),
    )
  }
  if (!context.streaming && lang === 'math') return FenceMathBlock(h, { code: node.value }).key(key)
  return FenceCodeBlock(h, { ...props, lang }).key(key)
}

function listLoose(list: Md.List): boolean {
  return (list.spread ?? false) || list.children.some(listItemLoose)
}

function listItemLoose(item: Md.ListItem): boolean {
  return item.spread ?? item.children.length > 1
}

function renderList<Msg>(h: Html.H<Msg>, node: Md.List, key: string, context: MarkdownRenderContext): View.Content<Msg> {
  const loose = listLoose(node)
  let list = (node.ordered === true ? h.ol : h.ul).key(key)
  if (typeof node.start === 'number' && node.start !== 1) list = list.attr('start', String(node.start))
  if (node.children.some(item => typeof item.checked === 'boolean')) list = list.class('contains-task-list')
  return list.children(...node.children.map((item, index) => renderListItem(h, item, loose, String(index), context)))
}

function renderListItem<Msg>(
  h: Html.H<Msg>, item: Md.ListItem, loose: boolean, key: string, context: MarkdownRenderContext,
): View.Content<Msg> {
  const entries = renderBlockEntries(h, item.children, context)
  const task = typeof item.checked === 'boolean'
  if (task) {
    const checkbox = h.input.key('task-checkbox').attr('type', 'checkbox').checked(item.checked === true).attr('disabled', '')
    const head = entries[0]
    if (head !== undefined && 'paragraph' in head) {
      head.paragraph = head.paragraph.length > 0 ? [checkbox, ' ', ...head.paragraph] : [checkbox]
    } else entries.unshift({ paragraph: [checkbox] })
  }
  const parts: Array<View.Content<Msg> | string | false | null | undefined> = []
  for (const [index, entry] of entries.entries()) {
    const isParagraph = 'paragraph' in entry
    if (loose || index !== 0 || !isParagraph) parts.push('\n')
    if (!isParagraph) parts.push(...entry.elements)
    else if (loose) parts.push(h.p.key(`p-${index}`).children(...entry.paragraph))
    else parts.push(...entry.paragraph)
  }
  const tail = entries[entries.length - 1]
  if (tail !== undefined && (loose || !('paragraph' in tail))) parts.push('\n')
  return h.li.key(key).class(task ? 'task-list-item' : false).children(...parts)
}

function renderTable<Msg>(h: Html.H<Msg>, node: Md.Table, key: string, context: MarkdownRenderContext): View.Content<Msg> {
  const align = node.align ?? null
  const [headRow, ...bodyRows] = node.children
  const columns = align === null ? headRow?.children.length ?? 0 : align.length
  const wide = columns >= 4 && context.inBlockquote !== true
  return h.div.key(key).class(css.tableScroll, wide ? 'md-table-wide' : css.tableFill)
    .attr('tabindex', wide ? '0' : undefined).children(
      h.table.children(
        headRow === undefined ? undefined : h.thead.children(renderTableRow(h, headRow, 'th', align, '0', context)),
        bodyRows.length === 0 ? undefined : h.tbody.children(
          ...bodyRows.map((row, index) => renderTableRow(h, row, 'td', align, String(index + 1), context)),
        ),
      ),
    )
}

function renderTableRow<Msg>(
  h: Html.H<Msg>, row: Md.TableRow, cellTag: 'th' | 'td',
  align: readonly Md.AlignType[] | null, key: string, context: MarkdownRenderContext,
): View.Content<Msg> {
  const length = align === null ? row.children.length : align.length
  const cells: View.Content<Msg>[] = []
  for (let index = 0; index < length; index++) {
    const cell = row.children[index]
    const alignValue = align?.[index]
    let element = (cellTag === 'th' ? h.th : h.td).key(String(index))
    if (alignValue != null) element = element.style({ textAlign: alignValue })
    cells.push(element.children(...(cell === undefined ? [] : renderChildren(h, cell.children, context))))
  }
  return h.tr.key(key).children(...cells)
}

function anchorWrapsOnlyImages(children: Md.PhrasingContent[]): boolean {
  return children.length > 0 && children.every(child => child.type === 'image' || child.type === 'imageReference')
}

interface MarkdownBindings {
  trigger?: MarkdownTriggerProps | undefined
  click?: ((event: MouseEvent) => void) | undefined
}

/** Raw events retain conditional default prevention and the owning currentTarget. */
const BindMarkdownEvents = Mount.make('Markdown.Events', {
  args: { bindings: componentProps<MarkdownBindings>() },
}, (element: HTMLElement, initial, changes) => Effect.gen(function* () {
  let bindings = initial.bindings
  const contextmenu = (event: MouseEvent) => { bindings.trigger?.onContextMenu?.(event) }
  const keydown = (event: KeyboardEvent) => { bindings.trigger?.onKeyDown?.(event) }
  const click = (event: MouseEvent) => { bindings.click?.(event) }
  yield* Effect.acquireRelease(Effect.sync(() => {
    element.addEventListener('contextmenu', contextmenu)
    element.addEventListener('keydown', keydown)
    element.addEventListener('click', click)
  }), () => Effect.sync(() => {
    element.removeEventListener('contextmenu', contextmenu)
    element.removeEventListener('keydown', keydown)
    element.removeEventListener('click', click)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { bindings = next.bindings }))
  return Component.noop
}))

function bindTrigger<Msg, R, Events, Element extends HTMLElement, Tag extends string>(
  element: Html.Element<Msg, R, Events, Element, Tag>,
  trigger: MarkdownTriggerProps | undefined,
  click?: (event: MouseEvent) => void,
) {
  const bound = element.attr('tabindex', trigger?.tabIndex === undefined ? undefined : String(trigger.tabIndex))
  return trigger === undefined && click === undefined ? bound : bound.onMount(BindMarkdownEvents({ bindings: { trigger, click } }))
}

function renderSafeLink<Msg>(
  h: Html.H<Msg>, href: string, children: View.Children<Msg, never>, key: string,
  context: MarkdownRenderContext, glyph = true,
): View.Children<Msg, never> {
  const safeHref = sanitizeUrl(href)
  if (safeHref === '') return children
  const external = ['http:', 'https:'].includes(new URL(safeHref).protocol)
  const open = external ? context.delegate?.openExternalLink : undefined
  const anchor = bindTrigger(h.a.key(key).attr('href', safeHref)
    .attr('target', external ? '_blank' : undefined).attr('rel', external ? 'noopener noreferrer' : undefined),
  external ? context.delegate?.getTriggerProps?.({ kind: 'url', url: safeHref }) : undefined,
  open === undefined ? undefined : event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    open(safeHref)
  })
  return [anchor.children(
    glyph ? LinkIconMedium(h, { props: { kind: 'url', href: safeHref, className: css.linkIcon } }) : undefined, ...children,
  )]
}

function renderAnchor<Msg>(
  h: Html.H<Msg>, url: string, children: View.Children<Msg, never>, key: string,
  context: MarkdownRenderContext, glyph = true,
): View.Children<Msg, never> {
  const file = parseFileLink(url)
  if (file !== undefined) {
    if (context.streaming || context.delegate?.openFile === undefined) return children
    return [MarkdownFileLink(h, { key, props: { file, glyph, delegate: context.delegate }, slots: { content: children } })]
  }
  return renderSafeLink(h, normalizeUri(url), children, key, context, glyph)
}

const MarkdownFileLink = Html.component({
  name: 'MarkdownFileLink',
  props: componentProps<{ file: { path: string; line?: number }; glyph: boolean; delegate: MarkdownDelegate }>(),
  slots: ['content'],
  model: Schema.Number,
  message: Schema.Never,
}).make({
  init: nextImageLoad,
  update: $ => $.model,
  view: h => {
    const { file, glyph, delegate } = h.props
    const preview = glyph && classifyLinkPath(file.path) === 'image' ? delegate.fileImages : undefined
    const resolved = preview?.resolve(file.path)
    const src = resolved === undefined ? undefined : freshImageUrl(resolved, h.model)
    const button = bindTrigger(h.button.attr('type', 'button').class(css.fileMention, css.fileLink)
      .attr('title', src === undefined ? file.path : undefined)
      .on('click', () => {
        delegate.openFile?.(file.path, file.line === undefined ? undefined : { line: file.line })
        return undefined
      }), delegate.getTriggerProps?.({ kind: 'file', ...file }))
    const content = [
      glyph ? LinkIconMedium(h, { props: { kind: classifyLinkPath(file.path), className: css.linkIcon } }) : undefined,
      h.slot('content'),
    ]
    if (src === undefined || preview === undefined) return button.children(...content)
    return HoverCard(h, {
      props: { inline: true },
      view: card => h.span.style({ display: 'contents' }).children(
        card.trigger(button).children(...content),
        card.open ? card.popup(h.div).children(
          ImagePreview(h, { props: { src, alt: file.path, loadingLabel: preview.labels.loading, failedLabel: preview.labels.failed } }),
          h.span.class(css.previewName).children(file.path.split(/[\\/]/u).pop()),
        ) : undefined,
      ),
    })
  },
})

/**
 * The complete inline-code value when it is exactly an absolute HTTP(S) URL
 * (no surrounding whitespace); anything else stays inert code.
 */
function inlineCodeHttpUrl(value: string): string | undefined {
  if (value.trim() !== value) return undefined
  try {
    const protocol = new URL(value).protocol
    return protocol === 'http:' || protocol === 'https:' ? value : undefined
  } catch {
    // Not an absolute URL at all — the only way new URL() rejects a string.
    return undefined
  }
}

function renderImage(url: string, alt: string, key: Key, context: MarkdownRenderContext): ReactNode {
  return <MarkdownImage key={`${key}:${url}`} destination={url} alt={alt}
    pathImages={context.pathImages} streaming={context.streaming} inLink={context.inLink === true} />
}

function MarkdownImage({ destination, alt, pathImages, streaming, inLink }: {
  destination: string
  alt: string
  pathImages: MarkdownPathImages | undefined
  streaming: boolean
  inLink: boolean
}): ReactNode {
  const { fileImages } = useMarkdownDelegate()
  const [load] = useState(nextImageLoad)
  const file = streaming ? undefined : parseFileLink(destination)
  const resolved = file === undefined ? undefined : fileImages?.resolve(file.path)
  const src = resolved === undefined ? imageSource(destination, pathImages, load) : freshImageUrl(resolved, load)
  if (src === undefined) return <span className={css.imageAlt}>{alt}</span>
  return <LoadedMarkdownImage key={src} src={src} alt={alt} destination={destination} preview={inLink ? undefined : fileImages} />
}

function LoadedMarkdownImage({ src, alt, destination, preview }: {
  src: string
  alt: string
  destination: string
  preview: ReturnType<typeof useMarkdownDelegate>['fileImages']
}): ReactNode {
  const { getTriggerProps } = useMarkdownDelegate()
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => { setOpen(false) }, [])
  if (failed) return <span className={css.imageAlt}>{preview === undefined ? '' : `${preview.labels.failed} · `}{alt || destination}</span>
  const file = parseFileLink(destination)
  const contextMenuProps = getTriggerProps?.({ kind: 'image', url: src, ...(file === undefined ? {} : { path: file.path }) })
  const imageProps = { className: css.image, src, alt, onError: () => { setFailed(true) },
    loading: 'lazy' as const, decoding: 'async' as const, referrerPolicy: 'no-referrer' as const }
  if (preview === undefined) return <img {...imageProps} {...contextMenuProps} />
  const localFileName = file?.path.split(/[\\/]/u).at(-1)
  const urlFileName = destination.split('/').at(-1)?.split(/[?#]/u)[0]
  const exportName = localFileName || urlFileName || 'image'
  const img = <DraggableImage
    fileDrag={preview.fileDrag}
    {...imageProps}
    resourceAddress={file === undefined ? undefined : preview.resourceAddress?.(file.path)}
    name={exportName}
  />
  return <>
    <button type="button" className={css.imageButton} title={preview.labels.open}
      {...contextMenuProps}
      aria-label={alt ? `${preview.labels.open}: ${alt}` : preview.labels.open}
      onClick={() => { setOpen(true) }}>{img}</button>
    {open && <ImageLightbox src={src} alt={alt} labels={preview.labels} onClose={close} contextMenuProps={contextMenuProps} />}
  </>
}

/** The bracketed source text a reference reverts to when its definition is missing. */
function referenceSuffix(node: Md.LinkReference | Md.ImageReference): string {
  if (node.referenceType === 'collapsed') return '][]'
  if (node.referenceType === 'full') return `][${node.label ?? node.identifier}]`
  return ']'
}

function renderLinkReference(
  node: Md.LinkReference,
  key: Key,
  context: MarkdownRenderContext,
): ReactNode {
  const definition = context.targets.definitions.get(node.identifier.toUpperCase())
  if (definition === undefined) {
    // The grammar only emits references whose definitions exist somewhere in
    // the same parse, but incremental segments and hand-built trees may still
    // present unresolved ones: revert to the bracketed source text — which is
    // not an anchor, so mentions inside it stay live.
    return <Fragment key={key}>{'['}{renderChildren(node.children, context)}{referenceSuffix(node)}</Fragment>
  }
  const rendered = renderChildren(node.children, { ...context, inLink: true })
  return renderAnchor(definition.url, rendered, key, !anchorWrapsOnlyImages(node.children), context.streaming)
}

function renderImageReference(
  node: Md.ImageReference,
  key: Key,
  context: MarkdownRenderContext,
): ReactNode {
  const definition = context.targets.definitions.get(node.identifier.toUpperCase())
  if (definition === undefined) return `![${node.alt ?? ''}${referenceSuffix(node)}`
  return renderImage(definition.url, node.alt ?? '', key, context)
}

function renderFootnoteReference(
  node: Md.FootnoteReference,
  key: Key,
  context: MarkdownRenderContext,
): ReactNode {
  const id = node.identifier.toUpperCase()
  const seen = context.footnoteCounts.get(id)
  if (seen === undefined) context.footnoteOrder.push(id)
  context.footnoteCounts.set(id, (seen ?? 0) + 1)
  // The in-page anchor is not an absolute URL, so only the numbered
  // superscript renders (matching the replaced pipeline's unwrapped link).
  return <sup key={key}>{String(context.footnoteOrder.indexOf(id) + 1)}</sup>
}

/**
 * Render the trailing footnote section for every footnote referenced during
 * the pass, in first-reference order, with one plain-text back-reference
 * marker per rendered reference.
 * @param context - The pass state after all blocks rendered.
 * @returns The section, or null when no referenced footnote has a definition.
 */
export function renderFootnoteSection(context: MarkdownRenderContext): ReactNode | null {
  const items: ReactNode[] = []
  for (const id of context.footnoteOrder) {
    const definition = context.targets.footnotes.get(id)
    if (definition === undefined) continue
    const count = context.footnoteCounts.get(id) ?? 0
    const backrefs: ReactNode[] = []
    for (let reference = 1; reference <= count; reference++) {
      if (backrefs.length > 0) backrefs.push(' ')
      backrefs.push('↩')
      if (reference > 1) backrefs.push(<sup key={`re-${reference}`}>{String(reference)}</sup>)
    }
    const entries = renderBlockEntries(definition.children, context)
    const tail = entries[entries.length - 1]
    const body: ReactNode[] = entries.map((entry, index) => (
      'paragraph' in entry
        ? (
          <p key={`p-${index}`}>
            {entry.paragraph}
            {entry === tail && <>{' '}{backrefs}</>}
          </p>
        )
        : entry.element
    ))
    // Without a trailing paragraph the back-references join the block list
    // itself (and pick up the wrap newlines), as in the replaced pipeline.
    if (tail === undefined || !('paragraph' in tail)) body.push(...backrefs)
    items.push(
      <li key={id} id={`user-content-fn-${normalizeUri(id.toLowerCase())}`}>
        {wrapBlockChildren(body, true)}
      </li>,
    )
  }
  if (items.length === 0) return null
  return (
    <section key="footnotes" data-footnotes className="footnotes">
      <h2 id="footnote-label" className="sr-only">{context.labels.footnotes}</h2>
      <ol>{items}</ol>
    </section>
  )
}
