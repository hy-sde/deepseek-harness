/**
 * Trajectory table on the Effect engine (M6): Elm-program twin of the React
 * component's table pane. Windowing is computed from the shared pure ledger
 * (`trajectory-window.ts`) instead of `@tanstack/react-virtual`; the windowed
 * DOM matches the React twin's rows, spacers, and offsets exactly so the
 * close-out flip wave can swap engines without visual changes.
 *
 * Out of scope for the twin (documented deviations): the details inspector
 * panel and its request tabs (selection stays table-only), the Tooltip-wrapped
 * kind-tag icons (anchors render bare), imperative scroll-into-view helpers,
 * the request-selection highlight driven by selected request identity, and the
 * pane's blank-area click that clears selection (Html payloads carry no target
 * identity; the host clears selection through the `ClearSelection` event).
 */

import { Schema, Stream } from 'effect'
import type { View } from '@effect/ui'
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { AssistantRequestConfig } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { NS, TrajectoryKey } from './locales.ts'
import {
  groupTrajectoryVirtualRows,
  trajectoryVirtualRecordKey,
  type TrajectoryVirtualRow,
  type VirtualizableTrajectoryRecord,
} from './trajectory-virtual-rows.ts'
import {
  trajectoryLedger,
  trajectoryLedgerWindow,
  type LedgerWindow,
} from './trajectory-window.ts'
import { formatDurationMillis, trajectoryRecordId, type TrajectoryCellProps, type AssistantMetricDetail } from './trajectory-record.ts'
import { trajectoryPreviewText } from './trajectory-preview.ts'
import { codeProgram, isProgramTool } from './code-program.ts'
import {
  ClipboardCopy, JsonTree, MarkdownText,
} from '@deepseek-ai/dsh-client-ui-primitives'
import css from './TrajectoryTable.module.css'

/** Callback props carried as opaque values; the view casts before calling. */
const Callback = Schema.Unknown

/** Row heights shared with the React twin (TrajectoryTable.tsx constants). */
const HISTORY_LOAD_ROW_HEIGHT_PX = 30
/** Row-count threshold above which the twin switches to windowed rendering. */
const VIRTUALIZATION_THRESHOLD = 100

/** Kind label keys shared with the React component's KIND_LABEL_KEY. */
const KIND_LABEL_KEY: Record<TrajectoryCellLike['kind'], TrajectoryKey> = {
  system: 'kind.system',
  user: 'kind.user',
  context: 'kind.context',
  compacted: 'kind.compacted',
  message: 'kind.assistant',
  tool: 'kind.tool',
  subtool: 'kind.subtool',
} as const

/** Collapsed-summary label keys shared with the React component's map. */
const COLLAPSED_SUMMARY_LABEL_KEY: Record<NonNullable<TableRecord['collapsedSummaryKind']>, TrajectoryKey> = {
  turn: 'request.collapsedTurn',
  assistant: 'request.collapsedAssistant',
  tool: 'request.collapsedTool',
} as const

/**
 * Table record shared with the React twin (`TableRecord` in TrajectoryTable.tsx).
 * The React type is structurally compatible; the twin accepts the same plain data.
 */
interface TableRecord extends VirtualizableTrajectoryRecord {
  turn: number | null
  section: number
  group: string
  groupStart: boolean
  turnStart: boolean
  cell: TrajectoryCellLike
  turnEnd: boolean
  collapsedSummary?: string
}

/**
 * Cell fields the twin renders, shared with the React twin's `TrajectoryCellProps`
 * (type-only import; no runtime edge forms).
 */
export type TrajectoryCellLike = TrajectoryCellProps

/** Request-inspector fields shared by ordinary generation and compaction. */
interface RequestNumberBase {
  group: string
  number: number
  status?: 'complete' | 'running' | 'error'
  startedAt?: number
  completedAt?: number | null
  error?: string
  errorCode?: string
  retry?: number
  maxRetries?: number
  retryDelayMs?: number
  resultSeq?: number
  provider?: string
  model?: string
  requestConfig?: AssistantRequestConfig
  usage?: TrajectoryUsage
  cumulativeUsage?: TrajectoryUsage
}

/** One purpose-discriminated request identity paired with its session-global number. */
type RequestNumberLike = RequestNumberBase & (
  | { purpose?: 'assistant'; seq?: number; turn: number; step: number }
  | { purpose: 'compaction'; seq: number; turn: number | null; step: 0 }
)

/** Turn model shared with the React twin (`TrajectoryTurnModel`). */
interface TurnLike {
  turn: number | null
  groups: readonly { title: string; cells: readonly TrajectoryCellLike[] }[]
}

/** Effect props face of the React `TrajectoryTableProps` table pane. */
export const TrajectoryTablePropsSchema = Schema.Struct({
  turns: Schema.Unknown,
  streamingCells: Schema.Unknown,
  collapsedTurns: Schema.Unknown,
  collapsedAssistants: Schema.Unknown,
  collapsedTools: Schema.Unknown,
  timelineFocusIndexes: Schema.Unknown,
  searchMatchIndexes: Schema.Unknown,
  requestNumbers: Schema.Unknown,
  hasOlderRecords: Schema.Boolean,
  historyLoading: Schema.Boolean,
  olderHistoryLoading: Schema.Boolean,
  onToggleTurn: Callback,
  onToggleAssistant: Callback,
  onToggleTool: Callback,
  onLoadOlder: Callback,
  onClearSelection: Callback,
  onSelectedIndexChange: Schema.optional(Callback),
  onRecordSelect: Callback,
  onRecordFocus: Schema.optional(Callback),
  onInspectApplied: Schema.optional(Callback),
  recordSelection: Schema.optional(Schema.Unknown),
  recordFocus: Schema.optional(Schema.Unknown),
  inspectCallId: Schema.optional(Schema.NullOr(Schema.String)),
  watchToolResult: Schema.optional(Schema.Unknown),
  stringWrapping: Schema.optional(Schema.Unknown),
  renderSlot: Schema.optional(Schema.Unknown),
  loadImage: Schema.optional(Schema.Unknown),
  historyStartSeq: Schema.optional(Schema.Number),
  viewportHeight: Schema.optional(Schema.Number),
  t: Callback,
})

/** Full props of the trajectory table. */
export type TrajectoryTableProps = Schema.Schema.Type<typeof TrajectoryTablePropsSchema>

/** Session-global request identity paired with its display number. */
export type TrajectoryRequestNumber = RequestNumberLike

/** Cumulative token accounting shown by the request inspector. */
export interface TrajectoryUsage {
  readonly input?: number
  readonly cacheRead?: number
  readonly cacheWrite?: number
  readonly output?: number
  readonly reasoning?: number
}

/** Messages the twin's Elm program reduces. */
export type TrajectoryTableMessage =
  | { readonly _tag: 'Scroll'; readonly top: number }
  | { readonly _tag: 'ScrollReady' }
  | { readonly _tag: 'Select'; readonly index: number }
  | { readonly _tag: 'ClearSelection' }
  | { readonly _tag: 'ToggleTurn'; readonly turn: number }
  | { readonly _tag: 'ToggleSummary'; readonly kind: 'assistant' | 'tool'; readonly id: string }
  | { readonly _tag: 'LoadOlder' }
  | { readonly _tag: 'Tab'; readonly tab: string }
  | { readonly _tag: 'Wrap'; readonly wrap: boolean }
  | { readonly _tag: 'ShowJson'; readonly shown: boolean }
  | { readonly _tag: 'Thinking'; readonly open: boolean }

/** Schema for the twin's internal message union (mount sends must survive). */
export const TrajectoryTableMessageSchema = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Scroll'), top: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('ScrollReady') }),
  Schema.Struct({ _tag: Schema.Literal('Select'), index: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('ClearSelection') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleTurn'), turn: Schema.Number }),
  Schema.Struct({
    _tag: Schema.Literal('ToggleSummary'),
    kind: Schema.Union([Schema.Literal('assistant'), Schema.Literal('tool')]),
    id: Schema.String,
  }),
  Schema.Struct({ _tag: Schema.Literal('LoadOlder') }),
  Schema.Struct({ _tag: Schema.Literal('Tab'), tab: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('Wrap'), wrap: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('ShowJson'), shown: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('Thinking'), open: Schema.Boolean }),
])

/** Events the twin emits for the host. */
export const TrajectoryTableEvents = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Select'), index: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('ClearSelection') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleTurn'), turn: Schema.Number }),
  Schema.Struct({
    _tag: Schema.Literal('ToggleSummary'),
    kind: Schema.Union([Schema.Literal('assistant'), Schema.Literal('tool')]),
    id: Schema.String,
  }),
  Schema.Struct({ _tag: Schema.Literal('LoadOlder') }),
  Schema.Struct({ _tag: Schema.Literal('Tab'), tab: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('Wrap'), wrap: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('ShowJson'), shown: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('Thinking'), open: Schema.Boolean }),
])

/**
 * View helper type for module-level row builders; loosened because the helper
 * is shared across every builder below (the ContextBody twin precedent).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- shared row-builder helper type (ContextBody.component.ts idiom)
type TableViewHelper = any

/**
 * Initial-scroll mount: parity with React's layout-effect init
 * (TrajectoryTable.tsx:2622-2644). While history is loading the mount waits;
 * the first args where loading has settled pin the pane to its bottom edge
 * and report readiness — exactly once, like React's tableScrollInitialized
 * ref — so the table's `data-scroll-ready` gate opens.
 */
const InitScroll = Mount.makeStream(
  'InitScroll',
  { args: { historyLoading: Schema.Boolean } },
  (node: HTMLElement, _initial, changes) => {
    let pinned = false
    return Stream.map(
      Stream.filter(changes, next => !next.historyLoading),
      (): TrajectoryTableMessage => {
        if (!pinned) {
          pinned = true
          node.scrollTop = node.scrollHeight
        }
        return { _tag: 'ScrollReady' }
      },
    )
  },
)

/** Selection state the twin owns (parity with React's selectedRecordId). */
export const TrajectoryTable = Html.component({
  name: 'TrajectoryTable',
  model: Schema.Struct({
    scrollTop: Schema.Number,
    selectedRecordIndex: Schema.NullOr(Schema.Number),
    scrollReady: Schema.Boolean,
    activeTab: Schema.optional(Schema.String),
    wrap: Schema.optional(Schema.Boolean),
    showJson: Schema.optional(Schema.Boolean),
    thinkingOpen: Schema.optional(Schema.Boolean),
  }),
  message: TrajectoryTableMessageSchema,
  events: TrajectoryTableEvents,
  props: TrajectoryTablePropsSchema,
}).make({
  init: () => ({ scrollTop: 0, selectedRecordIndex: null, scrollReady: false, thinkingOpen: true }),
  update: ($, message: TrajectoryTableMessage) => {
    switch (message._tag) {
      case 'Scroll':
        return $.set({ ...$.model, scrollTop: message.top })
      case 'ScrollReady':
        return $.set({ ...$.model, scrollReady: true })
      case 'Select': {
        const record = flattenRecords(($.props.turns ?? []) as readonly TurnLike[])
          .find(candidate => candidate.cell.index === message.index)
        const tabs = record === undefined ? [] : detailTabs(record)
        const wrapping = $.props.stringWrapping as { getDefault?: () => boolean } | undefined
        return $.set({
          ...$.model,
          selectedRecordIndex: message.index,
          activeTab: tabs[0]?.id,
          wrap: wrapping?.getDefault?.() ?? false,
          showJson: false,
          thinkingOpen: true,
        }).emit({ _tag: 'Select', index: message.index })
      }
      case 'ClearSelection':
        return $.set({ ...$.model, selectedRecordIndex: null }).emit({ _tag: 'ClearSelection' })
      case 'ToggleTurn':
        return $.emit({ _tag: 'ToggleTurn', turn: message.turn })
      case 'ToggleSummary':
        return $.emit({ _tag: 'ToggleSummary', kind: message.kind, id: message.id })
      case 'LoadOlder':
        return $.emit({ _tag: 'LoadOlder' })
      case 'Tab': {
        const wrapping = $.props.stringWrapping as { getDefault?: () => boolean } | undefined
        return $.set({ ...$.model, activeTab: message.tab, wrap: wrapping?.getDefault?.() ?? false })
      }
      case 'Wrap':
        return $.set({ ...$.model, wrap: message.wrap })
      case 'ShowJson':
        return $.set({ ...$.model, showJson: message.shown })
      case 'Thinking':
        return $.set({ ...$.model, thinkingOpen: message.open })
      default:
        throw new Error(`Unknown trajectory table message: ${(message as TrajectoryTableMessage)._tag}`)
    }
  },
  view: (h, model) => {
    const p = h.props
    const t = p.t as TranslateNS<typeof NS>
    const turns = p.turns as readonly TurnLike[]
    const streamingCells = (p.streamingCells ?? []) as readonly TrajectoryCellLike[]
    const collapsedTurns = (p.collapsedTurns ?? new Set<number>()) as ReadonlySet<number>
    const collapsedAssistants = (p.collapsedAssistants ?? new Set<string>()) as ReadonlySet<string>
    const collapsedTools = (p.collapsedTools ?? new Set<string>()) as ReadonlySet<string>
    const timelineFocusIndexes = (p.timelineFocusIndexes ?? null) as ReadonlySet<number> | null
    const searchMatchIndexes = (p.searchMatchIndexes ?? null) as ReadonlySet<number> | null
    const sessionRequestNumbers = (p.requestNumbers ?? undefined) as readonly RequestNumberLike[] | undefined
    const toggleTurn = p.onToggleTurn as ((turn: number) => void) | undefined
    const toggleAssistant = p.onToggleAssistant as ((id: string) => void) | undefined
    const toggleTool = p.onToggleTool as ((id: string) => void) | undefined
    const loadOlder = p.onLoadOlder as (() => Promise<boolean>) | undefined

    const streamingByIndex = new Map(streamingCells.map(cell => [cell.index, cell]))
    const allRecords = flattenRecords(turns)
    const requestGroups = new Set(
      (sessionRequestNumbers ?? []).map(request => requestKey(request.turn, request.group)),
    )
    const requestBoundaries = indexRequestBoundaries(allRecords, requestGroups)
    const requestNumbers = indexRequestNumbers(sessionRequestNumbers)
    const records = searchMatchIndexes !== null
      ? filterRecords(allRecords, searchMatchIndexes)
      : collapseCallRecords(
        collapseCallRecords(
          collapseTurnRecords(allRecords, collapsedTurns, requestGroups, t),
          collapsedAssistants,
          'assistant',
          t,
        ),
        collapsedTools,
        'tool',
        t,
      )
    const requestBoundaryRuns = indexRequestBoundaryRuns(records, requestGroups)
    const projectedVirtualRows = groupTrajectoryVirtualRows(records)
    const virtualizationEnabled = p.hasOlderRecords || records.length > VIRTUALIZATION_THRESHOLD
    // The history rail above the ledger shifts every ladder offset: virtual-core
    // folds `scrollMargin` into its measurements, so the effective ladder offset
    // is the pane scrollTop minus the rail height. Searching the rail-free ledger
    // at that effective offset keeps the window identical to React's, and the top
    // spacer (a raw row start, never clamped) stays continuous across the flip
    const virtualScrollMargin =  p.hasOlderRecords ? HISTORY_LOAD_ROW_HEIGHT_PX : 0
    const ledgerScrollTop = Math.max(0, model.scrollTop - virtualScrollMargin)
    const ledger = trajectoryLedger(projectedVirtualRows)
    const fallbackViewportHeight = typeof globalThis.window === 'undefined' ? 600 : globalThis.window.innerHeight
    const viewportWindow = virtualizationEnabled
      ? trajectoryLedgerWindow(ledger, ledgerScrollTop, p.viewportHeight ?? fallbackViewportHeight, projectedVirtualRows.length)
      : ({ startIndex: 0, endIndex: -1 } satisfies LedgerWindow)
    const renderedRows: readonly WindowRow[] = virtualizationEnabled
      ? windowRange(projectedVirtualRows, viewportWindow)
      : projectedVirtualRows.map((row, index) => ({ row, index }))
    const firstRow = renderedRows[0]
    const lastRow = renderedRows.at(-1)
    // Spacers span the rows outside the window: the top spacer is a raw row
    // start (>= 0 by construction, matching React's `start - scrollMargin`), and
    // the bottom one covers the ledger tail plus the history rail.
    const virtualTop = virtualizationEnabled && firstRow !== undefined
      ? ledger.starts[firstRow.index] ?? 0
      : 0
    const virtualBottom = virtualizationEnabled && lastRow !== undefined
      ? Math.max(
        0,
        ledger.totalSize + virtualScrollMargin - ((ledger.starts[lastRow.index] ?? 0) + lastRow.row.height),
      )
      : 0
    const olderBusy = p.olderHistoryLoading
    const showInitialLoading = p.historyLoading || !model.scrollReady
    const selected = model.selectedRecordIndex
    const selectedRecord = selected === null
      ? undefined
      : records.find(record => record.cell.index === selected)
    const activeTurn = selectedRecord?.turn ?? null
    const activeSection = selectedRecord?.section ?? -1

    const historyRowOffset =  p.hasOlderRecords ? 1 : 0
    const rowArgs = {
      records,
      allRecords,
      requestBoundaries,
      requestNumbers,
      requestBoundaryRuns,
      requestGroups,
      sessionRequestNumbers,
      collapsedTurns,
      timelineFocusIndexes,
      historyRowOffset,
      selected,
      activeTurn,
      activeSection,
      t,
      toggleTurn,
      toggleAssistant,
      toggleTool,
    }

    return h.div.class(css.split).children(
      h.div
        .class(css.tablePane)
        .attr('data-trajectory-scroll', '')
        .onMount(InitScroll({ historyLoading: p.historyLoading }))
        .on('scroll', (payload: { top: number }): TrajectoryTableMessage => ({ _tag: 'Scroll', top: payload.top }))
        .children(
          showInitialLoading
            ? h.div
              .class(css.historyLoading)
              .attr('role', 'status')
              .attr('aria-live', 'polite')
              .children(
                h.span.class(css.historyLoadingBar).children(spinner(h)),
                h.span.children(t('history.loadingTrajectory')),
              )
            : undefined,
          h.table
            .class(css.table)
            .attr('aria-rowcount', `${records.length + historyRowOffset}`)
            .attr('data-scroll-ready', model.scrollReady ? 'true' : undefined)
            .children(
              h.colgroup.children(
                h.col.class(css.eventColumn),
                h.col.class(css.contentColumn),
              ),
              h.tbody.children(
                ...(() => {
                  if (!p.hasOlderRecords) return []
                  return [
                    h.tr
                      .class(css.historyLoadRow)
                      .attr('data-history-load', '')
                      .attr('aria-rowindex', '1')
                      .children(
                        h.td.attr('colSpan', '2').children(
                          h.button
                            .class(css.historyLoadButton)
                            .attr('type', 'button')
                            .attr('disabled', loadOlder === undefined || olderBusy ? 'true' : undefined)
                            .attr(
                              'aria-label',
                              olderBusy ? t('history.loadingEarlierAria') : t('history.loadEarlier'),
                            )
                            .on('click', () => ({ _tag: 'LoadOlder' }))
                            .children(
                              olderBusy ? spinner(h) : undefined,
                              h.span.attr('aria-hidden', 'true').children(
                                olderBusy ? t('history.loadingEarlier') : t('history.loadEarlier'),
                              ),
                              olderBusy
                                ? h.span.class(css.visuallyHidden).attr('role', 'status').attr('aria-live', 'polite').children(t('history.loadingEarlier'))
                                : undefined,
                            ),
                        ),
                      ),
                  ]
                })(),
                ...(virtualizationEnabled && virtualTop > 0
                  ? [
                    h.tr
                      .class(css.virtualSpacer)
                      .attr('data-virtual-spacer', 'top')
                      .attr('aria-hidden', 'true')
                      .children(
                        h.td
                          .attr('colSpan', '2')
                          .style({ '--trajectory-virtual-spacer-height': `${virtualTop}px` }),
                      ),
                  ]
                  : []),
                ...renderedRows.flatMap(({ row }) =>
                  row.entries.map((entry, entryIndex) =>
                    recordRow(h, {
                      ...rowArgs,
                      record: streamed(entry.record, streamingByIndex),
                      position: entry.logicalIndex,
                      virtualWindow: virtualizationEnabled,
                      terminalRequestBoundary:
                        entry.record.cell.requestOnly === true
                        && row.entries.at(-1)?.record.cell.requestOnly === true
                        && entryIndex === row.entries.length - 1,
                    }),
                  ),
                ),
                ...(virtualizationEnabled && virtualBottom > 0
                  ? [
                    h.tr
                      .class(css.virtualSpacer)
                      .attr('data-virtual-spacer', 'bottom')
                      .attr('aria-hidden', 'true')
                      .children(
                        h.td
                          .attr('colSpan', '2')
                          .style({ '--trajectory-virtual-spacer-height': `${virtualBottom}px` }),
                      ),
                  ]
                  : []),
              ),
            ),
        ),
      selectedRecord === undefined
        ? undefined
        : detailsPanel(h, {
          record: selectedRecord,
          allRecords,
          sessionRequestNumbers,
          activeTab: model.activeTab,
          wrap: model.wrap === true,
          showJson: model.showJson === true,
          thinkingOpen: model.thinkingOpen !== false,
          stringWrapping: p.stringWrapping as {
            readonly label: string
            readonly getDefault: () => boolean
            readonly setDefault: (value: boolean) => void
          } | undefined,
          t,
        }),
    )
  },
})

/** Rendered window entry pairing a virtual row with its ledger index. */
interface WindowRow {
  readonly row: TrajectoryVirtualRow<TableRecord>
  readonly index: number
}

/** Slice the ledger window back into rendered rows. */
function windowRange(
  rows: readonly TrajectoryVirtualRow<TableRecord>[],
  window: LedgerWindow,
): readonly WindowRow[] {
  const out: WindowRow[] = []
  for (let index = window.startIndex; index <= window.endIndex; index++) {
    const row = rows[index]
    if (row !== undefined) out.push({ row, index })
  }
  return out
}

/** Apply a streaming override when one exists for the cell index. */
function streamed(
  record: TableRecord,
  streamingByIndex: ReadonlyMap<number, TrajectoryCellLike>,
): TableRecord {
  const cell = streamingByIndex.get(record.cell.index)
  return cell === undefined ? record : { ...record, cell }
}

/**
 * Arguments shared by every rendered row, computed once per view pass.
 */
interface RowArgs {
  record: TableRecord
  position: number
  terminalRequestBoundary: boolean
  virtualWindow: boolean
  records: readonly TableRecord[]
  allRecords: readonly TableRecord[]
  requestBoundaries: ReadonlyMap<string, number>
  requestNumbers: ReadonlyMap<string, number>
  requestBoundaryRuns: ReadonlyMap<number, number>
  requestGroups: ReadonlySet<string>
  sessionRequestNumbers: readonly RequestNumberLike[] | undefined
  collapsedTurns: ReadonlySet<number>
  timelineFocusIndexes: ReadonlySet<number> | null
  historyRowOffset: number
  selected: number | null
  activeTurn: number | null
  activeSection: number
  t: TranslateNS<typeof NS>
  toggleTurn: ((turn: number) => void) | undefined
  toggleAssistant: ((id: string) => void) | undefined
  toggleTool: ((id: string) => void) | undefined
}


/** One inspector tab. */
interface DetailTabItem {
  readonly id: string
  readonly labelKey: TrajectoryKey
}

const SYSTEM_PROMPT_TABS: readonly DetailTabItem[] = [
  { id: 'system-prompt', labelKey: 'tab.systemPrompt' },
  { id: 'tools', labelKey: 'tab.tools' },
]
const SYSTEM_UPDATE_TABS: readonly DetailTabItem[] = [
  { id: 'diff', labelKey: 'tab.diff' },
  ...SYSTEM_PROMPT_TABS,
]

/** Tabs the details panel offers for one record. */
function detailTabs(record: TableRecord): readonly DetailTabItem[] {
  if (record.cell.kind === 'system') {
    if (record.cell.promptDetail === undefined && record.cell.systemPromptDetail !== undefined) {
      return SYSTEM_PROMPT_TABS.filter(tab => tab.id === 'system-prompt')
    }
    return record.cell.previousPromptDetail === undefined ? SYSTEM_PROMPT_TABS : SYSTEM_UPDATE_TABS
  }
  if (record.cell.kind === 'compacted') {
    return [
      { id: 'overview', labelKey: 'tab.summary' },
      { id: 'raw', labelKey: 'tab.rawOutput' },
    ]
  }
  if (record.cell.kind === 'user' || record.cell.kind === 'context' || record.cell.kind === 'message') {
    return [
      { id: 'overview', labelKey: 'tab.summary' },
      { id: 'rendered', labelKey: 'tab.preview' },
      { id: 'raw', labelKey: 'tab.raw' },
      ...(record.cell.messageSource === undefined ? [] : [{ id: 'source', labelKey: 'tab.source' } as const]),
    ]
  }
  const program = codeProgram(record.cell)
  const inputLabelKey = program === undefined ? 'tab.payload' : 'code.source'
  return [
    { id: 'overview', labelKey: 'tab.summary' },
    ...(record.cell.inputDetail === undefined
      ? []
      : [{ id: 'input', labelKey: inputLabelKey } as const]),
    ...(record.cell.outputDetail !== undefined || program !== undefined
      ? [{ id: 'output', labelKey: 'tab.result' } as const]
      : []),
    { id: 'schema', labelKey: 'tab.schema' },
    { id: 'timing', labelKey: 'tab.timing' },
  ]
}

/** A complete JSON record, or undefined for text the tree cannot represent. */
function recordedJson(text: string | undefined): object | unknown[] | undefined {
  if (text === undefined || text.trim() === '') return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null ? parsed : undefined
  } catch {
    return undefined
  }
}

function assistantTimingFacts(metrics: AssistantMetricDetail | undefined): {
  readonly totalMs?: number
  readonly ttftMs?: number
  readonly throughput?: number
} {
  if (metrics === undefined || !metrics.timingRecorded) return {}
  const { stepStartTime: start, firstTokenTime: first, completedTime: completed, outputTokens } = metrics
  if (typeof start !== 'number' || typeof first !== 'number' || typeof completed !== 'number') return {}
  const totalMs = Math.max(0, completed - start)
  const decodeMs = Math.max(0, completed - first)
  return {
    totalMs,
    ttftMs: Math.max(0, first - start),
    ...(outputTokens === null || decodeMs <= 0 ? {} : { throughput: outputTokens / (decodeMs / 1_000) }),
  }
}

function requestInfoOf(record: TableRecord,
  sessionRequestNumbers: readonly RequestNumberLike[] | undefined): RequestNumberLike | undefined {
  return sessionRequestNumbers?.find(candidate =>
    candidate.turn === record.turn && candidate.group === record.group)
}

/**
 * Build the details inspector for one selected record.
 * @param h - the table's HTML helper.
 * @param args - selected record, model view state, and callbacks.
 * @returns the inspector panel.
 */
function detailsPanel(h: TableViewHelper, args: {
  readonly record: TableRecord
  readonly allRecords: readonly TableRecord[]
  readonly sessionRequestNumbers: readonly RequestNumberLike[] | undefined
  readonly activeTab: string | undefined
  readonly wrap: boolean
  readonly showJson: boolean
  readonly thinkingOpen: boolean
  readonly stringWrapping: {
    readonly label: string
    readonly getDefault: () => boolean
    readonly setDefault: (value: boolean) => void
  } | undefined
  readonly t: TranslateNS<typeof NS>
}): View.Input<TrajectoryTableMessage> {
  const { record, t } = args
  const cell = record.cell
  const tabs = detailTabs(record)
  const active = args.activeTab !== undefined && tabs.some(tab => tab.id === args.activeTab)
    ? args.activeTab
    : tabs[0]?.id ?? 'overview'
  const request = requestInfoOf(record, args.sessionRequestNumbers)
  const program = codeProgram(cell)
  const markdownLabels = { code: { copyLabel: t('copy'), copiedLabel: t('copied') }, footnotes: t('markdown.footnotes') }
  const jsonLabels = {
    copyValue: t('copy.value'), copyJson: t('copy.json'), copyPath: t('copy.path'),
    copyPrettyJson: t('copy.prettyJson'), copyCompactJson: t('copy.compactJson'),
    copied: t('copied'), copyFailed: t('copy.failed'), collapseNode: t('collapse'), expandNode: t('expand'),
    copyButtonTitle: (action: string) => t('copy.optionsHint', { action }),
  }
  const copyButton = (text: string, label: string) => ClipboardCopy(h, {
    key: label,
    props: { text },
    view: ({ copied, trigger }) => trigger(
      h.button
        .class(css.detailCopy)
        .attr('type', 'button')
        .attr('aria-label', copied ? t('copied') : label)
        .children(copied ? t('copied') : label),
    ),
  })
  const codePanel = (withJsonToggle: boolean) => {
    const wrapPressed = args.wrap ? 'true' : 'false'
    const jsonPressed = args.showJson ? 'true' : 'false'
    const copySource = program === undefined
      ? undefined
      : h.span.key('copy-source').style({ display: 'contents' }).children(copyButton(program.source, t('code.copySource')))
    const copyJson = program === undefined || !args.showJson
      ? undefined
      : h.span.key('copy-json').style({ display: 'contents' }).children(copyButton(program.rawInput, t('copy.json')))
    const toolbar = withJsonToggle
      ? h.div.class(css.programToolbar).children(
        h.button
          .class(css.wrapToggle)
          .attr('type', 'button')
          .attr('aria-pressed', wrapPressed)
          .attr('aria-label', t('record.wrapLines'))
          .on('click', (): TrajectoryTableMessage => {
            args.stringWrapping?.setDefault(!args.wrap)
            return { _tag: 'Wrap', wrap: !args.wrap }
          })
          .children(t('record.wrapLines')),
        h.button
          .class(css.programToggle)
          .attr('type', 'button')
          .attr('aria-label', t('code.originalJson'))
          .attr('aria-pressed', jsonPressed)
          .on('click', (): TrajectoryTableMessage => ({ _tag: 'ShowJson', shown: !args.showJson }))
          .children(t('code.originalJson')),
        copySource,
        copyJson,
      )
      : undefined
    const content = (() => {
      if (withJsonToggle && args.showJson && program !== undefined) {
        return JsonTree(h, {
          props: {
            data: program.arguments,
            label: t('record.parametersJson'),
            labels: jsonLabels,
            stringWrapping: args.stringWrapping,
            copyable: true,
            expandTopLevel: true,
          },
        })
      }
      if (program !== undefined) {
        return h.div.attr('data-line-numbers', '').children(h.pre.class(css.programSource).children(program.source.trimEnd()))
      }
      return h.pre.class(css.detailPre).children(cell.inputDetail ?? '')
    })()
    return h.div.class(css.programContent).children(toolbar, content)
  }
  const metrics = assistantTimingFacts(cell.assistantMetrics)
  const durationMs = cell.timeSeconds === null ? null : cell.timeSeconds * 1_000
  const timing = h.dl.class(css.overview).children(
    h.div.children(h.dt.children(t('timing.duration')), h.dd.children(formatDurationMillis(durationMs, t))),
    metrics.totalMs === undefined
      ? undefined
      : h.div.children(h.dt.children(t('timing.totalDuration')), h.dd.children(formatDurationMillis(metrics.totalMs, t))),
    metrics.ttftMs === undefined
      ? undefined
      : h.div.children(h.dt.children(t('timing.ttft')), h.dd.children(formatDurationMillis(metrics.ttftMs, t))),
    metrics.throughput === undefined
      ? undefined
      : h.div.children(
        h.dt.children(t('timing.throughput')),
        h.dd.children(t('unit.tokensPerSecond', { value: metrics.throughput.toFixed(1) })),
      ),
  )
  const tokenRows = (() => {
    if (cell.kind !== 'message') return undefined
    return h.div.children(
      cell.input !== undefined ? h.div.children(h.dt.children(t('column.input')), h.dd.children(t('unit.tokens', { value: cell.input }))) : undefined,
      cell.output !== undefined ? h.div.children(h.dt.children(t('column.output')), h.dd.children(t('unit.tokens', { value: cell.output }))) : undefined,
      cell.think !== undefined ? h.div.children(h.dt.children(t('usage.reasoning')), h.dd.children(t('unit.tokens', { value: cell.think }))) : undefined,
      cell.output !== undefined ? h.div.children(h.dt.children(t('usage.content')), h.dd.children(t('unit.tokens', { value: cell.output }))) : undefined,
    )
  })()
  const cardDescription = program?.description
  const summaryOutput = cell.isError === true ? undefined : recordedJson(cell.outputDetail)
  const summaryInput = recordedJson(cell.inputDetail)
  const summaryStatus = (() => {
    if (cell.isError === true) return t('status.failed')
    if (cell.timeSeconds === null && cell.kind === 'tool') return t('code.running')
    return t('status.completed')
  })()
  const summaryWrapPressed = args.wrap ? 'true' : 'false'
  const sourcePanel = (() => {
    if (program !== undefined) {
      return h.div.attr('data-line-numbers', '').children(
        h.pre.class(css.programSource).children(program.source.trimEnd()),
        h.div.class(css.programToolbar).children(
          h.button
            .class(css.wrapToggle)
            .attr('type', 'button')
            .attr('aria-pressed', summaryWrapPressed)
            .attr('aria-label', t('record.wrapLines'))
            .on('click', (): TrajectoryTableMessage => {
              args.stringWrapping?.setDefault(!args.wrap)
              return { _tag: 'Wrap', wrap: !args.wrap }
            })
            .children(t('record.wrapLines')),
          copyButton(program.source, t('code.copySource')),
        ),
      )
    }
    if (summaryInput === undefined) return undefined
    return h.div.class(css.summaryScrollRegion).attr('data-summary-scroll-region', '').children(
      JsonTree(h, {
        props: {
          data: summaryInput, label: t('record.payloadJson'), labels: jsonLabels,
          stringWrapping: args.stringWrapping, copyable: true, expandTopLevel: true,
        },
      }),
    )
  })()
  const outputContent = summaryOutput === undefined
    ? h.pre.class(css.detailPre).children(cell.outputDetail)
    : JsonTree(h, {
      props: {
        data: summaryOutput, label: t('record.resultJson'), labels: jsonLabels,
        stringWrapping: args.stringWrapping, copyable: true,
      },
    })
  const summary = h.div.class(css.detailBody, css.detailBodySummary).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
    h.dl.class(css.overview, css.summaryScrollRegion).attr('data-summary-scroll-region', '').children(
      h.div.children(h.dt.children(t('details.status')), h.dd.class(cell.isError ? css.error : '').children(
        summaryStatus,
      )),
      request?.startedAt === undefined
        ? undefined
        : h.div.children(h.dt.children(t('details.provider')), h.dd.children(request.provider ?? '—')),
      sourcePanel,
      cell.timeSeconds === null ? undefined : h.div.children(h.dt.children(t('timing.duration')), h.dd.children(formatDurationMillis(durationMs, t))),
      tokenRows,
      cell.outputDetail !== undefined
        ? h.div.class(css.summaryScrollRegion).attr('data-summary-scroll-region', '').children(
          outputContent,
          copyButton(cell.outputDetail, t('code.copyOutput')),
        )
        : undefined,
    ),
    cardDescription === undefined ? undefined : h.p.class(css.programDescription).children(cardDescription),
    h.button
      .class(css.overviewSectionOpen)
      .attr('type', 'button')
      .attr('aria-label', t('timing.request'))
      .on('click', (): TrajectoryTableMessage => ({ _tag: 'Tab', tab: 'timing' }))
      .children(t('timing.request')),
    h.div.class(css.summaryScrollRegion).attr('data-summary-scroll-region', '').children(
      h.button
        .class(css.thinkingToggle)
        .attr('type', 'button')
        .attr('aria-label', t('record.thinking'))
        .attr('aria-expanded', args.thinkingOpen ? 'true' : 'false')
        .on('click', (): TrajectoryTableMessage => ({ _tag: 'Thinking', open: !args.thinkingOpen }))
        .children(t('record.thinking')),
      args.thinkingOpen && cell.thinkingDetail !== undefined
        ? MarkdownText(h, { props: { text: cell.thinkingDetail, labels: markdownLabels, variant: 'compact' } })
        : undefined,
    ),
  )
  const preview = h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
    h.button
      .class(css.thinkingToggle)
      .attr('type', 'button')
      .attr('aria-label', t('record.thinking'))
      .attr('aria-expanded', args.thinkingOpen ? 'true' : 'false')
      .on('click', (): TrajectoryTableMessage => ({ _tag: 'Thinking', open: !args.thinkingOpen }))
      .children(t('record.thinking')),
    args.thinkingOpen && cell.thinkingDetail !== undefined
      ? MarkdownText(h, { props: { text: cell.thinkingDetail, labels: markdownLabels, variant: 'compact' } })
      : undefined,
    cell.outputDetail === undefined
      ? undefined
      : MarkdownText(h, { props: { text: cell.outputDetail, labels: markdownLabels } }),
  )
  const resultPanel = h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
    cell.outputDetail === undefined
      ? h.pre.class(css.detailPre).children(t('code.running'))
      : (() => {
        const json = cell.isError === true ? undefined : recordedJson(cell.outputDetail)
        if (json !== undefined) {
          return JsonTree(h, { props: { data: json, label: t('record.resultJson'), labels: jsonLabels, stringWrapping: args.stringWrapping, copyable: true } })
        }
        return h.div.children(
          h.pre.class(css.detailPre).children(cell.outputDetail),
          copyButton(cell.outputDetail, t('code.copyOutput')),
        )
      })(),
  )
  const schemaPanel = h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
    h.pre.class(css.detailPre).children(cell.schemaDetail ?? ''),
  )
  const timingPanel = h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(timing)
  const tabBodies: Record<string, View.Input<TrajectoryTableMessage>> = {
    overview: summary,
    rendered: preview,
    raw: h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
      cell.kind === 'system'
        ? MarkdownText(h, { props: { text: cell.systemPromptDetail ?? cell.inputDetail ?? '', labels: markdownLabels } })
        : h.pre.class(css.detailPre).children(cell.inputDetail ?? cell.outputDetail ?? ''),
    ),
    source: h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
      h.pre.class(css.detailPre).children(JSON.stringify(cell.messageSource ?? null, null, 2)),
    ),
    input: h.div.class(css.detailBody, css.detailBodyProgram).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
      program !== undefined
        ? codePanel(true)
        : (() => {
          const payload = recordedJson(cell.inputDetail ?? '')
          return payload === undefined
            ? h.pre.class(css.detailPre).children(cell.inputDetail ?? '')
            : JsonTree(h, { props: { data: payload, label: t('record.payloadJson'), labels: jsonLabels, stringWrapping: args.stringWrapping, copyable: true, expandTopLevel: true } })
        })(),
    ),
    output: resultPanel,
    schema: schemaPanel,
    timing: timingPanel,
    'system-prompt': h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
      MarkdownText(h, { props: { text: cell.systemPromptDetail ?? '', labels: markdownLabels } }),
    ),
    tools: h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
      h.pre.class(css.detailPre).children(JSON.stringify(cell.sourceBlocks ?? [], null, 2)),
    ),
    diff: h.div.class(css.detailBody).attr('role', 'tabpanel').attr('id', 'trajectory-detail-panel').children(
      h.pre.class(css.detailPre).children(JSON.stringify(cell.previousPromptDetail ?? {}, null, 2)),
    ),
  }
  return h.div.class(css.details).children(
    h.div.class(css.detailsHeader).children(
      h.div.class(css.detailsTitle).children(
        h.span.class(css.detailsKind).children(t(KIND_LABEL_KEY[cell.kind])),
        cell.toolName === undefined ? undefined : h.span.class(css.detailsTool).children(cell.toolName),
      ),
      h.button
        .class(css.detailsClose)
        .attr('type', 'button')
        .attr('aria-label', t('details.close'))
        .on('click', (): TrajectoryTableMessage => ({ _tag: 'ClearSelection' }))
        .children(h.span.attr('aria-hidden', 'true').children('×')),
    ),
    h.div.class(css.detailTabs).attr('role', 'tablist').attr('aria-label', t('details.event')).children(
      tabs.map(tab => h.button
        .key(tab.id)
        .class(css.detailTab, active === tab.id && css.detailTabActive)
        .attr('type', 'button')
        .attr('role', 'tab')
        .attr('aria-selected', active === tab.id ? 'true' : 'false')
        .attr('aria-controls', 'trajectory-detail-panel')
        .on('click', (): TrajectoryTableMessage => ({ _tag: 'Tab', tab: tab.id }))
        .children(t(tab.labelKey))),
    ),
    tabBodies[active] ?? summary,
  )
}

/**
 * Build one `<tr>` with the React twin's attributes, event cell, and content cell.
 * Local to the view so `h` stays bound; helpers below are pure derivations.
 */
function recordRow(h: TableViewHelper, args: RowArgs): View.Input<TrajectoryTableMessage> {
  const record = args.record
  const cell = record.cell
  const summaryKind = record.collapsedSummaryKind
  const isCollapsedSummary = summaryKind !== undefined
  const isRequestOnly = cell.requestOnly === true
  const key = requestKey(record.turn, record.group)
  const request = args.requestBoundaries.get(key) === cell.index
    && !isCollapsedSummary
    && (record.turn === null || !args.collapsedTurns.has(record.turn))
    ? args.requestNumbers.get(key)
    : undefined
  const requestInfo = request === undefined
    ? undefined
    : args.sessionRequestNumbers?.find(candidate => candidate.number === request)
  const requestStatus = requestInfo?.status ?? (cell.isError === true ? 'error' : undefined)
  const requestRunIndex = args.requestBoundaryRuns.get(cell.index) ?? 0
  const requestLabelKey = requestInfo?.purpose === 'compaction' ? 'request.labelCompaction' : 'request.label'
  const requestLabel = request === undefined
    ? undefined
    : args.t(requestLabelKey, { request })
  const displayText = recordDisplayText(cell, args.t)
  const resultText = recordResultText(cell)
  const toolCallOnly = isToolCallOnly(cell, args.t)
  const toolCallText = toolCallTextParts(cell, displayText)
  let listDisplayText: string
  if (toolCallOnly) listDisplayText = args.t('record.toolCallOnly')
  else if (toolCallText === undefined) listDisplayText = displayText
  else listDisplayText = [toolCallText.name, toolCallText.args].filter(Boolean).join(' ')
  const state = stateOf(record)
  const rowKey = trajectoryVirtualRecordKey(record)
  const selectedCell = args.selected === cell.index && !isCollapsedSummary && !isRequestOnly
  let timelineFocus: 'inside' | 'outside' | undefined
  if (!isCollapsedSummary && args.timelineFocusIndexes !== null) {
    timelineFocus = args.timelineFocusIndexes.has(cell.index) ? 'inside' : 'outside'
  }
  const selectAction = { _tag: 'Select', index: cell.index } as const
  // React keeps context rows carrying exactly one tool-addition/tool-removal
  // block non-interactive: they display a notice, not a selectable record.
  const singleToolNotice = cell.kind === 'context'
    && cell.sourceBlocks !== undefined
    && cell.sourceBlocks.length === 1
    && (cell.sourceBlocks[0]?.type === 'tool-addition' || cell.sourceBlocks[0]?.type === 'tool-removal')
  const interactive = !isRequestOnly && !singleToolNotice
  const interactiveAction = isCollapsedSummary ? expandAction(summaryKind, record) : selectAction
  const clickAction = interactive ? interactiveAction : undefined
  const rowAriaLabel = (() => {
    if (isCollapsedSummary) {
      return args.t('request.collapsedSummary', {
        kind: args.t(COLLAPSED_SUMMARY_LABEL_KEY[summaryKind]),
        summary: record.collapsedSummary,
      })
    }
    if (isRequestOnly) return args.t('request.rowAriaCompaction', { request: request ?? '' })
    const prefix = request === undefined ? '' : args.t('request.rowPrefix', { request })
    return args.t('request.rowAria', {
      request: prefix,
      kind: args.t(KIND_LABEL_KEY[cell.kind]),
      content: listDisplayText || args.t('request.noContent'),
    })
  })()
  const keyMessage = (payload: { key: string }) => {
    if (!interactive || (payload.key !== 'Enter' && payload.key !== ' ')) return undefined
    return isCollapsedSummary ? expandAction(summaryKind, record) : selectAction
  }

  return h.tr
    .key(rowKey)
    .class('')
    .attr('tabindex', interactive ? '0' : '-1')
    .attr('aria-rowindex', `${args.position + 1 + args.historyRowOffset}`)
    .attr('aria-label', rowAriaLabel)
    .attr('aria-selected', `${selectedCell}`)
    .attr('data-kind', cell.kind)
    .attr('data-trajectory-row-key', rowKey)
    .attr('data-virtual-position', args.virtualWindow ? `${args.position}` : undefined)
    .attr('data-record-index', !isCollapsedSummary && !isRequestOnly ? `${cell.index}` : undefined)
    .attr('data-request-only', isRequestOnly ? 'true' : undefined)
    .attr('data-terminal-request-boundary', args.terminalRequestBoundary ? 'true' : undefined)
    .attr('data-group-start', record.groupStart ? 'true' : undefined)
    .attr('data-turn-start', record.turnStart ? 'true' : undefined)
    .attr('data-error', cell.isError === true ? 'true' : undefined)
    .attr('data-running', state === 'running' ? 'true' : undefined)
    .attr('data-turn-end', record.turnEnd ? 'true' : undefined)
    .attr('data-collapsed-summary', summaryKind)
    .attr('data-selected', selectedCell ? 'true' : undefined)
    .attr('data-timeline-focus', timelineFocus)
    .on('click', () => clickAction)
    .on('dblclick', () => dblclickAction(args, record))
    .on('keydown', keyMessage, { preventDefault: true })
    .children(
      eventCell(h, args, { request, requestInfo, requestStatus, requestRunIndex, requestLabel, isCollapsedSummary, isRequestOnly }),
      contentCell(h, args, { isCollapsedSummary, isRequestOnly, displayText, resultText, toolCallOnly, toolCallText, listDisplayText }),
    )
}

/** Event cell: boundary button, rails, turn label, and the kind tag. */
function eventCell(
  h: TableViewHelper,
  args: RowArgs,
  derived: {
    request: number | undefined
    requestInfo: RequestNumberLike | undefined
    requestStatus: 'complete' | 'running' | 'error' | undefined
    requestRunIndex: number
    requestLabel: string | undefined
    isCollapsedSummary: boolean
    isRequestOnly: boolean
  },
): View.Input<TrajectoryTableMessage> {
  const cell = args.record.cell
  const requestSelected = derived.requestInfo !== undefined
  const sectionActive = args.record.turn === null
    ? args.activeSection === args.record.section
    : args.activeTurn === args.record.turn
  const isInitialSystem = cell.kind === 'system' && cell.index === args.allRecords[0]?.cell.index
  const turnLabel = (() => {
    if (args.record.turn === null) return sectionLabel(args.record.turn, args.t)
    return [
      h.span.class(css.turnLabelFull).children(sectionLabel(args.record.turn, args.t)),
      h.span.class(css.turnLabelCompact).children(`#${args.record.turn}`),
    ]
  })()
  const turnLabelClass = sectionActive ? css.turnLabelActive : css.turnLabel
  return h.td.class(css.event).children(
    derived.request === undefined
      ? undefined
      : h.button
        .class(css.requestBoundaryControl)
        .attr('type', 'button')
        .attr('aria-label', derived.requestLabel)
        .attr('aria-pressed', `${requestSelected}`)
        .attr('data-label', derived.requestLabel)
        .attr('data-request-run-index', `${derived.requestRunIndex}`)
        .attr('data-request-status', derived.requestStatus)
        .style({ '--request-boundary-offset': `${derived.requestRunIndex * 8}px` })
        .on('click', () => ({ _tag: 'Select', index: cell.index }) as TrajectoryTableMessage),
    args.record.turn !== null && args.activeTurn === args.record.turn && !isInitialSystem
      ? h.span.class(css.turnRail).attr('aria-hidden', 'true')
      : undefined,
    !isInitialSystem && !derived.isCollapsedSummary && args.selected === cell.index
      ? h.span.class(css.selectionRail).attr('aria-hidden', 'true')
      : undefined,
    !derived.isCollapsedSummary && !derived.isRequestOnly && args.record.turnStart
      ? h.span
        .class(turnLabelClass)
        .attr('aria-label', sectionLabel(args.record.turn, args.t))
        .children(turnLabel)
      : undefined,
    h.div.class(css.eventInner).children(
      !derived.isCollapsedSummary && !derived.isRequestOnly
        ? h.span.class(css.kindSlot).children(
          h.span
            .class(kindClass(cell.kind))
            .attr('data-role-kind', cell.kind)
            .children(
              h.span.class(css.kindTagIcon).attr('aria-hidden', 'true').children(kindIcon(h, cell.kind)),
              h.span.class(css.kindTagLabel).children(args.t(KIND_LABEL_KEY[cell.kind])),
            ),
        )
        : undefined,
    ),
  )
}

/** Content cell: collapsed summary or display text with the inline result. */
function contentCell(
  h: TableViewHelper,
  args: RowArgs,
  derived: {
    isCollapsedSummary: boolean
    isRequestOnly: boolean
    displayText: string
    resultText: string | undefined
    toolCallOnly: boolean
    toolCallText: ToolCallTextParts | undefined
    listDisplayText: string
  },
): View.Input<TrajectoryTableMessage> | undefined {
  if (derived.isRequestOnly) return undefined
  const cell = args.record.cell
  if (derived.isCollapsedSummary) {
    const summary = args.record.collapsedSummary ?? ''
    return h.td.class(css.content).children(
      h.span.class(css.collapsedTurnContent).attr('title', summary).children(
        h.span.class(css.collapsedTurnEllipsis).children('…'),
        h.span.class(css.collapsedTurnText).children(summary),
      ),
    )
  }
  const listText = recordListText(h, args.t, derived)
  const title = derived.resultText === undefined
    ? derived.listDisplayText
    : `${derived.listDisplayText} → ${derived.resultText}`
  const inlineResultClass = cell.isError === true ? `${css.inlineResult} ${css.error}` : css.inlineResult
  const noOutputTextClass = cell.result === args.t('record.noOutput') ? css.noOutputText : css.inlineResultText
  return h.td.class(css.content).children(
    h.span
      .class(derived.resultText === undefined ? css.contentText : css.resultPreview)
      .attr('title', title)
      .children(
        derived.resultText === undefined ? listText : h.span.class(css.resultRequest).children(listText),
        derived.resultText === undefined
          ? undefined
          : h.span
            .class(inlineResultClass)
            .children(
              h.span.class(css.arrow).children('→'),
              h.span
                .class(noOutputTextClass)
                .children(derived.resultText),
            ),
      ),
  )
}

/** Kind-tag element list mirroring React's `RecordListText`. */
function recordListText(
  h: TableViewHelper,
  t: TranslateNS<typeof NS>,
  derived: {
    toolCallOnly: boolean
    toolCallText: ToolCallTextParts | undefined
    displayText: string
  },
): unknown {
  if (derived.toolCallOnly) return t('record.toolCallOnly')
  if (derived.toolCallText === undefined) return derived.displayText || '—'
  const programBadge = derived.toolCallText.program ? programIcon(h) : undefined
  const argsClass = derived.toolCallText.program ? css.programSummary : css.toolCallPayload
  return h.span.class(css.toolCallNameTypeface).children(
    programBadge,
    derived.toolCallText.name || '—',
    derived.toolCallText.args === undefined
      ? undefined
      : h.span
        .class(argsClass)
        .children(derived.toolCallText.args),
  )
}

/** `stateOf` parity with the React component. */
function stateOf(record: TableRecord): 'complete' | 'running' | 'error' {
  if (record.cell.isError) return 'error'
  if (record.cell.kind === 'compacted' && record.cell.timeSeconds === null) return 'running'
  if (record.cell.assistantMetrics?.completedTime === null) return 'running'
  if ((record.cell.kind === 'tool' || record.cell.kind === 'subtool') && record.cell.outputDetail === undefined) {
    return 'running'
  }
  return 'complete'
}

/** `requestKey` parity: turn and group joined with a NUL separator. */
function requestKey(turn: number | null, group: string): string {
  return `${turn}\u0000${group}`
}

/** `sectionLabel` parity. */
function sectionLabel(turn: number | null, t: TranslateNS<typeof NS>): string {
  return turn === null ? t('section.betweenTurns') : t('turn.label', { turn })
}

/** `flattenRecords` parity: cells to table records with section/group flags. */
function flattenRecords(turns: readonly TurnLike[]): TableRecord[] {
  return turns.flatMap((turn, section) => {
    let firstInSection = true
    const records = turn.groups.flatMap((group) => {
      return group.cells.map((cell, index) => {
        const turnStart = firstInSection
          && cell.requestOnly !== true
          && cell.kind !== 'system'
          && (cell.kind !== 'compacted' || turn.turn === null)
        if (turnStart) firstInSection = false
        return {
          turn: turn.turn,
          section,
          group: group.title,
          groupStart: index === 0,
          turnStart,
          cell,
          turnEnd: false,
        }
      })
    })
    const last = records.at(-1)
    if (last !== undefined) last.turnEnd = true
    return records
  })
}

/** `filterRecords` parity: search-match subset with recomputed boundary flags. */
function filterRecords(
  records: readonly TableRecord[],
  matches: ReadonlySet<number>,
): TableRecord[] {
  const filtered = records
    .filter(record => record.cell.requestOnly !== true && matches.has(record.cell.index))
    .map(record => ({ ...record, groupStart: false, turnStart: false, turnEnd: false }))
  const startedSections = new Set<number>()
  for (const [index, record] of filtered.entries()) {
    const previous = filtered[index - 1]
    const next = filtered[index + 1]
    record.groupStart = previous === undefined
      || previous.section !== record.section
      || previous.group !== record.group
    record.turnStart = !startedSections.has(record.section)
      && record.cell.kind !== 'system'
      && (record.cell.kind !== 'compacted' || record.turn === null)
    if (record.turnStart) startedSections.add(record.section)
    record.turnEnd = next === undefined || next.section !== record.section
  }
  return filtered
}

/** `indexRequestBoundaries` parity. */
function indexRequestBoundaries(
  records: readonly TableRecord[],
  requestGroups: ReadonlySet<string>,
): ReadonlyMap<string, number> {
  const boundaries = new Map<string, number>()
  for (const record of records) {
    const key = requestKey(record.turn, record.group)
    if (!requestGroups.has(key)) continue
    if (boundaries.has(key)) continue
    if (record.cell.kind === 'user' || record.cell.kind === 'context' || record.cell.kind === 'system') continue
    boundaries.set(key, record.cell.index)
  }
  return boundaries
}

/** `indexRequestNumbers` parity. */
function indexRequestNumbers(
  sessionNumbers: readonly RequestNumberLike[] | undefined,
): ReadonlyMap<string, number> {
  const numbers = new Map<string, number>()
  for (const request of sessionNumbers ?? []) {
    numbers.set(requestKey(request.turn, request.group), request.number)
  }
  return numbers
}

/** `indexRequestBoundaryRuns` parity. */
function indexRequestBoundaryRuns(
  records: readonly TableRecord[],
  requestGroups: ReadonlySet<string>,
): ReadonlyMap<number, number> {
  const indexes = new Map<number, number>()
  let runLength = 0
  for (const record of records) {
    if (record.cell.requestOnly === true) {
      indexes.set(record.cell.index, runLength++)
      continue
    }
    if (
      runLength > 0
      && record.groupStart
      && requestGroups.has(requestKey(record.turn, record.group))
    ) {
      indexes.set(record.cell.index, runLength)
    }
    runLength = 0
  }
  return indexes
}

/** `summarizeTurn` parity. */
function summarizeTurn(
  records: readonly TableRecord[],
  requestGroups: ReadonlySet<string>,
  t: TranslateNS<typeof NS>,
): string {
  const steps = new Set(
    records.map(record => requestKey(record.turn, record.group)).filter(key => requestGroups.has(key)),
  ).size
  const toolCalls = records.filter(record => record.cell.kind === 'tool' || record.cell.kind === 'subtool').length
  return [
    t(steps === 1 ? 'summary.steps.one' : 'summary.steps.other', { count: steps }),
    t(toolCalls === 1 ? 'summary.toolCalls.one' : 'summary.toolCalls.other', { count: toolCalls }),
  ].join(' · ')
}

/** `summarizeCalls` parity. */
function summarizeCalls(records: readonly TableRecord[], t: TranslateNS<typeof NS>): string {
  const names = [...new Set(records.map((record) => {
    const separator = record.cell.text.indexOf(' · ')
    return separator === -1 ? record.cell.text : record.cell.text.slice(0, separator)
  }).filter(name => name !== ''))]
  const count = records.length
  const summary = t(count === 1 ? 'summary.toolCalls.one' : 'summary.toolCalls.other', { count })
  return names.length > 0 ? `${summary} · ${names.join(', ')}` : summary
}

/** `collapseTurnRecords` parity. */
function collapseTurnRecords(
  records: readonly TableRecord[],
  collapsedTurns: ReadonlySet<number>,
  requestGroups: ReadonlySet<string>,
  t: TranslateNS<typeof NS>,
): TableRecord[] {
  const recordsByTurn = new Map<number, TableRecord[]>()
  for (const record of records) {
    if (record.turn === null) continue
    const turnRecords = recordsByTurn.get(record.turn) ?? []
    turnRecords.push(record)
    recordsByTurn.set(record.turn, turnRecords)
  }
  return records.flatMap((record) => {
    if (record.turn === null || !collapsedTurns.has(record.turn)) return [record]
    if (record.cell.requestOnly === true || record.cell.kind === 'system') return [record]
    const turnRecords = recordsByTurn.get(record.turn) ?? [record]
    const contentRecords = turnRecords.filter(candidate =>
      candidate.cell.requestOnly !== true && candidate.cell.kind !== 'system')
    if (contentRecords.length <= 1) return [record]
    if (record.cell.index !== contentRecords[0]?.cell.index) return []
    return [
      { ...record, turnEnd: false },
      {
        ...record,
        groupStart: false,
        turnStart: false,
        turnEnd: true,
        collapsedSummary: summarizeTurn(contentRecords.slice(1), requestGroups, t),
        collapsedSummaryKind: 'turn' as const,
      },
    ]
  })
}

/** `collapseCallRecords` parity for assistant/tool folds. */
function collapseCallRecords(
  records: readonly TableRecord[],
  collapsedIds: ReadonlySet<string>,
  kind: 'assistant' | 'tool',
  t: TranslateNS<typeof NS>,
): TableRecord[] {
  const out: TableRecord[] = []
  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    if (record === undefined) continue
    out.push(record)
    if (
      record.collapsedSummary !== undefined
      || record.cell.kind !== (kind === 'assistant' ? 'message' : 'tool')
      || !collapsedIds.has(trajectoryRecordId(record.cell))
    ) continue
    const calls: TableRecord[] = []
    for (let j = i + 1; j < records.length; j++) {
      const candidate = records[j]
      if (
        candidate === undefined
        || candidate.collapsedSummary !== undefined
        || (candidate.cell.kind !== 'tool' && candidate.cell.kind !== 'subtool')
        || (kind === 'tool' && candidate.cell.kind !== 'subtool')
      ) break
      calls.push(candidate)
    }
    if (calls.length === 0) continue
    const last = calls.at(-1)
    out[out.length - 1] = { ...record, turnEnd: false }
    out.push({
      ...record,
      groupStart: false,
      turnStart: false,
      turnEnd: last?.turnEnd ?? false,
      collapsedSummary: summarizeCalls(calls, t),
      collapsedSummaryKind: kind,
    })
    i += calls.length
  }
  return out
}

/** Double-click fold semantics mirrored from the React row handler. */
function dblclickAction(
  args: RowArgs,
  record: TableRecord,
): TrajectoryTableMessage | undefined {
  const cell = record.cell
  if (record.collapsedSummaryKind !== undefined || cell.requestOnly === true) return undefined
  if (record.turn !== null && args.collapsedTurns.has(record.turn)) {
    return { _tag: 'ToggleTurn', turn: record.turn }
  }
  if (cell.kind === 'message') {
    const at = args.allRecords.findIndex(candidate => candidate.cell.index === cell.index)
    let toolCalls = 0
    for (let i = at + 1; i < args.allRecords.length; i++) {
      const candidate = args.allRecords[i]
      if (candidate === undefined || (candidate.cell.kind !== 'tool' && candidate.cell.kind !== 'subtool')) break
      toolCalls++
    }
    if (toolCalls > 0) {
      return { _tag: 'ToggleSummary', kind: 'assistant', id: trajectoryRecordId(cell) }
    }
  }
  if (!record.turnStart || record.turn === null) return undefined
  const turnRecords = args.allRecords.filter(candidate =>
    candidate.turn === record.turn
    && candidate.cell.requestOnly !== true
    && candidate.cell.kind !== 'system')
  if (turnRecords.length <= 1) return undefined
  return { _tag: 'ToggleTurn', turn: record.turn }
}

/** Click/keyboard expansion target for a collapsed-summary row. */
function expandAction(
  kind: 'turn' | 'assistant' | 'tool',
  record: TableRecord,
): TrajectoryTableMessage | undefined {
  if (kind === 'turn') {
    return record.turn === null ? undefined : { _tag: 'ToggleTurn', turn: record.turn }
  }
  return { _tag: 'ToggleSummary', kind, id: trajectoryRecordId(record.cell) }
}

/** `recordDisplayText` parity. */
function recordDisplayText(cell: TrajectoryCellLike, t: TranslateNS<typeof NS>): string {
  if (isToolCallOnly(cell, t)) return ''
  const program = codeProgram(cell)
  if (program !== undefined) return `${cell.toolName} · ${program.description.replace(/\s+/g, ' ')}`
  const preview = cell.previewMarkdown === undefined ? '' : trajectoryPreviewText(cell.previewMarkdown)
  if (cell.text === '') return preview
  if (preview === '') return cell.text
  return `${cell.text} · ${preview}`
}

/** `recordResultText` parity. */
function recordResultText(cell: TrajectoryCellLike): string | undefined {
  return cell.resultPreviewMarkdown === undefined
    ? cell.result
    : trajectoryPreviewText(cell.resultPreviewMarkdown)
}

/** Tool-call text split parts (`ToolCallTextParts` parity). */
interface ToolCallTextParts {
  program: boolean
  name: string
  args?: string
}

/** `toolCallTextParts` parity. */
function toolCallTextParts(cell: TrajectoryCellLike, text: string): ToolCallTextParts | undefined {
  if (cell.kind !== 'tool' && cell.kind !== 'subtool') return undefined
  const program = isProgramTool(cell.toolName)
  const separator = text.indexOf(' · ')
  if (separator === -1) return { name: text, program }
  return {
    program,
    name: text.slice(0, separator),
    args: text.slice(separator + 3),
  }
}

/** `isToolCallOnly` parity. */
function isToolCallOnly(cell: TrajectoryCellLike, t: TranslateNS<typeof NS>): boolean {
  return cell.kind === 'message'
    && !cell.outputDetail
    && !cell.thinkingDetail
    && cell.text === t('layout.toolCallOnly')
}

/** Spinner SVG matching the ui-primitives StateDot loader artwork. */
function spinner(h: TableViewHelper): View.Input<TrajectoryTableMessage> {
  return h.svg
    .class(css.spinner)
    .attr('width', '14')
    .attr('height', '14')
    .attr('viewBox', '0 0 24 24')
    .attr('aria-hidden', 'true')
    .children([
      h.g.class(css.spinnerMotion).children([
        h.circle.class(css.spinnerTrack).attr('cx', '12').attr('cy', '12').attr('r', '9.5'),
        h.circle.class(css.spinnerArc).attr('cx', '12').attr('cy', '12').attr('r', '9.5'),
      ]),
    ])
}

/** Program icon matching `IconCodeOutlineRegular`. */
function programIcon(h: TableViewHelper): unknown {
  return h.svg
    .class(css.programIcon)
    .attr('width', '12')
    .attr('height', '12')
    .attr('viewBox', '0 0 16 16')
    .attr('fill', 'none')
    .attr('stroke', 'currentColor')
    .attr('strokeWidth', '1.5')
    .attr('strokeLinecap', 'round')
    .attr('strokeLinejoin', 'round')
    .attr('data-icon', 'code-outline')
    .attr('aria-hidden', 'true')
    .children([
      h.path.attr('d', 'M5.5 5.5 3 8l2.5 2.5'),
      h.path.attr('d', 'M10.5 5.5 13 8l-2.5 2.5'),
      h.path.attr('d', 'M9.25 3.75 6.75 12.25'),
    ])
}

/** Inline kind icons matching the React `KIND_ICON` artwork. */
function kindIcon(h: TableViewHelper, kind: TrajectoryCellLike['kind']): unknown {
  if (kind === 'system') {
    return h.svg
      .attr('width', '13')
      .attr('height', '13')
      .attr('viewBox', '0 0 16 16')
      .attr('fill', 'none')
      .attr('stroke', 'currentColor')
      .attr('strokeWidth', '1.5')
      .attr('data-icon', 'settings-outline')
      .attr('aria-hidden', 'true')
      .children([h.use.attr('href', '#dsw-icon-settings-outline-regular')])
  }
  if (kind === 'user') {
    return h.svg
      .attr('width', '13')
      .attr('height', '13')
      .attr('viewBox', '0 0 16 16')
      .attr('fill', 'none')
      .attr('stroke', 'currentColor')
      .attr('strokeWidth', '1.5')
      .attr('data-icon', 'user-outline')
      .attr('aria-hidden', 'true')
      .children([h.use.attr('href', '#dsw-icon-user-outline-regular')])
  }
  if (kind === 'context') {
    return h.svg
      .attr('width', '14')
      .attr('height', '14')
      .attr('viewBox', '0 0 16 16')
      .attr('fill', 'none')
      .attr('stroke', 'currentColor')
      .attr('strokeWidth', '1.4')
      .attr('strokeLinecap', 'round')
      .attr('data-role-icon', 'information')
      .attr('aria-hidden', 'true')
      .children([
        h.circle.attr('cx', '8').attr('cy', '8').attr('r', '6.7'),
        h.circle.attr('cx', '8').attr('cy', '5.5').attr('r', '.85').attr('fill', 'currentColor').attr('stroke', 'none'),
        h.path.attr('d', 'M8 7.75v3.4').attr('strokeWidth', '1.8'),
      ])
  }
  if (kind === 'compacted') {
    return h.svg
      .attr('width', '13')
      .attr('height', '13')
      .attr('viewBox', '0 0 16 16')
      .attr('fill', 'none')
      .attr('stroke', 'currentColor')
      .attr('strokeWidth', '1.5')
      .attr('strokeLinecap', 'round')
      .attr('strokeLinejoin', 'round')
      .attr('data-role-icon', 'compacted')
      .attr('aria-hidden', 'true')
      .children([
        h.path.attr('d', 'm2.5 2.5 3.75 3.75M3 6.25h3.25V3'),
        h.path.attr('d', 'm13.5 2.5-3.75 3.75M13 6.25H9.75V3'),
        h.path.attr('d', 'm2.5 13.5 3.75-3.75M3 9.75h3.25V13'),
        h.path.attr('d', 'm13.5 13.5-3.75-3.75M13 9.75H9.75V13'),
      ])
  }
  if (kind === 'message') {
    return h.svg
      .attr('width', '13')
      .attr('height', '13')
      .attr('viewBox', '0 0 16 16')
      .attr('fill', 'currentColor')
      .attr('data-icon', 'sparkle')
      .attr('aria-hidden', 'true')
      .children([h.use.attr('href', '#dsw-icon-sparkle-regular')])
  }
  return h.svg
    .attr('width', '13')
    .attr('height', '13')
    .attr('viewBox', '0 0 16 16')
    .attr('fill', 'none')
    .attr('stroke', 'currentColor')
    .attr('strokeWidth', '1.5')
    .attr('strokeLinecap', 'round')
    .attr('strokeLinejoin', 'round')
    .attr('data-role-icon', 'wrench')
    .attr('aria-hidden', 'true')
    .children([
      h.path.attr(
        'd',
        'M14 3.3a3.8 3.8 0 0 1-4.8 4.8l-5.1 5.1a1.6 1.6 0 1 1-2.3-2.3l5.1-5.1A3.8 3.8 0 0 1 11.7 1l-2.3 2.3 2.3 2.3L14 3.3Z',
      ),
    ])
}

/** Kind-tag class mirroring the React map (default falls back to the kind name). */
function kindClass(kind: TrajectoryCellLike['kind']): string {
  switch (kind) {
    case 'system':
      return css.systemNeutral ?? ''
    case 'user':
      return css.user ?? ''
    case 'context':
      return css.contextGreen ?? ''
    case 'compacted':
      return css.compacted ?? ''
    case 'message':
      return css.assistantVioletBright ?? ''
    case 'tool':
      return css.toolAmber ?? ''
    case 'subtool':
      return css.subtoolAmber ?? ''
    default:
      throw new Error(`Unknown trajectory cell kind: ${kind satisfies never}`)
  }
}
