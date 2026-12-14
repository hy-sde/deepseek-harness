/** Shared file comparison for the turn-tail hover preview and Sidebar review. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import {
  Button, codeHighlighter, componentProps, GrammarRevision, languageForPath,
  type CodeHighlighter, type HighlightSpan,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { WorkspaceDiffHunk } from '@deepseek-ai/dsh-workspace-changes/types'
import type { ChangesDiff } from '../changes.ts'
import type { ChangesDiffState } from './changes-diff.ts'
import type { NS } from './locales.ts'
import css from './FileDiff.module.css'

/** Maximum rendered lines per comparison. */
export const MAX_RENDERED_LINES = 5000

/** One drawn line of a hunk with its line numbers on each side. */
export interface DiffRow {
  kind: 'add' | 'del' | 'context'
  old: number | undefined
  new: number | undefined
  text: string
}

/** One side-by-side row: the old side, the new side, or both. */
export interface SplitRow {
  left?: { no: number; text: string; kind: 'del' | 'context' }
  right?: { no: number; text: string; kind: 'add' | 'context' }
}

interface HunkHighlights {
  old: ReadonlyMap<number, readonly HighlightSpan[]> | undefined
  new: ReadonlyMap<number, readonly HighlightSpan[]> | undefined
}

/** Pair of scrollports kept in step, with the last offset each side set. */
interface Columns {
  left: HTMLDivElement | null
  right: HTMLDivElement | null
  offsets: Record<'left' | 'right', { scrollLeft: number; scrollTop: number }>
}

const TrackColumn = Mount.make('FileDiff.Column', {
  args: { side: Schema.Literals(['left', 'right']), columns: componentProps<Columns>() },
}, (node, args) =>
  Effect.gen(function*() {
    const element = node as HTMLDivElement
    const { columns, side } = args
    const peer = side === 'left' ? 'right' : 'left'
    columns[side] = element
    const follow = (): void => {
      const other = columns[peer]
      /* v8 ignore next -- Both columns mount before a browser scroll event can run. */
      if (other === null) return
      for (const axis of ['scrollLeft', 'scrollTop'] as const) {
        const value = element[axis]
        if (columns.offsets[side][axis] === value) continue
        columns.offsets[side][axis] = value
        other[axis] = value
        // Record the browser-clamped offset so its scroll event cannot pull the source back.
        columns.offsets[peer][axis] = other[axis]
      }
    }
    element.addEventListener('scroll', follow)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      element.removeEventListener('scroll', follow)
      if (columns[side] === element) columns[side] = null
    }))
    return Component.noop
  }))

function highlightedSide(rows: readonly DiffRow[], side: 'old' | 'new', highlighter: CodeHighlighter): HunkHighlights['old'] {
  const source = rows.flatMap((row) => {
    const no = row[side]
    return no === undefined ? [] : [{ no, text: row.text }]
  })
  if (source.length === 0) return new Map()
  const highlighted = highlighter(source.map(line => line.text).join('\n'))
  if (highlighted === undefined) return undefined
  return new Map(source.map((line, index) => {
    // Shiki omits one terminal empty token row; retain an aligned empty run for that source line.
    return [line.no, highlighted[index] ?? []]
  }))
}

function hunkHighlights(hunk: WorkspaceDiffHunk, highlighter: CodeHighlighter): HunkHighlights {
  const rows = hunkRows(hunk)
  return { old: highlightedSide(rows, 'old', highlighter), new: highlightedSide(rows, 'new', highlighter) }
}

/**
 * Build one line's text with its highlight runs.
 * @param h - the comparison's HTML helper.
 * @param text - the line's source text.
 * @param spans - token runs, or undefined while no grammar is available.
 * @returns the text span.
 */
function DiffText<Msg>(h: Html.H<Msg>, text: string, spans: readonly HighlightSpan[] | undefined) {
  return h.span
    .class(css.text)
    .attr('data-diff-code', spans === undefined ? undefined : '')
    .children(
      spans === undefined
        ? text
        : spans.map((span, index) => h.span.key(String(index)).style(span.style).children(span.text)),
    )
}

/**
 * Number a hunk's lines: context lines count on both sides, deletions on the
 * old side, additions on the new side.
 * @param hunk - a served hunk.
 * @returns the rows in order.
 */
export function hunkRows(hunk: WorkspaceDiffHunk): DiffRow[] {
  let oldNo = hunk.oldStart
  let newNo = hunk.newStart
  return hunk.lines.map((line) => {
    const text = line.slice(1)
    switch (line[0]) {
      case '+': return { kind: 'add', old: undefined, new: newNo++, text }
      case '-': return { kind: 'del', old: oldNo++, new: undefined, text }
      default: return { kind: 'context', old: oldNo++, new: newNo++, text }
    }
  })
}

/**
 * Pair a hunk's lines for the side-by-side view: each run of deletions is
 * aligned with the run of additions that follows it, row by row, and context
 * lines sit on both sides.
 * @param hunk - a served hunk.
 * @returns the rows in order.
 */
export function splitRows(hunk: WorkspaceDiffHunk): SplitRow[] {
  const rows: SplitRow[] = []
  let dels: NonNullable<SplitRow['left']>[] = []
  let adds: NonNullable<SplitRow['right']>[] = []
  const flush = (): void => {
    for (let at = 0; at < Math.max(dels.length, adds.length); at += 1) {
      const left = dels[at]
      const right = adds[at]
      rows.push({ ...left === undefined ? {} : { left }, ...right === undefined ? {} : { right } })
    }
    dels = []
    adds = []
  }
  for (const row of hunkRows(hunk)) {
    if (row.kind === 'del') dels.push({ no: row.old as number, text: row.text, kind: 'del' })
    else if (row.kind === 'add') adds.push({ no: row.new as number, text: row.text, kind: 'add' })
    else {
      flush()
      rows.push({ left: { no: row.old as number, text: row.text, kind: 'context' }, right: { no: row.new as number, text: row.text, kind: 'context' } })
    }
  }
  flush()
  return rows
}

/**
 * The hunks to draw, cut at {@link MAX_RENDERED_LINES} lines in total.
 * @param hunks - served hunks.
 * @returns the hunks with the last one shortened as needed, and whether anything was cut.
 */
export function renderedHunks(hunks: readonly WorkspaceDiffHunk[]): { hunks: WorkspaceDiffHunk[]; truncated: boolean } {
  let budget = MAX_RENDERED_LINES
  const kept: WorkspaceDiffHunk[] = []
  for (const hunk of hunks) {
    if (budget === 0) return { hunks: kept, truncated: true }
    kept.push(hunk.lines.length <= budget ? hunk : { ...hunk, lines: hunk.lines.slice(0, budget) })
    budget -= Math.min(budget, hunk.lines.length)
  }
  return { hunks: kept, truncated: hunks.some((hunk, at) => kept[at] !== hunk) }
}

/** The one-line fact about a text comparison worth stating above its hunks, if any. */
function noteOf(diff: Extract<ChangesDiff, { kind: 'text' }>): 'diff.created' | 'diff.deleted' | 'diff.unchanged' | undefined {
  if (!diff.before) return 'diff.created'
  if (!diff.after) return 'diff.deleted'
  if (diff.hunks.length === 0) return 'diff.unchanged'
  return undefined
}

/** The kind a paired row carries: a deletion or addition on either side, otherwise context. */
function splitRowKind(row: SplitRow): DiffRow['kind'] {
  if (row.left?.kind === 'del') return 'del'
  return row.right?.kind === 'add' ? 'add' : 'context'
}

/** The gutter sign a row kind draws: an addition, a deletion, or a context line. */
function kindSign(kind: DiffRow['kind']): string {
  if (kind === 'add') return '+'
  return kind === 'del' ? '-' : ' '
}

function hunkHeader(hunk: WorkspaceDiffHunk): string {
  return `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`
}

/**
 * Draw the side-by-side view: two column hunks that clip long lines and scroll
 * together on both axes. Every line is one fixed-height row, keeping the sides aligned.
 * @param h - the comparison's HTML helper.
 * @param hunks - the hunks to draw.
 * @param highlights - token runs per hunk and side.
 * @param columns - the scrollports' synchronization state.
 * @returns the paired columns.
 */
function SplitColumns<Msg>(
  h: Html.H<Msg>,
  hunks: readonly WorkspaceDiffHunk[],
  highlights: readonly HunkHighlights[],
  columns: Columns,
) {
  const paired = hunks.map(hunk => ({ header: hunkHeader(hunk), rows: splitRows(hunk) }))
  return h.div.class(css.columns).children(
    (['left', 'right'] as const).map(side => h.div
      .key(side)
      .class(css.column)
      .attr('data-diff-side', side)
      .onMount(TrackColumn({ side, columns }))
      .children(paired.map((hunk, position) => h.section.key(String(position)).class(css.hunk).children(
        h.div.class(css.hunkHeader).attr('data-diff-hunk-header', '').children(hunk.header),
        hunk.rows.map((row, at) => {
          const cell = row[side]
          const sideHighlights = highlights[position]?.[side === 'left' ? 'old' : 'new']
          const spans = cell === undefined ? undefined : sideHighlights?.get(cell.no)
          return h.div
            .key(String(at))
            .class(css.sideLine, cell === undefined ? css.empty : css[cell.kind])
            .attr('data-diff-line', splitRowKind(row))
            .children(
              h.span.class(css.number).children(String(cell?.no ?? '')),
              DiffText(h, cell?.text ?? '', spans),
            )
        }),
      ))),
    ),
  )
}

/**
 * Render a text comparison's hunks, unified or side by side.
 * @param h - the comparison's HTML helper.
 * @param props - the comparison, layout choices, localized copy, and column state.
 * @returns the comparison body.
 */
function TextDiff<Msg>(
  h: Html.H<Msg>,
  props: {
    readonly diff: Extract<ChangesDiff, { kind: 'text' }>
    readonly split: boolean
    readonly wrap: boolean
    readonly t: PropsLocale<typeof NS>['t']
    readonly columns: Columns
  },
) {
  const { diff, split, wrap, t, columns } = props
  const note = noteOf(diff)
  const { hunks, truncated } = renderedHunks(diff.hunks)
  const noteKind = hunks.length === 0 ? 'empty' : 'metadata'
  const highlighter = codeHighlighter(languageForPath(diff.path))
  const highlights = hunks.map(hunk => hunkHighlights(hunk, highlighter))
  return h.div
    .class(css.body)
    .attr('data-review-view', split ? 'split' : 'unified')
    .attr('data-review-wrap', wrap ? '' : undefined)
    .children(
      note !== undefined
        ? h.p.class(css.note).attr('data-diff-note', noteKind).children(t(note))
        : undefined,
      diff.coarse ? h.p.class(css.note).attr('data-diff-coarse', '').children(t('diff.coarse')) : undefined,
      truncated
        ? h.p.class(css.note).attr('data-diff-truncated', '').children(t('diff.truncated', { count: String(MAX_RENDERED_LINES) }))
        : undefined,
      split && !wrap
        ? SplitColumns(h, hunks, highlights, columns)
        : hunks.map((hunk, position) => {
          const highlighted = highlights[position]
          return h.section.key(String(position)).class(css.hunk).children(
            h.div.class(css.hunkHeader).attr('data-diff-hunk-header', '').children(hunkHeader(hunk)),
            split
              ? splitRows(hunk).map((row, at) => h.div
                .key(String(at))
                .class(css.splitLine)
                .attr('data-diff-line', splitRowKind(row))
                .children(
                  h.span.class(css.cell, row.left === undefined ? css.empty : css[row.left.kind]).children(
                    h.span.class(css.number).children(String(row.left?.no ?? '')),
                    DiffText(h, row.left?.text ?? '', row.left === undefined ? undefined : highlighted?.old?.get(row.left.no)),
                  ),
                  h.span.class(css.cell, row.right === undefined ? css.empty : css[row.right.kind]).children(
                    h.span.class(css.number).children(String(row.right?.no ?? '')),
                    DiffText(h, row.right?.text ?? '', row.right === undefined ? undefined : highlighted?.new?.get(row.right.no)),
                  ),
                ))
              : hunkRows(hunk).map((row, at) => h.div
                .key(String(at))
                .class(css.line, css[row.kind])
                .attr('data-diff-line', row.kind)
                .children(
                  h.span.class(css.number).children(String(row.old ?? '')),
                  h.span.class(css.number).children(String(row.new ?? '')),
                  h.span.class(css.sign).children(kindSign(row.kind)),
                  DiffText(
                    h,
                    row.text,
                    row.kind === 'add' ? highlighted?.new?.get(row.new as number) : highlighted?.old?.get(row.old as number),
                  ),
                )),
          )
        }),
    )
}

/** Props of one comparison view. */
export interface FileDiffProps {
  readonly state: ChangesDiffState | undefined
  readonly split: boolean
  readonly wrap: boolean
  readonly retry: () => void
  readonly t: PropsLocale<typeof NS>['t']
}

/**
 * Render a file comparison with the same states and highlighting in previews and review tabs.
 * Addition-only and deletion-only comparisons use one column without changing the requested layout.
 * @returns the comparison or its loading, unavailable, or error state.
 */
export const FileDiff = Html.component({
  name: 'FileDiff',
  props: componentProps<FileDiffProps>(),
  model: componentProps<Columns>(),
  message: Schema.Never,
  reads: { grammar: GrammarRevision },
}).make({
  init: () => ({ left: null, right: null, offsets: { left: { scrollLeft: 0, scrollTop: 0 }, right: { scrollLeft: 0, scrollTop: 0 } } }),
  update: $ => $.model,
  view: (h, columns) => {
    const { state, split, wrap, retry, t } = h.props
    if (state === undefined || state === 'loading') return h.p.class(css.status).attr('role', 'status').children(t('diff.loading'))
    if (state === 'missing') return h.p.class(css.status).children(t('diff.missing'))
    if (state === 'error') {
      return h.div.class(css.status).children(
        h.span.children(t('diff.error')),
        Button(h, { size: 'sm' }).on('click', () => { retry(); return undefined }).children(t('presented.retry')),
      )
    }
    if (state.kind === 'binary') return h.p.class(css.status).children(t('diff.binary'))
    if (state.kind === 'oversized') return h.p.class(css.status).children(t('diff.oversized'))
    const hasAdditions = state.hunks.some(hunk => hunk.lines.some(line => line.startsWith('+')))
    const hasDeletions = state.hunks.some(hunk => hunk.lines.some(line => line.startsWith('-')))
    const oneSided = hasAdditions !== hasDeletions
    return TextDiff(h, { diff: state, split: split && !oneSided, wrap, t, columns })
  },
})
