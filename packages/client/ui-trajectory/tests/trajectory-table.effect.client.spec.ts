// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { Effect, Exit, Schema, Scope } from 'effect'
import { BrowserHost, Html } from '@effect/ui/html'
import { TrajectoryTable } from '../src/client/TrajectoryTable.ts'
import type { TrajectoryTableMessage } from '../src/client/TrajectoryTable.ts'
import { groupTrajectoryVirtualRows } from '../src/client/trajectory-virtual-rows.ts'
import type { VirtualizableTrajectoryRecord } from '../src/client/trajectory-virtual-rows.ts'
import type { TrajectoryCellProps, TrajectorySourceBlock } from '../src/client/trajectory-record.ts'

/** Spec fixture cell: the projection fields the twin reads plus optional extras. */
type TrajectoryCellFixture = Pick<TrajectoryCellProps, 'index' | 'kind' | 'text' | 'timeSeconds'> & { sourceBlocks?: readonly TrajectorySourceBlock[] }
import { trajectoryLedger, trajectoryLedgerWindow } from '../src/client/trajectory-window.ts'
import { NS } from '../src/client/locales.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'

const labels = {
  'history.loadEarlier': 'Load earlier',
  'history.loadingEarlier': 'Loading…',
  'history.loadingEarlierAria': 'Loading earlier entries',
  'history.loadingTrajectory': 'Loading trajectory…',
  'request.collapsedSummary': 'Collapsed {kind}: {summary}',
  'request.collapsedTurn': 'turn',
  'request.collapsedAssistant': 'assistant response',
  'request.collapsedTool': 'tool calls',
  'request.label': 'Request {request}',
  'request.labelCompaction': 'Compaction {request}',
  'request.rowPrefix': 'Request {request}',
  'request.rowAria': '{request}{kind}: {content}',
  'request.rowAriaCompaction': '{request}',
  'request.noContent': 'no content',
  'kind.system': 'System',
  'kind.user': 'You',
  'kind.context': 'Context',
  'kind.compacted': 'Compacted',
  'kind.assistant': 'Assistant',
  'kind.tool': 'Tool',
  'kind.subtool': 'Nested tool',
  'record.toolCallOnly': 'Tool call only',
  'record.noOutput': 'No output',
  'section.betweenTurns': 'Between turns',
  'turn.label': 'Turn {turn}',
  'status.completed': 'Completed',
  'status.failed': 'Failed',
  'status.pending': 'Pending',
  'summary.steps.one': '{count} step',
  'summary.steps.other': '{count} steps',
  'summary.toolCalls.one': '{count} tool call',
  'summary.toolCalls.other': '{count} tool calls',
  'layout.toolCallOnly': 'Tool call only',
}

const t = ((key: keyof typeof labels, params?: Record<string, string | number | boolean>) =>
  labels[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ''))) as
  TranslateNS<typeof NS>

interface TestOverrides {
  readonly hasOlderRecords?: boolean
  readonly olderHistoryLoading?: boolean
  readonly historyLoading?: boolean
  readonly viewportHeight?: number
  readonly collapsedTurns?: ReadonlySet<number>
  readonly collapsedAssistants?: ReadonlySet<string>
  readonly collapsedTools?: ReadonlySet<string>
  readonly selectedRecordIndex?: number | null
  readonly onLoadOlder?: () => Promise<boolean>
}

function makeCell(index: number, kind: string, text: string, extra: Record<string, unknown> = {}): TrajectoryCellFixture {
  return { index, kind, text, timeSeconds: null, ...extra } as TrajectoryCellFixture
}

function makeTurns(count: number) {
  const cells = []
  for (let i = 1; i <= count; i++) {
    cells.push(makeCell(i, 'user', `User message ${i}`))
    cells.push(makeCell(i + 1, 'message', `Assistant reply ${i}`))
  }
  return [{ turn: 1, groups: [{ title: 'g1', cells }] }]
}

function makeCellRecords(cells: readonly TrajectoryCellFixture[]): VirtualizableTrajectoryRecord[] {
  return cells.map(cell => ({
    turn: 1,
    section: 0,
    group: 'g1',
    groupStart: cell === cells[0],
    turnStart: false,
    cell,
    turnEnd: false,
  }))
}

let scopes: Scope.Closeable[] = []

async function mountTable(
  turns: readonly unknown[],
  overrides: TestOverrides = {},
): Promise<{ root: Element; container: HTMLElement }> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  scopes.push(scope)
  const props = {
    turns,
    streamingCells: [],
    collapsedTurns: overrides.collapsedTurns ?? new Set<number>(),
    collapsedAssistants: overrides.collapsedAssistants ?? new Set<string>(),
    collapsedTools: overrides.collapsedTools ?? new Set<string>(),
    timelineFocusIndexes: null,
    searchMatchIndexes: null,
    requestNumbers: [],
    hasOlderRecords: overrides.hasOlderRecords ?? false,
    historyLoading: overrides.historyLoading ?? false,
    olderHistoryLoading: overrides.olderHistoryLoading ?? false,
    viewportHeight: overrides.viewportHeight ?? 600,
    onRecordSelect: undefined,
    onToggleTurn: undefined,
    onToggleAssistant: undefined,
    onToggleTool: undefined,
    onLoadOlder: overrides.onLoadOlder,
    onClearSelection: undefined,
    t,
  }
  Effect.runFork(
    Effect.provideService(
      Effect.gen(function*() {
        yield* BrowserHost.mountEffect(TrajectoryTable, props, container, {
          head: false,
          key: `test-trajectory-table-${scopes.length}`,
        })
        yield* Effect.never
      }),
      Scope.Scope,
      scope,
    ),
  )
  await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 80) })
  const root = container.firstElementChild
  if (root === null) throw new Error('mount produced no root')
  return { root, container }
}

const rowsIn = (root: Element) => [...root.querySelectorAll('tr[data-trajectory-row-key]')]
const spacerOf = (root: Element, edge: 'top' | 'bottom') =>
  root.querySelector(`tr[data-virtual-spacer='${edge}'] td`)
    ?.getAttribute('style')
    ?.replace(/\s/g, '')

beforeEach(() => {
  scopes = []
})

afterEach(() => {
  for (const scope of scopes) {
    Effect.runSync(Scope.close(scope, Exit.void))
  }
  document.body.innerHTML = ''
})

describe('TrajectoryTable windowed rendering', () => {
  it('renders every row without virtualization below the threshold', async () => {
    const turns = makeTurns(6) // 12 cells, under VIRTUALIZATION_THRESHOLD
    const { root } = await mountTable(turns)
    const rows = rowsIn(root)
    expect(rows).toHaveLength(12)
    expect(root.querySelector('[data-virtual-position]')).toBeNull()
    expect(root.querySelector("[data-virtual-spacer='top']")).toBeNull()
    expect(root.querySelector("[data-virtual-spacer='bottom']")).toBeNull()
  })

  it('mounts only the ledger window with overscan above the threshold', async () => {
    const count = 600
    const cells = Array.from({ length: count }, (_, i) =>
      makeCell(i + 1, i % 2 === 0 ? 'user' : 'message', `Cell ${i + 1}`))
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const { root } = await mountTable(turns, { viewportHeight: 600 })
    const rows = rowsIn(root)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(count)
    // Overscan is ±12 rows; the initial window at scrollTop 0 is ~20 rows.
    expect(rows.length).toBeLessThanOrEqual(20 + 24)
    const ledger = trajectoryLedger(groupTrajectoryVirtualRows(makeCellRecords(cells)))
    const windowed = trajectoryLedgerWindow(ledger, 0, 600, count)
    const expected = windowed.endIndex - windowed.startIndex + 1
    expect(rows).toHaveLength(expected)
    for (const row of rows) {
      expect(row.getAttribute('data-virtual-position')).toBeTruthy()
    }
    expect(rows[0]?.getAttribute('aria-rowindex')).toBe('1')
    expect(root.querySelector('table')?.getAttribute('aria-rowcount')).toBe(`${count}`)
  })

  it('renders exact spacer heights for the window', async () => {
    const count = 600
    const cells = Array.from({ length: count }, (_, i) =>
      makeCell(i + 1, 'user', `Cell ${i + 1}`))
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const { container } = await mountTable(turns, { viewportHeight: 600 })
    // At scrollTop 0 the top spacer is 0 (not rendered) while the bottom spacer
    // covers the overscan window's distance to the ledger tail.
    expect(container.querySelector("[data-virtual-spacer='top']")).toBeNull()
    const rows = groupTrajectoryVirtualRows(makeCellRecords(cells))
    const ledger = trajectoryLedger(rows)
    const atHead = trajectoryLedgerWindow(ledger, 0, 600, count)
    const headLastEnd = (ledger.starts[atHead.endIndex] ?? 0) + (rows[atHead.endIndex]?.height ?? 0)
    expect(spacerOf(container, 'bottom'))
      .toBe(`--trajectory-virtual-spacer-height:${Math.max(0, ledger.totalSize - headLastEnd)}px`)
    const pane = container.querySelector<HTMLElement>('[data-trajectory-scroll]')!
    const scrollTop = 9000
    pane.scrollTop = scrollTop
    pane.dispatchEvent(new Event('scroll'))
    await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 40) })
    const windowed = trajectoryLedgerWindow(ledger, scrollTop, 600, count)
    const firstStart = ledger.starts[windowed.startIndex] ?? 0
    const lastEnd = (ledger.starts[windowed.endIndex] ?? 0) + (rows[windowed.endIndex]?.height ?? 0)
    // No older-history rail in this fixture: the scroll margin is 0, so the
    // spacers span exactly the overscan shoulders of the window.
    expect(spacerOf(container, 'top'))
      .toBe(`--trajectory-virtual-spacer-height:${Math.max(0, firstStart)}px`)
    expect(spacerOf(container, 'bottom'))
      .toBe(`--trajectory-virtual-spacer-height:${Math.max(0, ledger.totalSize - lastEnd)}px`)
  })

  it('moves the window when the pane scrolls', async () => {
    const count = 600
    const cells = Array.from({ length: count }, (_, i) =>
      makeCell(i + 1, 'user', `Cell ${i + 1}`))
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const { root, container } = await mountTable(turns, { viewportHeight: 600 })
    const pane = root.querySelector<HTMLElement>('[data-trajectory-scroll]')
    expect(pane).not.toBeNull()
    const firstBefore = rowsIn(root)[0]?.getAttribute('data-virtual-position')
    expect(firstBefore).toBe('0')
    const ledger = trajectoryLedger(groupTrajectoryVirtualRows(makeCellRecords(cells)))
    const deep = trajectoryLedgerWindow(ledger, 9000, 600, count)
    pane!.scrollTop = 9000
    pane!.dispatchEvent(new Event('scroll'))
    await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 40) })
    const rowsAfter = rowsIn(root)
    const firstAfter = rowsAfter[0]?.getAttribute('data-virtual-position')
    expect(Number(firstAfter)).toBe(deep.startIndex)
    expect(Number(firstAfter)).toBeGreaterThan(0)
    // The deep window no longer contains the first record.
    expect(rowsAfter.some(row => row.getAttribute('data-record-index') === '1')).toBe(false)
    expect(container.querySelector("[data-virtual-spacer='top']")).not.toBeNull()
  })

  it('keeps row identity across window shifts', async () => {
    const count = 600
    const cells = Array.from({ length: count }, (_, i) =>
      makeCell(i + 1, 'user', `Cell ${i + 1}`))
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const { container } = await mountTable(turns, { viewportHeight: 600 })
    const before = container.querySelector("tr[data-record-index='3']")
    expect(before).not.toBeNull()
    const rowKey = before!.getAttribute('data-trajectory-row-key')!
    const pane = container.querySelector<HTMLElement>('[data-trajectory-scroll]')!
    pane.scrollTop = 9000
    pane.dispatchEvent(new Event('scroll'))
    await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 40) })
    // The shifted window no longer contains the row: same key must be absent,
    // proving the window moved instead of re-rendering everything.
    expect(container.querySelector(`tr[data-trajectory-row-key='${rowKey}']`)).toBeNull()
    pane.scrollTop = 0
    pane.dispatchEvent(new Event('scroll'))
    await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 40) })
    // Scrolling back re-renders the row with the identical key and index.
    const returned = container.querySelector(`tr[data-trajectory-row-key='${rowKey}']`)
    expect(returned).not.toBeNull()
    expect(returned?.getAttribute('data-record-index')).toBe('3')
    expect(returned?.getAttribute('aria-rowindex')).toBe(before!.getAttribute('aria-rowindex'))
  })

  it('renders collapsed-summary rows with the React summary text', async () => {
    const cells = [
      makeCell(1, 'user', 'hello'),
      makeCell(2, 'message', 'assistant one'),
      makeCell(3, 'tool', 'wrench · {}'),
    ]
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const { root } = await mountTable(turns, { collapsedTurns: new Set([1]) })
    const summary = root.querySelector("[data-collapsed-summary='turn']")
    expect(summary).not.toBeNull()
    expect(summary?.getAttribute('aria-rowindex')).toBe('2')
    expect(summary?.textContent).toContain('0 steps · 1 tool call')
    expect(summary?.getAttribute('aria-label')).toBe('Collapsed turn: 0 steps · 1 tool call')
    expect(summary?.querySelector('[data-virtual-position]')).toBeNull()
  })

  it('emits ToggleTurn through onEmit when a collapsed-summary row is clicked', async () => {
    const cells = [
      makeCell(1, 'user', 'hello'),
      makeCell(2, 'message', 'assistant one'),
      makeCell(3, 'tool', 'wrench · {}'),
    ]
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const seen: unknown[] = []
    const scope = Scope.makeUnsafe()
    scopes.push(scope)
    const container = document.createElement('div')
    document.body.append(container)
    const TableHost = Html.component({
      name: 'TableHost',
      model: Schema.Struct({}),
      message: Schema.Never,
      props: Schema.Struct({ turns: Schema.Unknown, t: Schema.Unknown, collapsedTurns: Schema.Unknown }),
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: h => TrajectoryTable(h, {
        key: 'trajectory-table',
        props: h.props as never,
        onEmit: (event) => {
          seen.push(event)
          return undefined
        },
      }),
    })
    Effect.runFork(
      Effect.provideService(
        Effect.gen(function*() {
          yield* BrowserHost.mountEffect(TableHost, { turns, t, collapsedTurns: new Set([1]) }, container, {
            head: false,
            key: `test-trajectory-table-host-${scopes.length}`,
          })
          yield* Effect.never
        }),
        Scope.Scope,
        scope,
      ),
    )
    await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 80) })
    const root = container.firstElementChild!
    const summary = root.querySelector("[data-collapsed-summary='turn']")!
    summary.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 40) })
    expect(seen).toEqual([{ _tag: 'ToggleTurn', turn: 1 }])
  })

  it('keeps row offsets continuous when the window start flips past the history rail', async () => {
    const turns = makeTurns(300) // 600 cells, virtualized
    const { root } = await mountTable(turns, { hasOlderRecords: true })
    const pane = root.querySelector('[data-trajectory-scroll]') as HTMLElement
    const rows = rowsIn(root)
    // The 30px history rail sits above the ledger; the effective scroll offset
    // is scrollTop - 30. The rendered window start is the base row minus the
    // 12-row overscan, so it stays at row 0 until the base passes row 13
    // (effective offset 390 = starts[13], scrollTop 420), where it becomes
    // row 13 - 12 = 1; the spacer then covers starts[1], keeping row 1's
    // cumulative pane offset continuous across the flip.
    pane.scrollTop = 419 // effective offset 389 < starts[13]: window still starts at row 0.
    pane.dispatchEvent(new Event('scroll', { bubbles: true }))
    await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 20) })
    expect(rows[0]?.getAttribute('data-virtual-position')).toBe('0')
    expect(spacerOf(root, 'top')).toBeUndefined()

    pane.scrollTop = 420 // effective offset 390 ≥ starts[13]: base row 13, rendered start row 1.
    pane.dispatchEvent(new Event('scroll', { bubbles: true }))
    await new Promise((resolve) => { setTimeout(() => { resolve(undefined) }, 20) })
    const moved = rowsIn(root)
    expect(moved[0]?.getAttribute('data-virtual-position')).toBe('1')
    expect(spacerOf(root, 'top')).toContain('--trajectory-virtual-spacer-height:30px')
  })

  it('keeps context rows with a single tool block non-interactive', async () => {
    const cell = makeCell(1, 'context', 'notice', { sourceBlocks: [{ type: 'tool-addition', name: 'grep' }] })
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells: [cell] }] }]
    const { root } = await mountTable(turns)
    const row = rowsIn(root)[0]
    expect(row?.getAttribute('tabindex')).toBe('-1')
    expect(row?.getAttribute('data-kind')).toBe('context')
  })

  it('renders the older-history row and disables it while busy', async () => {
    const cells = [makeCell(1, 'user', 'hello')]
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const { root } = await mountTable(turns, {
      hasOlderRecords: true,
      onLoadOlder: async () => true,
    })
    const loadRow = root.querySelector('[data-history-load]')
    expect(loadRow).not.toBeNull()
    expect(loadRow?.getAttribute('aria-rowindex')).toBe('1')
    const button = loadRow?.querySelector('button')
    expect(button?.getAttribute('aria-label')).toBe('Load earlier')
    expect(button?.getAttribute('disabled')).toBeNull()
    expect(root.querySelector('table')?.getAttribute('aria-rowcount')).toBe('2')
  })

  it('marks the button disabled via props.olderHistoryLoading', async () => {
    const cells = [makeCell(1, 'user', 'hello')]
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const { root } = await mountTable(turns, { hasOlderRecords: true, olderHistoryLoading: true })
    const button = root.querySelector('[data-history-load] button')
    expect(button?.getAttribute('disabled')).toBe('true')
    expect(button?.getAttribute('aria-label')).toBe('Loading earlier entries')
  })

  it('renders rows with virtual positions when hasOlderRecords forces virtualization', async () => {
    const cells = [makeCell(1, 'user', 'hello'), makeCell(2, 'message', 'hi')]
    const turns = [{ turn: 1, groups: [{ title: 'g1', cells }] }]
    const { root } = await mountTable(turns, { hasOlderRecords: true })
    const rows = rowsIn(root)
    expect(rows.length).toBe(2)
    for (const row of rows) {
      expect(row.getAttribute('data-virtual-position')).toBeTruthy()
    }
  })
})

// TrajectoryTableMessage is imported for the type surface; the twin's program messages are
// driven through DOM events in these specs.
void (undefined as unknown as TrajectoryTableMessage | undefined)
