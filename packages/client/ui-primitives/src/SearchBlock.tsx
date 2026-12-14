import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from './props.ts'
import { CopyOutput, ResetCopied } from './output-block-commands.ts'
import { headTailCap } from './head-tail-cap.ts'
import { ariaBool } from './aria.ts'
import css from './SearchBlock.module.css'

/**
 * Result rows shown before the height cap collapses the middle. Matches
 * {@link DEFAULT_TERMINAL_MAX_LINES} so a search card and a terminal card cut a
 * long result at the same place.
 */
export const DEFAULT_SEARCH_MAX_LINES = 16

/** One matched line inside a {@link SearchFileGroup}: its 1-based line number and text. */
export interface SearchBlockLineMatch {
  /** 1-based line number of the match within its file. */
  lineNumber: number
  /** The matched line text, as the tool surfaced it. */
  line: string
}

/** One file's grouped matches, in first-seen file order. */
export interface SearchFileGroup {
  /** The file the matches belong to (the display path). */
  path: string
  /** The file's matched lines, in output order. */
  matches: SearchBlockLineMatch[]
}

/** Fields both search shapes carry (the render site positions; this component draws). */
interface SearchBlockCommon {
  /** Localized chrome supplied by the owning render site. */
  labels: SearchBlockLabels
  /**
   * Whether the tool capped the inline result: the shape carries only the
   * retained results, not every result the search found. The banner summary
   * folds the pre-cap `total` in (`显示 X / 共 N …`) so the card never presents a
   * capped result as complete.
   */
  truncated: boolean
  /** Total results the search found before capping (equals the retained count when not `truncated`). */
  total: number
  /** Height cap in rows before the middle collapses (default {@link DEFAULT_SEARCH_MAX_LINES}). */
  maxLines?: number | undefined
  /** Extra class merged onto the wrapper. */
  className?: string | undefined
}

/** Localized chrome for {@link SearchBlock}. */
export interface SearchBlockLabels {
  pathsSummary: (shown: number, total: number, truncated: boolean) => string
  matchesSummary: (shown: number, total: number, files: number, truncated: boolean) => string
  copy: string
  copied: string
  noResults: string
  collapseAria: string
  expandAria: (hidden: number) => string
  collapse: string
  expand: (hidden: number) => string
}

/** Props for the grouped-matches (`grep`) shape. */
export interface SearchMatchesBlockProps extends SearchBlockCommon {
  kind: 'matches'
  /** Matched lines grouped by file, in first-seen file order. */
  files: SearchFileGroup[]
}

/** Props for the flat-path (`glob`) shape. */
export interface SearchPathsBlockProps extends SearchBlockCommon {
  kind: 'paths'
  /** The discovered paths, in the tool's result order (the retained page when `truncated`). */
  paths: string[]
}

/** {@link SearchBlock} props: one card, two `kind`-discriminated shapes. */
export type SearchBlockProps = SearchMatchesBlockProps | SearchPathsBlockProps

/**
 * One flattened render row. A matches card produces a `file` header row per
 * group followed by a `match` row per retained line while the group is
 * expanded; a paths card produces one `path` row per path. The height cap
 * counts these rows uniformly, so a file header costs one row exactly as a
 * match line or a path does.
 */
type SearchRow =
  | { type: 'file'; path: string; count: number; index: number; collapsed: boolean }
  | { type: 'match'; lineNumber: number; line: string; key: string; fileIndex: number }
  | { type: 'path'; path: string }

/**
 * The plain-text form the copy control writes: the whole structured result
 * regardless of the height cap or which groups are collapsed, so the clipboard
 * carries the result rather than what the card happens to be showing.
 * @param props - the card's props.
 * @returns the copyable text, or the empty string for an empty result.
 */
function copyText(props: SearchBlockProps): string {
  if (props.kind === 'paths') return props.paths.join('\n')
  return props.files
    .map(file => [file.path, ...file.matches.map(m => `${m.lineNumber}: ${m.line}`)].join('\n'))
    .join('\n\n')
}

/**
 * Number of retained results the card holds: the matched-line count across all
 * files for a matches card, the path count for a paths card. This is the count
 * the banner summary reports against `total` when the result was capped.
 * @param props - the card's props.
 * @returns the retained result count.
 */
function shownCount(props: SearchBlockProps): number {
  return props.kind === 'paths'
    ? props.paths.length
    : props.files.reduce((sum, file) => sum + file.matches.length, 0)
}

/**
 * The banner summary. When the search was capped it reads `显示 X / 共 N …` so
 * the retained count and the pre-cap total sit in one clause (mirroring the read
 * card's `显示 X / Y 行`); when it was not capped it is a plain count of what the
 * card holds. The unit — `处匹配 · K 个文件` for grep, `个路径` for glob — trails
 * the count either way.
 * @param props - the card's props.
 * @param shown - the retained result count from {@link shownCount}.
 * @param truncated - whether the search was capped.
 * @param total - the pre-cap total the truncation clause reports.
 * @returns the summary text.
 */
function summaryText(props: SearchBlockProps, shown: number, truncated: boolean, total: number): string {
  return props.kind === 'paths'
    ? props.labels.pathsSummary(shown, total, truncated)
    : props.labels.matchesSummary(shown, total, props.files.length, truncated)
}

/**
 * Flatten a card's shape into its render rows, dropping a collapsed file
 * group's match rows.
 * @param props - the card's props.
 * @param collapsed - the set of collapsed file-group indices (matches only).
 * @returns the flattened rows in output order.
 */
function toRows(props: SearchBlockProps, collapsed: ReadonlySet<number>): SearchRow[] {
  if (props.kind === 'paths') return props.paths.map((path): SearchRow => ({ type: 'path', path }))
  const rows: SearchRow[] = []
  props.files.forEach((file, index) => {
    const isCollapsed = collapsed.has(index)
    rows.push({ type: 'file', path: file.path, count: file.matches.length, index, collapsed: isCollapsed })
    if (isCollapsed) return
    for (const match of file.matches) {
      rows.push({ type: 'match', lineNumber: match.lineNumber, line: match.line, key: `${index}:${match.lineNumber}`, fileIndex: index })
    }
  })
  return rows
}

/**
 * A stable key for a flattened render row: the group-scoped match key, a
 * file-index-scoped header key, or the path itself. Rows of different types
 * never collide, since each key carries its type prefix or the group index.
 * @param row - the flattened row.
 * @returns the key.
 */
function rowKey(row: SearchRow): string {
  switch (row.type) {
    case 'match': return `match:${row.key}`
    case 'file': return `file:${row.index}`
    case 'path': return `path:${row.path}`
  }
}

/** Render a completed search as a native grouped-matches or flat-path card. */
export const SearchBlock = Html.component({
  name: 'SearchBlock',
  props: componentProps<SearchBlockProps>(),
  model: Schema.Struct({ expanded: Schema.Boolean, copied: Schema.Boolean, collapsed: Schema.Array(Schema.Number) }),
  message: UiSchema.TaggedEnum({
    Toggle: {}, ToggleFile: { index: Schema.Number }, Copy: {}, Copied: { ok: Schema.Boolean }, ResetCopied: {},
  }),
}).make({
  init: () => ({ expanded: false, copied: false, collapsed: [] }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle': return $.evolve({ expanded: !$.model.expanded })
      case 'ToggleFile': {
        const index = message.index
        return $.evolve({ collapsed: $.model.collapsed.includes(index)
          ? $.model.collapsed.filter(value => value !== index) : [...$.model.collapsed, index] })
      }
      case 'Copy': return $.model.copied ? $.model : $.run(CopyOutput.make({ text: copyText($.props) })
        .pipe(Command.map(ok => ({ _tag: 'Copied' as const, ok }))))
      case 'Copied': return message.ok
        ? $.evolve({ copied: true }).run(ResetCopied.make().pipe(Command.map(() => ({ _tag: 'ResetCopied' as const }))))
        : $.model
      case 'ResetCopied': return $.evolve({ copied: false })
    }
  },
  view: (h, model) => {
    const props = h.props
    const { truncated, total, maxLines = DEFAULT_SEARCH_MAX_LINES, className, labels } = props
    const { expanded, copied, collapsed } = model
    const rows = toRows(props, new Set(collapsed))
    const shown = shownCount(props)
    const { hidden, capped, headLines, tailLines } = headTailCap(rows.length, maxLines, expanded)
    const head = capped ? rows.slice(0, headLines) : rows
    const naturalTail = capped && tailLines > 0 ? rows.slice(rows.length - tailLines) : []
    const tailLead = naturalTail[0]
    const tailHeader = tailLead?.type === 'match'
      && !head.some(row => row.type === 'file' && row.index === tailLead.fileIndex)
      ? rows.find((row): row is Extract<SearchRow, { type: 'file' }> => row.type === 'file' && row.index === tailLead.fileIndex)
      : undefined
    // Restoring the owning header consumes one tail slot, keeping the cap and hidden count exact.
    const tail = tailHeader === undefined ? naturalTail : naturalTail.slice(1)
    const renderRow = (row: SearchRow) => {
      if (row.type === 'path') return h.div.class(css.line).children(row.path)
      if (row.type === 'match') return h.div.class(css.line).children(
        h.span.class(css.lineNumber).children(`${row.lineNumber}: `), row.line,
      )
      return h.button.attr('type', 'button').class(css.fileHeader).attr('aria-expanded', row.collapsed ? 'false' : 'true')
        .on('click', { _tag: 'ToggleFile', index: row.index }).children(
          h.span.class(css.filePath).children(row.path), h.span.class(css.fileCount).children(String(row.count)),
        )
    }
    const copyLabel = copied ? labels.copied : labels.copy
    const expandLabel = expanded ? labels.collapse : labels.expand(hidden)
    const expandAriaLabel = expanded ? labels.collapseAria : labels.expandAria(hidden)
    const expandButton = h.button.attr('type', 'button').class(css.expand).attr('aria-expanded', ariaBool(expanded))
      .attr('aria-label', expandAriaLabel).on('click', { _tag: 'Toggle' }).children(expandLabel)
    const copyButton = rows.length > 0
      ? h.button.attr('type', 'button').class(css.copyButton).on('click', { _tag: 'Copy' }).children(copyLabel)
      : undefined
    if (rows.length === 0) {
      return h.div.class(css.block, className ?? false).attr('data-search', props.kind).children(
        h.div.class(css.header).children(
          h.span.class(css.summary).children(summaryText(props, shown, truncated, total)),
          copyButton,
        ),
        h.div.class(css.empty).children(labels.noResults),
      )
    }
    return h.div.class(css.block, className ?? false).attr('data-search', props.kind).children(
      h.div.class(css.header).children(
        h.span.class(css.summary).children(summaryText(props, shown, truncated, total)),
        copyButton,
      ),
      h.div.class(css.body).children(
        ...head.map(row => h.div.key(rowKey(row)).children(renderRow(row))),
        hidden > 0 ? expandButton : undefined,
        tailHeader !== undefined ? h.div.key(`tailHeader:${rowKey(tailHeader)}`).children(renderRow(tailHeader)) : undefined,
        ...tail.map(row => h.div.key(rowKey(row)).children(renderRow(row))),
      ),
    )
  },
})
