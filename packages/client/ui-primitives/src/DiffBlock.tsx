import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from './props.ts'
import { CopyOutput, ResetCopied } from './output-block-commands.ts'
import { structuredPatch } from 'diff'
import { FoldToggle } from './FoldToggle.tsx'
import { CodeToolbar, type CodeToolbarLabels } from './CodeToolbar.tsx'
import { languageForPath } from './code-highlighting.ts'
import cardCss from './CodeCard.module.css'
import css from './DiffBlock.module.css'

/** Output lines shown before the height cap collapses the middle. */
/** The row kind a raw diff line declares by its first character. */
function lineKind(line: string): 'del' | 'add' | 'context' {
  if (line.startsWith('-')) return 'del'
  return line.startsWith('+') ? 'add' : 'context'
}

export const DEFAULT_DIFF_MAX_LINES = 16

/**
 * One file change in the form {@link DiffBlock} renders. It is declared here
 * so this primitive stays independent of the tool contract.
 */
export interface DiffHunk {
  /** The changed file's path, drawn verbatim as the hunk's header (the tool's model-facing path). */
  path: string
  /** Prior content including context, or `null` when no prior content is available. */
  oldText: string | null
  /** Content after the change, including any shared context. */
  newText: string
}

export interface DiffBlockProps {
  /** One entry per applied hunk, in file order; empty renders nothing. */
  diffs: DiffHunk[]
  /** Localized chrome supplied by the owning render site. */
  labels: DiffBlockLabels
  /** Height cap in body lines before the middle collapses (default {@link DEFAULT_DIFF_MAX_LINES}). */
  maxLines?: number | undefined
  /** Extra class merged onto the wrapper (callers position; this component draws). */
  className?: string | undefined
}

/** Localized chrome for {@link DiffBlock}. */
export interface DiffBlockLabels extends CodeToolbarLabels {
  copy: string
  copied: string
  collapseAria: string
  expandAria: (hidden: number) => string
  collapse: string
  expand: (hidden: number) => string
}

/** A single rendered body line and its role, so the height cap slices a flat list. */
interface DiffRow {
  kind: 'path' | 'del' | 'add' | 'context' | 'gap'
  text: string
}

/** Local exhaustiveness helper — this package does not depend on `dsh-llm`. */
/* v8 ignore next 3 -- closed-union backstop; only reached if a row kind is forged */
function assertNever(value: never): never {
  throw new Error(`unreachable diff row kind: ${String(value)}`)
}

/** The dim class per row kind (path/gap chrome vs the diff's own +/- colors). */
const ROW_CLASS: Record<DiffRow['kind'], string | undefined> = {
  path: css.path,
  del: css.del,
  add: css.add,
  context: css.context,
  gap: css.gap,
}

/** Bound synchronous edit-graph search; one replacement consumes two edits. */
const MAX_DIFF_EDIT_LENGTH = 256

/** Derive exact local patches or a whole-fragment replacement when search exceeds the limit. */
function localHunks(diff: DiffHunk) {
  const oldLines = contentLines(diff.oldText ?? '')
  const newLines = contentLines(diff.newText)
  const normalize = (lines: string[]): string => lines.map(line => `${line}\n`).join('')
  return structuredPatch('', '', normalize(oldLines), normalize(newLines),
    undefined, undefined, { context: 3, maxEditLength: MAX_DIFF_EDIT_LENGTH })?.hunks
    ?? [{ lines: [...oldLines.map(line => `-${line}`), ...newLines.map(line => `+${line}`)] }]
}

/**
 * Count displayed additions and deletions. Exact patches exclude shared context;
 * comparisons exceeding the edit limit count both complete fragments as replaced.
 * Text follows {@link contentLines}'s terminator rule.
 * @param diffs - the hunks to count.
 * @returns the +/- totals for tool summaries.
 */
export function diffTotals(diffs: DiffHunk[]): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const diff of diffs) {
    for (const hunk of localHunks(diff)) {
      for (const line of hunk.lines) {
        if (line.startsWith('+')) added++
        if (line.startsWith('-')) removed++
      }
    }
  }
  return { added, removed }
}

/**
 * Flatten local patches into rows.
 * A path header opens each new file. A `⋯` gap separates consecutive same-file
 * fragments and distant patches within a fragment.
 * @param diffs - the hunks to render.
 * @returns the body rows.
 */
function buildRows(diffs: DiffHunk[]): DiffRow[] {
  const rows: DiffRow[] = []
  let prevPath: string | undefined
  for (const diff of diffs) {
    if (diff.path !== prevPath) rows.push({ kind: 'path', text: diff.path })
    else rows.push({ kind: 'gap', text: '⋯' })
    prevPath = diff.path
    for (const [index, hunk] of localHunks(diff).entries()) {
      if (index > 0) rows.push({ kind: 'gap', text: '⋯' })
      for (const line of hunk.lines) {
        const kind = lineKind(line)
        rows.push({ kind, text: line.slice(1) })
      }
    }
  }
  return rows
}

/**
 * Split a side's text into its content lines. Empty text is zero lines (a full
 * deletion's `newText` or a create's absent `oldText` side draws nothing), and a
 * single trailing newline is a line terminator rather than an extra empty line —
 * the same terminator rule TerminalBlock applies to command output. An interior
 * blank line (a genuine `\n\n`) survives.
 * @param text - the removed or added side's text.
 * @returns the content lines, without the terminating newline.
 */
function contentLines(text: string): string[] {
  if (text === '') return []
  const body = text.endsWith('\n') ? text.slice(0, -1) : text
  return body.split('\n')
}

/**
 * Copy the full local diff, including folded rows: removed/added lines have
 * `- `/`+ ` prefixes, context has two spaces, and paths and gaps stay verbatim.
 * @param rows - the flattened body rows.
 * @returns the diff as plain text.
 */
function copyText(rows: DiffRow[]): string {
  return rows.map((row) => {
    switch (row.kind) {
      case 'del': return `- ${row.text}`
      case 'add': return `+ ${row.text}`
      case 'context': return `  ${row.text}`
      case 'path': return row.text
      case 'gap': return row.text
      /* v8 ignore next -- closed-union backstop; only reached if a row kind is forged */
      default: return assertNever(row.kind)
    }
  }).join('\n')
}

/** Render a file mutation as an inline native diff surface. */
export const DiffBlock = Html.component({
  name: 'DiffBlock',
  props: componentProps<DiffBlockProps>(),
  model: Schema.Struct({ expanded: Schema.Boolean, copied: Schema.Boolean, wrapped: Schema.Boolean }),
  message: UiSchema.TaggedEnum({ Toggle: {}, Wrap: {}, Copy: {}, Copied: { ok: Schema.Boolean }, ResetCopied: {} }),
}).make({
  init: () => ({ expanded: false, copied: false, wrapped: false }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle': return $.evolve({ expanded: !$.model.expanded })
      case 'Wrap': return $.evolve({ wrapped: !$.model.wrapped })
      case 'Copy': return $.model.copied ? $.model : $.run(CopyOutput.make({ text: copyText(buildRows($.props.diffs)) })
        .pipe(Command.map(ok => ({ _tag: 'Copied' as const, ok }))))
      case 'Copied': return message.ok
        ? $.evolve({ copied: true }).run(ResetCopied.make({}).pipe(Command.map(() => ({ _tag: 'ResetCopied' as const }))))
        : $.model
      case 'ResetCopied': return $.evolve({ copied: false })
    }
  },
  view: (h, model) => {
    const { diffs, labels, maxLines = DEFAULT_DIFF_MAX_LINES, className } = h.props
    const { expanded, copied, wrapped } = model
    const rows = buildRows(diffs)
    if (rows.length === 0) return h.text('')
    const firstLanguage = diffs[0] === undefined ? undefined : languageForPath(diffs[0].path)
    const language = diffs.every(diff => languageForPath(diff.path) === firstLanguage) ? firstLanguage : undefined
    const hidden = rows.length - maxLines
    const capped = hidden > 0 && !expanded
    const headLines = Math.ceil(maxLines / 2)
    const tailLines = maxLines - headLines
    return h.div.class(cardCss.card, css.block, className ?? false).attr('data-diff', '').attr('data-code-wrap', String(wrapped)).children(
      CodeToolbar(h, { props: {
        lang: language, labels, copyLabel: labels.copy, copiedLabel: labels.copied, copied, wrapped, wrappable: true,
      }, onEmit: { Copy: () => ({ _tag: 'Copy' }), Wrap: () => ({ _tag: 'Wrap' }) } }),
      h.div.class(css.body).children(
        ...(capped ? rows.slice(0, headLines) : rows).map(row => h.div.class(css.line, ROW_CLASS[row.kind] ?? false).children(row.text)),
        hidden > 0 ? FoldToggle(h, { className: css.expand, expanded, hidden, labels }).on('click', { _tag: 'Toggle' }) : undefined,
        ...(capped && tailLines > 0 ? rows.slice(rows.length - tailLines) : [])
          .map(row => h.div.class(css.line, ROW_CLASS[row.kind] ?? false).children(row.text)),
      ),
    )
  },
})
