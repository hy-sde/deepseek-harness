/**
 * Effect UI port of the expanded context bodies, mirroring the React
 * {@link ./ContextBody.tsx | ContextBody}: one presentation per durable
 * context form, chosen by {@link contextBodyEffect} from the producer-declared
 * form. Every form falls back to the opaque body, the documented default for
 * an absent, unknown, or malformed form — a resumed or foreign log must render
 * even when this UI version has never seen its producer.
 *
 * Differences from React (documented for M6):
 * - The React bodies render the shared `JsonBlock` primitive for unknown
 *   content blocks. No Effect twin of that primitive exists yet, so this twin
 *   restates its DOM inline against the primitive's own CSS module (same
 *   classes, same truncation bound, open state per block), the same approach
 *   {@link ./ReasoningRow.component.ts | ReasoningRowEffect} takes for
 *   DisclosureRow/TextShimmer.
 * - The pure readers (`contentRuns`, `instructionChanges`, `catalogEntries`,
 *   `snapshotSections`, `recalledSessions`, …) are ported verbatim; the React
 *   `contextBody` re-exports them, so keep the logic identical between the
 *   twins.
 * - `contextBodyEffect` returns a body descriptor (kind + props) instead of a
 *   ReactNode: the caller mounts one {@link ContextBodyEffect} component with
 *   that descriptor as props, mirroring the chooser/builder split.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import type { ContextMessageNode } from '../contract/snapshot.ts'
import type { KnownContextForm } from '@deepseek-ai/dsh-client-ui-conversation/client'
import cssJson from '@deepseek-ai/dsh-client-ui-primitives/src/markdown/JsonBlock.module.css'
import type { View } from '@effect/ui'
import css from './ContextBody.module.css'

/** Model-facing text stays bounded at the disclosure, not at the producer. */
const MAX_CHARS = 20_000

/** Rows a list body materializes before summarizing the remainder. */
const MAX_ENTRIES = 200

type Translate = ChatViewSlotProps['t']

/** Props every body Effect twin binds; identical shape to the React body props. */
export interface ContextBodyEffectProps {
  /** Durable content blocks as the model received them. */
  readonly content: ContextMessageNode['content']
  /** Durable source record (form payload); opaque fallback shows it verbatim. */
  readonly source: unknown
  /** Locale reader. */
  readonly t: ChatViewSlotProps['t']
}

/** One durable source narrowed to the readable-record shape; null for anything else. */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

/** One run of the model-facing content: adjacent text, or one unknown block. */
export type ContentRun = { text: string } | { block: unknown }

/**
 * The content blocks as runs, IN THE ORDER the model received them.
 *
 * Adjacent text blocks join with no separator, matching how provider adapters
 * flatten them — inserting a line break would show the reader a line the model
 * never saw. An unknown block breaks the run and keeps its own fallback rather
 * than being hoisted past the text around it or vanishing; the block union is
 * merge-extensible, so a foreign log may interleave shapes this build does not
 * know.
 */
export function contentRuns(content: ContextMessageNode['content']): ContentRun[] {
  const runs: ContentRun[] = []
  for (const block of content) {
    if (block.type !== 'text') {
      runs.push({ block })
      continue
    }
    const last = runs.at(runs.length - 1)
    if (last !== undefined && 'text' in last) last.text += block.text
    else runs.push({ text: block.text })
  }
  return runs
}

/** Only the blocks this UI version does not know, for bodies that replace the text. */
export function unknownBlocks(content: ContextMessageNode['content']): unknown[] {
  return contentRuns(content).flatMap(run => 'block' in run ? [run.block] : [])
}

/** The model-facing text, truncated to the display bound. */
export function boundedText(text: string, t: Translate): string {
  return text.length > MAX_CHARS
    ? `${text.slice(0, MAX_CHARS)}\n${t('json.truncated', { total: text.length })}`
    : text
}

/**
 * One source field rendered as a value row; nested shapes stay compact JSON.
 * Bounded on its own, because source fields are as unbounded as the text: an unknown
 * producer may record an arbitrarily large string or array.
 */
export function fieldValue(value: unknown, t: Translate): string {
  const text = typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value)
  return boundedText(text, t)
}

/** One reconciled instruction file, as the durable source records it. */
export interface InstructionChange {
  action: 'set' | 'replace' | 'remove'
  path: string
  digest?: string
}

/**
 * Instruction changes read off the source, or null when the record is not a
 * usable instruction list.
 *
 * The read is all-or-nothing: silently dropping one unreadable entry would show
 * a confident, incomplete file list for a log this version cannot fully read.
 * Paths are deduplicated in first-seen order, matching how the header label is
 * derived from the same array.
 */
export function instructionChanges(source: unknown): InstructionChange[] | null {
  const record = asRecord(source)
  const list = record === null ? undefined : record['changes']
  if (!Array.isArray(list)) return null
  const changes: InstructionChange[] = []
  const seen = new Set<string>()
  for (const entry of list as readonly unknown[]) {
    const change = asRecord(entry)
    if (change === null) return null
    const path = change['path']
    if (typeof path !== 'string' || path === '') return null
    const action = change['action']
    // The action decides which word the row shows, so an unrecognized one is
    // not a readable change — it would be presented as loaded or updated.
    if (action !== 'set' && action !== 'replace' && action !== 'remove') return null
    const digest = change['digest']
    if (seen.has(path)) continue
    seen.add(path)
    changes.push({ action, path, ...typeof digest === 'string' ? { digest } : {} })
  }
  return changes.length === 0 ? null : changes
}

/**
 * Locale key for one reconciled file. The baseline loads a file; a later delta
 * distinguishes a newly reconciled path from a rewritten one, which `set` and
 * `replace` already separate at the producer.
 * @param action - the durable change action.
 * @param baseline - whether this context is the startup/resume baseline.
 * @returns the key naming what happened to that file.
 */
export function instructionAction(
  action: InstructionChange['action'],
  baseline: boolean,
): 'message.context.instructions.removed' | 'message.context.instructions.loaded'
  | 'message.context.instructions.added' | 'message.context.instructions.updated' {
  if (action === 'remove') return 'message.context.instructions.removed'
  if (baseline) return 'message.context.instructions.loaded'
  return action === 'set' ? 'message.context.instructions.added' : 'message.context.instructions.updated'
}

/** One catalog entry, as the durable source records it. */
export interface CatalogEntry {
  name: string
  description: string
}

/**
 * Catalog entries read off the source, or null when the record is not a usable
 * catalog. All-or-nothing for the same reason as the instruction list: this body
 * replaces the model-facing text, so a partial list would hide the only complete
 * account of what the model read.
 */
export function catalogEntries(source: unknown): CatalogEntry[] | null {
  const record = asRecord(source)
  const list = record === null ? undefined : record['entries']
  if (!Array.isArray(list)) return null
  const entries: CatalogEntry[] = []
  for (const item of list as readonly unknown[]) {
    const entry = asRecord(item)
    if (entry === null) return null
    const name = entry['name']
    const description = entry['description']
    if (typeof name !== 'string' || name === '' || typeof description !== 'string') return null
    entries.push({ name, description })
  }
  // An empty list is a real catalog: a replacement with no entries retires
  // every earlier name. Only an unreadable shape falls back.
  return entries
}

/** One named contribution to a runtime snapshot, as the durable source records it. */
export interface SnapshotSection {
  name: string
  text: string
}

/** Snapshot sections read off the source, or null when the record is unusable. */
export function snapshotSections(source: unknown): SnapshotSection[] | null {
  const record = asRecord(source)
  const list = record === null ? undefined : record['sections']
  if (!Array.isArray(list)) return null
  const sections: SnapshotSection[] = []
  for (const item of list as readonly unknown[]) {
    const section = asRecord(item)
    if (section === null) return null
    const name = section['name']
    const text = section['text']
    if (typeof name !== 'string' || name === '' || typeof text !== 'string') return null
    sections.push({ name, text })
  }
  return sections.length === 0 ? null : sections
}

/** The sending agent's session id, or null when the record does not name one. */
export function relaySender(source: unknown): string | null {
  const sender = asRecord(source)?.['senderSessionId']
  return typeof sender === 'string' && sender !== '' ? sender : null
}

/** One recalled session, as the durable source records it. */
export interface RecalledSession {
  label: string
  retained: number
  omitted: number
  truncated: boolean
}

/**
 * Recalled sessions read off the source, or null when the record is unusable.
 *
 * Completeness is the fact this card exists to report, so a reference that
 * cannot state it is not a readable recall — showing the label alone would
 * present a confident card over unknown loss.
 */
export function recalledSessions(source: unknown): RecalledSession[] | null {
  const record = asRecord(source)
  const list = record === null ? undefined : record['references']
  if (!Array.isArray(list)) return null
  const sessions: RecalledSession[] = []
  for (const item of list as readonly unknown[]) {
    const reference = asRecord(item)
    if (reference === null) return null
    const label = reference['label']
    const retained = reference['retainedMessages']
    const omitted = reference['omittedMessages']
    const truncated = reference['truncated']
    if (typeof label !== 'string' || label === ''
      || typeof retained !== 'number' || typeof omitted !== 'number'
      || typeof truncated !== 'boolean') return null
    sessions.push({ label, retained, omitted, truncated })
  }
  return sessions.length === 0 ? null : sessions
}

/** The one-line account a `notice` puts on its collapsed row, when it records one. */
export function noticeSummary(source: unknown): string | null {
  const summary = asRecord(source)?.['summary']
  return typeof summary === 'string' && summary !== '' ? summary : null
}

/**
 * Effect twin of one expanded context body. The `kind` prop chooses the
 * presentation (opaque, instructions, catalog, snapshot, notice, relay,
 * recall) exactly as the React bodies do; a declared kind whose fields are
 * unreadable renders the opaque fallback inside the component, so the mount
 * site never sees a half-read form. Unknown content blocks render as inline
 * JsonBlock restatements with per-block open state.
 */
/** Component message: toggle one unknown-content block's open state. */
export interface ContextBodyEffectMessage {
  readonly _tag: 'ToggleBlock'
  readonly key: string
}
export const ContextBodyEffect = Html.component({
  name: 'ContextBody',
  model: Schema.Struct({
    open: Schema.optional(Schema.Unknown),
  }),
  message: Schema.Struct({
    _tag: Schema.Literal('ToggleBlock'),
    key: Schema.String,
  }),
  props: Schema.Struct({
    kind: Schema.String,
    content: Schema.Unknown,
    source: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({ open: {} }),
  update: ($, message) => {
    if (message._tag === 'ToggleBlock') {
      const open = { ...($.model.open as Record<string, boolean> | undefined) }
      open[message.key] = open[message.key] !== true
      return $.set({ open })
    }
    return $.set({ open: ($.model.open as Record<string, boolean> | undefined) ?? {} })
  },
  view: (h, model) => bodyView(h, h.props.kind as BodyKind, {
    content: h.props.content as ContextMessageNode['content'],
    source: h.props.source,
    t: h.props.t as unknown as Translate,
  }, (model.open as Record<string, boolean> | undefined) ?? {}),
})

/** The body presentations this component renders. */
type BodyKind = 'opaque' | 'instructions' | 'catalog' | 'snapshot' | 'notice' | 'relay' | 'recall'

/** The view helper type this component's body renders with; the vocabulary is component-internal. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type BodyViewHelper = any

/**
 * Build the body DOM for one kind — the Effect twin of the React body
 * components, inlined so the model open-state stays component-local. The
 * toggle is an internal model message; no parent events exist.
 */
function bodyView(
  h: BodyViewHelper,
  kind: BodyKind,
  props: ContextBodyEffectProps,
  open: Record<string, boolean>,
): View.Content<ContextBodyEffectMessage> {
  const t = props.t
  // One unknown-block restatement: same classes as the shared JsonBlock
  // primitive (no Effect twin of that primitive exists yet), same truncation
  // bound, open state per block.
  const unknownJsonBlock = (key: string, block: unknown): View.Input<ContextBodyEffectMessage> => {
    let body: string
    try {
      body = JSON.stringify(block, null, 2) ?? String(block)
    } catch {
      body = String(block)
    }
    if (body.length > MAX_CHARS) body = `${body.slice(0, MAX_CHARS)}\n${t('json.truncated', { total: body.length })}`
    return h.div.key(key).class(cssJson.root).children(
      h.button
        .key(`${key}-toggle`)
        .class(cssJson.toggle)
        .attr('type', 'button')
        .attr('data-json-block-toggle', key)
        .on('click', () => ({ _tag: 'ToggleBlock', key }))
        .children(`${open[key] === true ? '▾' : '▸'} ${t('message.unknownBlock')}`),
      open[key] === true
        ? h.pre.key(`${key}-body`).class(cssJson.body).attr('data-json-block-open', key).children(body)
        : undefined,
    )
  }
  /** A view may not return undefined; conditional roots arm in a neutral span (ReasoningRow idiom). */
  const neutral = (content: View.Input<ContextBodyEffectMessage>): View.Content<ContextBodyEffectMessage> =>
    content === undefined || content === null || content === false
      ? h.span.attr('class', '')
      : content as View.Content<ContextBodyEffectMessage>
  const textPre = (text: string, key: string): View.Input<ContextBodyEffectMessage> =>
    h.pre.key(key).class(css.text).attr('data-context-text', '').children(boundedText(text, t))
  // The model-facing content: the text with its real line breaks, then any
  // block this UI version does not know, which keeps its own fallback rather
  // than vanishing.
  const modelContent = (): (View.Input<ContextBodyEffectMessage>)[] => contentRuns(props.content).map((run, index) =>
    'text' in run
      ? (run.text === '' ? undefined : textPre(run.text, `text-${index}`))
      : unknownJsonBlock(`unknown-${index}`, run.block))
  const sourceFields = (formRendered: boolean): View.Input<ContextBodyEffectMessage> => {
    const record = asRecord(props.source)
    if (record === null) return undefined
    const hidden = formRendered ? ['kind', 'form'] : ['kind']
    const rows = Object.entries(record).filter(([key]) => !hidden.includes(key))
    if (rows.length === 0) return undefined
    return h.dl.class(css.fields).attr('data-context-fields', '').children(
      ...rows.flatMap(([key, value]) => [
        h.div.key(key).class(css.field).children(
          h.dt.class(css.fieldKey).children(key),
          h.dd.class(css.fieldValue).children(fieldValue(value, t)),
        ),
      ]),
    )
  }
  const opaque = (): View.Content<ContextBodyEffectMessage> => neutral(h.div.attr('data-context-body', 'opaque').children(...modelContent(), sourceFields(false)))
  switch (kind) {
    case 'instructions': {
      const changes = instructionChanges(props.source)
      if (changes === null) return opaque()
      const baseline = asRecord(props.source)?.['baseline'] === true
      return neutral(h.div.attr('data-context-body', 'instructions').children(
        h.ul.class(css.files).attr('data-context-files', '').children(
          ...changes.map(change =>
            h.li.key(`file-${change.path}`).class(css.file).attr('title', change.digest ?? undefined).children(
              h.span.class(css.filePath).children(change.path),
              h.span.class(css.fileAction).children(t(instructionAction(change.action, baseline))),
            )),
        ),
        ...modelContent(),
      ))
    }
    case 'catalog': {
      const entries = catalogEntries(props.source)
      if (entries === null) return opaque()
      const update = asRecord(props.source)?.['update'] === true
      // Entry count is unbounded (a provider may publish any number of skills), and
      // the scrollport bounds height, not node count — so the list bounds itself.
      const shown = entries.slice(0, MAX_ENTRIES)
      const rest = unknownBlocks(props.content)
      return neutral(h.div.attr('data-context-body', 'catalog').children(
        update
          ? h.p.class(css.catalogNotice).attr('data-context-catalog-update', '').children(t('message.context.catalog.replaced'))
          : undefined,
        h.ul.class(css.entries).attr('data-context-entries', '').children(
          // Index key: a hand-edited or foreign log may repeat a name, and a
          // duplicate key would drop a row the model did see.
          ...shown.map((entry, index) =>
            h.li.key(`entry-${index}`).class(css.entry).children(
              h.code.class(css.entryName).children(entry.name),
              h.span.class(css.entryDescription).children(entry.description),
            )),
        ),
        shown.length < entries.length
          ? h.p.class(css.catalogNotice).attr('data-context-entries-truncated', '').children(t('message.context.catalog.more', { count: entries.length - shown.length }))
          : undefined,
        ...rest.map((block, index) => unknownJsonBlock(`unknown-${index}`, block)),
      ))
    }
    case 'snapshot': {
      const sections = snapshotSections(props.source)
      /* v8 ignore next -- contextBodyEffect reads the sections before choosing this body. */
      if (sections === null) return opaque()
      return neutral(h.div.attr('data-context-body', 'snapshot').children(
        h.p.class(css.catalogNotice).attr('data-context-snapshot-supersedes', '').children(t('message.context.snapshot.supersedes')),
        h.dl.class(css.sections).attr('data-context-sections', '').children(
          ...sections.map((section, index) =>
            h.div.key(`section-${index}`).class(css.section).children(
              h.dt.class(css.sectionName).children(section.name),
              h.dd.class(css.sectionText).children(boundedText(section.text, t)),
            )),
        ),
      ))
    }
    case 'notice':
      return neutral(h.div.attr('data-context-body', 'notice').children(...modelContent()))
    case 'relay': {
      const sender = relaySender(props.source)
      /* v8 ignore next -- contextBodyEffect resolves the sender before choosing this body. */
      if (sender === null) return opaque()
      return neutral(h.div.attr('data-context-body', 'relay').children(
        h.p.class(css.relaySender).attr('data-context-relay-sender', '').children(t('message.context.relay.from', { session: sender })),
        ...modelContent(),
      ))
    }
    case 'recall': {
      const sessions = recalledSessions(props.source)
      /* v8 ignore next -- contextBodyEffect reads the references before choosing this body. */
      if (sessions === null) return opaque()
      return neutral(h.div.attr('data-context-body', 'recall').children(
        h.ul.class(css.recalls).attr('data-context-recalls', '').children(
          ...sessions.map((session, index) =>
            h.li.key(`recall-${index}`).class(css.recall).children(
              h.span.class(css.recallLabel).children(session.label),
              h.span.class(css.recallCounts).children(t('message.context.recall.counts', {
                retained: session.retained,
                omitted: session.omitted,
              })),
              session.truncated ? h.span.class(css.recallCounts).children(t('message.context.recall.truncated')) : undefined,
            )),
        ),
        ...modelContent(),
      ))
    }
    case 'opaque':
      return neutral(opaque())
  }
}

/**
 * Choose the body for one context node — the Effect twin of the React
 * `contextBody` chooser. Returns the form the body actually rendered as, which
 * is not always the declared one: a declared form whose fields are unreadable
 * falls back to opaque, and the caller labels the row with what it really shows.
 * `summary` is the collapsed row's one-line account, which only a `notice`
 * records: its whole point is being readable without expanding.
 * @param form - the producer-declared form projected onto the node.
 * @param props - durable content, its source, and the locale seat.
 * @returns the rendered form (null for opaque), its collapsed summary, and the
 * body descriptor the caller mounts ({@link ContextBodyEffect} props).
 */
export function contextBodyEffect(
  form: ContextMessageNode['form'],
  props: ContextBodyEffectProps,
): { rendered: KnownContextForm | null; summary: string | null; body: { kind: BodyKind; props: ContextBodyEffectProps } } {
  const opaque = { rendered: null, summary: null, body: { kind: 'opaque' as const, props } }
  switch (form) {
    case 'instructions':
      return instructionChanges(props.source) === null
        ? opaque
        : { rendered: 'instructions', summary: null, body: { kind: 'instructions', props } }
    case 'catalog':
      return catalogEntries(props.source) === null
        ? opaque
        : { rendered: 'catalog', summary: null, body: { kind: 'catalog', props } }
    case 'snapshot':
      return snapshotSections(props.source) === null
        ? opaque
        : { rendered: 'snapshot', summary: null, body: { kind: 'snapshot', props } }
    case 'notice': {
      const summary = noticeSummary(props.source)
      return summary === null
        ? opaque
        : { rendered: 'notice', summary, body: { kind: 'notice', props } }
    }
    case 'relay':
      return relaySender(props.source) === null
        ? opaque
        : { rendered: 'relay', summary: null, body: { kind: 'relay', props } }
    case 'recall':
      return recalledSessions(props.source) === null
        ? opaque
        : { rendered: 'recall', summary: null, body: { kind: 'recall', props } }
    case null:
      return opaque
    /* v8 ignore next 4 -- closed-union backstop; the compiler rejects a new
    KnownContextForm here rather than letting it degrade to opaque silently. */
    default: {
      const unreachable: never = form
      throw new Error(`unreachable context form: ${String(unreachable)}`)
    }
  }
}
