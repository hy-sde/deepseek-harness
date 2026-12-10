// @vitest-environment jsdom
/**
 * Trajectory ledger behavior on the native renderer: selection, details,
 * status, folding, request boundaries, and windowing.
 */
import { makeTranslate, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { es, pt } from '../src/client/locales.ts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, waitFor, within } from '@testing-library/dom'
import { TrajectoryTable } from '../src/client/TrajectoryTable.ts'
import type { TrajectoryTableProps } from '../src/client/TrajectoryTable.ts'
import { deriveTrajectoryLayout, type TrajectoryTurnModel } from '../src/client/layout.ts'
import { trajectoryRecordId } from '../src/client/trajectory-record.ts'
import { t, tZh } from './locale.client.ts'
import { mountView } from './native-mount.client.ts'

/** Bound DOM queries for one mounted ledger. */
const uiOf = (container: HTMLElement) => within(container)

type TableInput = TrajectoryTableProps

const renderNoImages = () => null
const loadImage = async () => 'blob:trajectory'

/** One recorded request boundary the owner inferred from its own turn models. */
interface InferredRequest {
  readonly turn: number | null
  readonly step: number
  readonly group: string
  readonly number: number
  readonly seq?: number
  readonly purpose?: 'compaction'
}

/** Owner-side request numbering the React fixture used to infer from group titles. */
function inferredRequestNumbers(turns: readonly TrajectoryTurnModel[]): InferredRequest[] {
  const inferred: Array<InferredRequest & { firstIndex: number }> = []
  for (const turn of turns) {
    for (const group of turn.groups) {
      const step = /^Step (\d+)$/.exec(group.title)?.[1]
      const compaction = /^Compaction (\d+)$/.exec(group.title)?.[1]
      const firstIndex = group.cells[0]?.index ?? Number.MAX_SAFE_INTEGER
      if (compaction !== undefined) {
        inferred.push({ turn: turn.turn, step: 0, seq: Number(compaction), group: group.title, number: 0, purpose: 'compaction', firstIndex })
      } else if (step !== undefined && turn.turn !== null) {
        inferred.push({ turn: turn.turn, step: Number(step), group: group.title, number: 0, firstIndex })
      }
    }
  }
  return inferred
    .sort((left, right) => left.firstIndex - right.firstIndex)
    .map(({ firstIndex: _firstIndex, ...request }, index) => ({ ...request, number: index + 1 }))
}

/** Complete table props with the owner defaults every spec shares. */
function tableInput(props: Partial<TableInput> & Pick<TableInput, 'turns'>): TableInput {
  return {
    streamingCells: [],
    collapsedTurns: new Set<number>(),
    collapsedAssistants: new Set<string>(),
    collapsedTools: new Set<string>(),
    timelineFocusIndexes: null,
    searchMatchIndexes: null,
    requestNumbers: [],
    hasOlderRecords: false,
    historyLoading: false,
    olderHistoryLoading: false,
    viewportHeight: 600,
    renderSlot: renderNoImages,
    loadImage,
    onRecordSelect: () => undefined,
    onToggleTurn: () => undefined,
    onToggleAssistant: () => undefined,
    onToggleTool: () => undefined,
    onLoadOlder: () => undefined,
    onClearSelection: () => undefined,
    t,
    ...props,
  }
}

function toggled<T>(current: ReadonlySet<T>, id: T): Set<T> {
  const next = new Set(current)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

/** A mounted table plus the owner behavior the production outlet supplies. */
interface TableMount {
  readonly container: HTMLElement
  readonly ui: ReturnType<typeof uiOf>
  readonly emitted: readonly unknown[]
  focus(element: Element): Promise<void>
  click(element: Element): Promise<void>
  key(element: Element, key: string): Promise<void>
  update(patch: Partial<TableInput>): Promise<void>
  dispose(): Promise<void>
}

interface TableEvent {
  readonly _tag: string
  readonly [field: string]: unknown
}

/**
 * Mount the ledger with an owner that answers its emitted events, the way the
 * conversation outlet does: folds and selection state come back as props.
 * @param input - complete table props.
 * @returns the mount handle.
 */
async function mountTable(input: TableInput): Promise<TableMount> {
  const emitted: TableEvent[] = []
  let current = input
  const state: { mount?: ComponentMount<TableInput> } = {}
  const handle = {
    get container(): HTMLElement {
      if (state.mount === undefined) throw new Error('table not mounted')
      return state.mount.container
    },
    get ui(): ReturnType<typeof uiOf> {
      return within(handle.container)
    },
    emitted,
    async click(element: Element): Promise<void> {
      fireEvent.click(element)
      await settle()
    },
    async focus(element: Element): Promise<void> {
      fireEvent.focus(element)
      await settle()
    },
    async key(element: Element, key: string): Promise<void> {
      fireEvent.keyDown(element, { key })
      await settle()
    },
    async update(patch: Partial<TableInput>): Promise<void> {
      current = { ...current, ...patch }
      state.mount?.setProps(current)
      await settle()
    },
    async dispose(): Promise<void> {
      await state.mount?.dispose()
    },
  }
  const applyOwner = (event: TableEvent): void => {
    emitted.push(event)
    switch (event._tag) {
      case 'ToggleTurn': {
        const turn = event.turn as number
        current = { ...current, collapsedTurns: toggled(current.collapsedTurns as ReadonlySet<number>, turn) }
        ;(current.onToggleTurn as ((turn: number) => void) | undefined)?.(turn)
        break
      }
      case 'ToggleSummary': {
        const id = event.id as string
        current = event.kind === 'assistant'
          ? { ...current, collapsedAssistants: toggled(current.collapsedAssistants as ReadonlySet<string>, id) }
          : { ...current, collapsedTools: toggled(current.collapsedTools as ReadonlySet<string>, id) }
        if (event.kind === 'assistant') (current.onToggleAssistant as ((id: string) => void) | undefined)?.(id)
        else (current.onToggleTool as ((id: string) => void) | undefined)?.(id)
        break
      }
      case 'LoadOlder': {
        const load = current.onLoadOlder as (() => Promise<boolean> | undefined) | undefined
        current = { ...current, olderHistoryLoading: true }
        void Promise.resolve(load?.()).finally(() => {
          current = { ...current, olderHistoryLoading: false }
          state.mount?.setProps(current)
        })
        break
      }
      case 'ClearSelection':
        ;(current.onClearSelection as (() => void) | undefined)?.()
        break
      default:
        break
    }
    state.mount?.setProps(current)
  }
  state.mount = await mountView<TableInput>(current, (h, props) => TrajectoryTable(h as never, {
    key: 'trajectory-table',
    props,
    onEmit: (event: TableEvent) => { applyOwner(event) },
  }))
  return handle
}

/** Mount with request numbers inferred from the fixture's group titles. */
async function mountInferred(props: Partial<TableInput> & Pick<TableInput, 'turns'>): Promise<TableMount> {
  const turns = props.turns as readonly TrajectoryTurnModel[]
  return mountTable(tableInput({
    requestNumbers: inferredRequestNumbers(turns),
    ...props,
  }))
}

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo')
})

const TURNS: readonly TrajectoryTurnModel[] = [{
  turn: 1,
  groups: [{
    title: 'Step 1',
    description: '1.5s bash×2',
    cells: [
      {
        index: 1,
        kind: 'message',
        text: 'Checking files',
        outputDetail: 'Checking files',
        input: 10,
        output: 20,
        think: 5,
        timeSeconds: 1.5,
        assistantMetrics: {
          timingRecorded: true,
          stepStartTime: 1_000,
          firstTokenTime: 1_500,
          completedTime: 2_500,
          usageProvided: true,
          outputTokens: 20,
        },
      },
      {
        index: 2,
        kind: 'tool',
        text: 'bash · {"command":"pwd"}',
        inputDetail: '{"command":"pwd"}',
        timeSeconds: null,
      },
      {
        index: 3,
        kind: 'tool',
        text: 'bash · {"command":"false"}',
        inputDetail: '{"command":"false"}',
        outputDetail: 'ToolError: non_zero_exit',
        result: 'non_zero_exit',
        isError: true,
        timeSeconds: 0.2,
      },
    ],
  }],
}]

const scrollPane = (view: TableMount): HTMLElement =>
  view.container.querySelector<HTMLElement>('[data-trajectory-scroll]')!

describe('TrajectoryTable', () => {
  it('shows known standalone prompt text without a fabricated tool catalog or request options', async () => {
    const turns = deriveTrajectoryLayout({
      nodes: [], partial: null, runningCalls: [],
      systemPrompts: [{ seq: 10, time: 10, turn: 2, step: 1, text: '# Known instructions', update: false }],
    }, t)
    expect(turns.flatMap(turn => turn.groups.flatMap(group => group.cells))).toMatchObject([
      { kind: 'system', text: 'Initial System Prompt', systemPromptDetail: '# Known instructions' },
    ])
    const view = await mountInferred({ turns })
    await view.click(view.ui.getByRole('row', { name: /SYSTEM/ }))
    expect(view.ui.getByRole('heading', { name: 'Known instructions' })).toBeTruthy()
    expect(view.ui.getAllByRole('tab').map((tab: Element) => tab.textContent)).toEqual(['System Prompt'])
  })

  it('shows a muted placeholder for an assistant response containing only tool calls', async () => {
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{
        title: 'Step 1',
        cells: [{
          index: 1,
          kind: 'message',
          text: 'Tool call only',
          sourceBlocks: [{
            type: 'tool-call', content: '{}', callId: 'call-1', toolName: 'read',
          }],
          timeSeconds: 1,
        }],
      }],
    }]

    const view = await mountInferred({ turns })

    expect(view.ui.getByText('(tool call only)')).toBeTruthy()
  })

  it('localizes the summary for folded Assistant tool calls', async () => {
    const assistant = TURNS[0]!.groups[0]!.cells[0]!
    const view = await mountInferred({
      turns: TURNS,
      collapsedAssistants: new Set([trajectoryRecordId(assistant)]),
      t: tZh,
    })

    expect(view.ui.getByText('2 个工具调用 · bash')).toBeTruthy()
  })

  it('shows a tool record Duration as exact milliseconds', async () => {
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{
        title: 'Step 1',
        cells: [{
          index: 1,
          kind: 'tool',
          text: 'bash · {"command":"pwd"}',
          inputDetail: '{"command":"pwd"}',
          timeSeconds: 1.5,
        }],
      }],
    }]

    const view = await mountInferred({ turns })
    await view.click(view.ui.getByRole('row', { name: /TOOL/ }))

    expect(view.ui.getByText('1,500 ms', { selector: 'dd' })).toBeTruthy()
  })

  it('breaks output tokens into labeled reasoning and content rows', async () => {
    const view = await mountInferred({ turns: TURNS })
    await view.click(view.ui.getByRole('row', { name: /ASSISTANT/ }))

    expect(view.ui.getByText('Output')).toBeTruthy()
    expect(view.ui.getAllByText('20 tok')).toHaveLength(2)
    expect(view.ui.getByText('Reasoning')).toBeTruthy()
    expect(view.ui.getByText('5 tok')).toBeTruthy()
    expect(view.ui.getByText('Content')).toBeTruthy()
  })

  it('marks Summary scroll regions for interaction-only scrollbar thumbs', async () => {
    const view = await mountInferred({ turns: TURNS })
    await view.click(view.ui.getByRole('row', { name: /ASSISTANT/ }))

    const panel = view.ui.getByRole('tabpanel')
    expect(panel.querySelectorAll('[data-summary-scroll-region]').length).toBeGreaterThan(1)

    await view.click(view.ui.getByRole('tab', { name: 'Preview' }))
    expect(panel.querySelector('[data-summary-scroll-region]')).toBeNull()
  })

  it.each([
    { toolCall: false },
    { toolCall: true },
  ])('opens thinking with toolCall=$toolCall', async ({ toolCall }) => {
    const thinking = 'private chain '.repeat(1_000)
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{
        title: 'Step 1',
        cells: [{
          index: 1,
          kind: 'message',
          text: 'private chain…',
          thinkingDetail: thinking,
          ...(toolCall ? { sourceBlocks: [{
            type: 'tool-call', content: '{}', callId: 'call-1', toolName: 'read',
          }] } : {}),
          timeSeconds: 1,
        }],
      }],
    }]
    const view = await mountInferred({ turns })

    await view.click(view.ui.getByRole('row', { name: /ASSISTANT/ }))
    await view.click(view.ui.getByRole('tab', { name: 'Preview' }))
    const toggle = (): HTMLElement => view.ui.getByRole('button', { name: 'Thinking' })
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(toggle().parentElement?.textContent?.length).toBeGreaterThan(thinking.length)

    await view.click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(view.ui.queryByText(thinking)).toBeNull()
    await view.click(view.ui.getByRole('tab', { name: 'Summary' }))
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    await view.click(view.ui.getByRole('tab', { name: 'Preview' }))
    await view.click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
  })

  it('opens thinking on another record after collapsing the selected record', async () => {
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{
        title: 'Step 1',
        cells: [1, 2].map(index => ({
          index, kind: 'message', text: `Answer ${index}`, outputDetail: `Answer ${index}`,
          thinkingDetail: `Reasoning ${index}`, timeSeconds: 1,
        })),
      }],
    }]
    const view = await mountInferred({ turns })
    await view.click(view.ui.getByRole('row', { name: /ASSISTANT, Answer 1/ }))
    await view.click(view.ui.getByRole('button', { name: 'Thinking' }))
    expect(view.ui.getByRole('button', { name: 'Thinking' }).getAttribute('aria-expanded')).toBe('false')
    await view.click(view.ui.getByRole('row', { name: /ASSISTANT, Answer 2/ }))
    expect(view.ui.getByRole('button', { name: 'Thinking' }).getAttribute('aria-expanded')).toBe('true')
    expect(view.ui.getByText('Reasoning 2')).toBeTruthy()
  })

  it('closes the selected event from the details header', async () => {
    const onClearSelection = vi.fn()
    const view = await mountInferred({ turns: TURNS, onClearSelection })
    const row = view.ui.getByRole('row', { name: /ASSISTANT/ })
    await view.click(row)

    expect(row.getAttribute('aria-selected')).toBe('true')
    expect(view.ui.getByRole('tablist', { name: 'Event details' })).toBeTruthy()

    await view.click(view.ui.getByRole('button', { name: 'Close details' }))

    expect(row.getAttribute('aria-selected')).toBe('false')
    expect(view.ui.queryByRole('tablist', { name: 'Event details' })).toBeNull()
    expect(onClearSelection).toHaveBeenCalledOnce()
  })

  it('places the request boundary after leading steering input', async () => {
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{
        title: 'Step 2',
        cells: [{
          index: 1,
          kind: 'user',
          sourceSeq: 3,
          text: 'change direction',
          timeSeconds: 0,
        }, {
          index: 2,
          kind: 'message',
          sourceSeq: 4,
          text: 'continued',
          timeSeconds: 1,
        }],
      }],
    }]

    const view = await mountTable(tableInput({
      turns,
      requestNumbers: [{ seq: 2, turn: 1, step: 2, group: 'Step 2', number: 1 }],
    }))

    const request = view.ui.getByRole('button', { name: 'Request #1' })
    expect(request.closest('tr')?.getAttribute('aria-label')).toContain('ASSISTANT')
  })

  it('keeps an idle older-history control as the first row until paging completes', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    })
    let resolveOlder: ((advanced: boolean) => void) | undefined
    const older = new Promise<boolean>((resolve) => { resolveOlder = resolve })
    const onLoadOlder = vi.fn(() => older)
    const view = await mountInferred({
      turns: TURNS,
      hasOlderRecords: true,
      onLoadOlder,
    })

    const table = view.ui.getByRole('table')
    const loadButton = view.ui.getByRole('button', { name: 'Load earlier history' })
    const loadRow = table.querySelector('tbody > tr:first-child')
    expect(loadRow?.contains(loadButton)).toBe(true)
    expect(loadRow?.getAttribute('aria-rowindex')).toBe('1')
    expect(view.ui.queryByRole('status')).toBeNull()
    expect(table.getAttribute('aria-rowcount')).toBe('4')
    expect((await view.ui.findByRole('row', { name: /ASSISTANT/ })).getAttribute('aria-rowindex'))
      .toBe('2')

    await view.click(loadButton)
    expect(onLoadOlder).toHaveBeenCalledOnce()
    expect(loadButton.hasAttribute('disabled')).toBe(true)
    expect(view.ui.getByRole('status').textContent).toBe('Loading earlier history…')
    expect(view.ui.getByRole('button', { name: 'Loading earlier history…' }).querySelector('svg')).not.toBeNull()

    resolveOlder?.(false)
    await waitFor(() => {
      expect(view.ui.getByRole('button', { name: 'Load earlier history' })
        .hasAttribute('disabled')).toBe(false)
    })

    await view.update({ hasOlderRecords: false })
    expect(view.ui.queryByRole('button', { name: 'Load earlier history' })).toBeNull()
    expect(table.getAttribute('aria-rowcount')).toBe('3')
  })

  it('reflects an older page started outside the ledger in the persistent control', async () => {
    const view = await mountInferred({
      turns: TURNS,
      hasOlderRecords: true,
      olderHistoryLoading: true,
      onLoadOlder: vi.fn(async () => true),
    })

    expect(view.ui.getByRole('button', { name: 'Loading earlier history…' })
      .hasAttribute('disabled')).toBe(true)
    expect(view.ui.getByRole('status').textContent).toBe('Loading earlier history…')
  })

  it('covers the ledger while the initial tail is loading', async () => {
    const view = await mountInferred({ turns: TURNS, historyLoading: true })

    expect(view.ui.getByRole('status').textContent).toContain('Loading trajectory…')
    expect(view.ui.getByRole('status').querySelector('svg')).not.toBeNull()
    expect(view.ui.getByRole('table').getAttribute('data-scroll-ready')).toBeNull()

    await view.update({ historyLoading: false })

    expect(view.ui.queryByRole('status')).toBeNull()
    expect(view.ui.getByRole('table').getAttribute('data-scroll-ready')).toBe('true')
  })

  it('keeps a paged tail virtualized before its loaded window crosses the row threshold', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    })
    const view = await mountInferred({ turns: TURNS, hasOlderRecords: true })

    await waitFor(() => {
      expect(view.container.querySelector('tr[data-virtual-position]')).toBeTruthy()
    })
  })

  it('mounts only the visible window for a long ledger', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    })
    const cells = Array.from({ length: 500 }, (_, index) => ({
      index: index + 1,
      kind: 'context' as const,
      text: `Context ${index + 1}`,
      timeSeconds: 0,
    }))
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{ title: 'Context', cells }],
    }]
    const view = await mountInferred({ turns })

    await waitFor(() => {
      expect(view.container.querySelectorAll('tr[data-virtual-position]').length)
        .toBeGreaterThan(0)
    })
    expect(view.container.querySelectorAll('tr[data-virtual-position]').length)
      .toBeLessThan(cells.length)
    expect(view.ui.getByRole('table').getAttribute('aria-rowcount')).toBe('500')
    expect(view.container.querySelector('tr[data-trajectory-row-key]')
      ?.getAttribute('aria-rowindex')).toBe('1')
    expect(view.container.querySelector('tr[data-virtual-spacer="bottom"]')).toBeTruthy()
    expect(view.ui.getByText('Context 1')).toBeTruthy()
    expect(view.ui.queryByText('Context 500')).toBeNull()

    const pane = scrollPane(view)
    pane.scrollTop = 9_000
    fireEvent.scroll(pane)
    await waitFor(() => {
      expect(Number(view.container.querySelector(
        'tr[data-virtual-position]',
      )?.getAttribute('data-virtual-position'))).toBeGreaterThan(0)
    })
    expect(view.container.querySelector('tr[data-virtual-spacer="top"]')).toBeTruthy()
    expect(view.ui.queryByText('Context 1')).toBeNull()
  })

  it('does not re-scroll a virtual ledger when streaming only changes row content', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    const scrollTo = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: scrollTo,
    })
    const cells = Array.from({ length: 500 }, (_, index) => ({
      index: index + 1,
      kind: 'context' as const,
      sourceSeq: index + 1,
      text: `Context ${index + 1}`,
      timeSeconds: 0,
    }))
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{ title: 'Context', cells }],
    }]
    const view = await mountInferred({ turns })
    await waitFor(() => {
      expect(view.container.querySelector('tr[data-virtual-position]')).toBeTruthy()
    })
    scrollTo.mockClear()

    await view.update({
      streamingCells: [{ ...cells[0]!, text: 'Context 1 streaming update' }],
    })

    expect(scrollTo).not.toHaveBeenCalled()
    expect(view.ui.getByText('Context 1 streaming update')).toBeTruthy()
  })

  it('keeps the virtual tail reachable with collapsed-summary row heights', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    })
    const turns: readonly TrajectoryTurnModel[] = Array.from(
      { length: 101 },
      (_, index) => ({
        turn: index + 1,
        groups: [{
          title: 'Step 1',
          cells: [
            {
              index: index * 2 + 1,
              kind: 'message' as const,
              sourceSeq: index * 2 + 1,
              text: `Message ${index + 1}`,
              timeSeconds: 1,
            },
            {
              index: index * 2 + 2,
              kind: 'tool' as const,
              callId: `call-${index + 1}`,
              text: `Tool ${index + 1}`,
              timeSeconds: 1,
            },
          ],
        }],
      }),
    )
    const collapsedTurns = new Set(turns.flatMap(turn =>
      turn.turn === null ? [] : [turn.turn]))
    const view = await mountInferred({ turns, collapsedTurns })
    const pane = scrollPane(view)
    pane.scrollTop = 5_000
    fireEvent.scroll(pane)
    await settle()

    await waitFor(() => {
      expect(view.container.querySelector('tr[data-virtual-position="201"]')).toBeTruthy()
    })
  })

  it('keeps running and failure semantics distinct from record roles', async () => {
    const view = await mountInferred({ turns: TURNS })
    expect(view.container.querySelector('tr[data-kind="tool"][data-running="true"]')).toBeTruthy()
    expect(view.container.querySelector('tr[data-kind="tool"][data-error="true"]')).toBeTruthy()

    await view.click(view.ui.getByRole('row', { name: /TOOL, bash \{"command":"pwd"\}/ }))
    expect(view.ui.getByText('Running…')).toBeTruthy()
    await view.click(view.ui.getByRole('row', { name: /TOOL, bash \{"command":"false"\}/ }))
    expect(view.ui.getByText('Failed')).toBeTruthy()
    expect(view.ui.getByText('Failed').className).toContain('error')
    await view.click(view.ui.getByRole('tab', { name: 'Result' }))
    const errorResult = view.ui.getByText('ToolError: non_zero_exit')
    expect(errorResult).toBeTruthy()
  })

  it.each([false, true])('places the request separator after input and prompt rows (waiting: %s)', async (waiting) => {
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 2,
      groups: [{
        title: 'Step 1',
        cells: [
          { index: 1, kind: 'user', text: 'Continue', timeSeconds: 0 },
          { index: 2, kind: 'context', text: 'Tool added: search', timeSeconds: 0 },
          { index: 3, kind: 'system', text: 'Tools Updated', timeSeconds: 0 },
          { index: 4, kind: 'message', text: waiting ? '' : 'Answer', requestOnly: waiting, timeSeconds: 0 },
        ],
      }],
    }]
    const view = await mountInferred({ turns })
    const rows = [...view.container.querySelectorAll('tr[data-kind]')]
    const requestRow = view.ui.getByRole('button', { name: 'Request #1' }).closest('tr')
    expect(rows.indexOf(requestRow!)).toBe(3)
    expect(view.ui.getByRole('row', { name: 'SYSTEM, Tools Updated' }).contains(requestRow)).toBe(false)
  })

  it('marks failed requests and lays coincident request markers left to right', async () => {
    const turns: readonly TrajectoryTurnModel[] = [
      {
        turn: 1,
        groups: [{
          title: 'Step 1',
          cells: [{
            index: 1,
            kind: 'message',
            text: '',
            requestOnly: true,
            isError: true,
            timeSeconds: 0.1,
          }],
        }],
      },
      {
        turn: 2,
        groups: [{
          title: 'Step 1',
          cells: [{
            index: 2,
            kind: 'message',
            text: '',
            requestOnly: true,
            isError: true,
            timeSeconds: 0.1,
          }],
        }],
      },
      {
        turn: 3,
        groups: [{
          title: 'Step 1',
          cells: [{
            index: 3,
            kind: 'message',
            text: 'Recovered response',
            timeSeconds: 0.1,
          }],
        }],
      },
    ]
    const view = await mountInferred({ turns })

    const failed = view.ui.getByRole('button', { name: 'Request #1' })
    const retry = view.ui.getByRole('button', { name: 'Request #2' })
    const recovered = view.ui.getByRole('button', { name: 'Request #3' })
    expect(failed.getAttribute('data-request-status')).toBe('error')
    expect(failed.getAttribute('data-request-run-index')).toBe('0')
    expect(failed.style.getPropertyValue('--request-boundary-offset')).toBe('0px')
    expect(retry.getAttribute('data-request-run-index')).toBe('1')
    expect(retry.style.getPropertyValue('--request-boundary-offset')).toBe('8px')
    expect(recovered.getAttribute('data-request-run-index')).toBe('2')
    expect(recovered.style.getPropertyValue('--request-boundary-offset')).toBe('16px')
  })

  it('uses information and compression glyphs for injected and compacted context', async () => {
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{
        title: 'Context',
        cells: [
          { index: 1, kind: 'context', text: 'Workspace context', timeSeconds: 0 },
          { index: 2, kind: 'compacted', text: 'Compacted history', timeSeconds: 0 },
        ],
      }],
    }]
    const view = await mountInferred({ turns })

    expect(view.container.querySelector(
      '[data-role-kind="context"] [data-role-icon="information"]',
    )).toBeTruthy()
    expect(view.container.querySelector(
      '[data-role-kind="compacted"] [data-role-icon="compacted"]',
    )).toBeTruthy()
  })

  it('keeps a compact turn label available for narrow layouts', async () => {
    const view = await mountInferred({ turns: TURNS })
    const turnLabel = view.ui.getByLabelText('Turn 1')

    expect(turnLabel.textContent).toContain('Turn 1')
    expect(turnLabel.textContent).toContain('#1')
  })

  it('renders a single-text JSON tool result as a JSON tree', async () => {
    const turns: readonly TrajectoryTurnModel[] = [{
      turn: 1,
      groups: [{
        title: 'Step 1',
        cells: [{
          index: 1,
          kind: 'tool',
          text: 'read {"path":"result.json"}',
          outputDetail: '{"value":1,"nested":{"ok":true}}',
          outputBlocks: [{
            type: 'text',
            content: '{"value":1,"nested":{"ok":true}}',
          }],
          timeSeconds: 0.1,
        }],
      }],
    }]

    const view = await mountInferred({ turns })
    await view.click(view.ui.getByRole('row', { name: /TOOL/ }))
    await view.click(view.ui.getByRole('tab', { name: 'Result' }))

    expect(view.ui.getByRole('tree', { name: 'Result JSON' })).toBeTruthy()
    expect(view.ui.getByText('value:')).toBeTruthy()
  })

  it('keeps the first row and a compact summary when a turn is collapsed', async () => {
    const view = await mountInferred({ turns: TURNS, collapsedTurns: new Set([1]) })
    expect(view.ui.queryByRole('columnheader')).toBeNull()
    expect(view.ui.getByRole('row', { name: /ASSISTANT/ })).toBeTruthy()
    expect(view.ui.getByRole('row', { name: /Collapsed turn summary/ })).toBeTruthy()
  })

  const NESTED_CALL_TURNS: readonly TrajectoryTurnModel[] = [{
    turn: 1,
    groups: [{
      title: 'Step 1',
      cells: [
        {
          index: 1,
          kind: 'message',
          text: 'Plan',
          outputDetail: 'Plan',
          timeSeconds: 1,
        },
        {
          index: 2,
          kind: 'tool',
          text: 'run_code · {"code":"..."}',
          inputDetail: '{"code":"..."}',
          callId: 'root',
          timeSeconds: 0.5,
        },
        {
          index: 3,
          kind: 'subtool',
          text: 'bash · {"command":"ls"}',
          callId: 'nested-first',
          timeSeconds: 0.1,
        },
        {
          index: 4,
          kind: 'subtool',
          text: 'read · {"file":"a"}',
          callId: 'nested-target',
          timeSeconds: 0.1,
        },
        {
          index: 5,
          kind: 'tool',
          text: 'write · {"file":"b"}',
          callId: 'sibling',
          timeSeconds: 0.2,
        },
      ],
    }],
  }]

  const NESTED_CALLS = NESTED_CALL_TURNS[0]!.groups[0]!.cells
  const NESTED_ASSISTANT_ID = trajectoryRecordId(NESTED_CALLS[0]!)
  const NESTED_TOOL_ID = trajectoryRecordId(NESTED_CALLS[1]!)

  /** Owner fold state for the nested-call fixture. */
  function nestedInput(options: {
    initialAssistants?: readonly string[]
    initialTools?: readonly string[]
    initialTurns?: readonly number[]
    inspectCallId?: string
    onInspectApplied?: () => void
  } = {}): TableInput {
    return tableInput({
      turns: NESTED_CALL_TURNS,
      collapsedAssistants: new Set(options.initialAssistants ?? []),
      collapsedTools: new Set(options.initialTools ?? []),
      collapsedTurns: new Set(options.initialTurns ?? []),
      ...(options.inspectCallId === undefined ? {} : { inspectCallId: options.inspectCallId }),
      ...(options.onInspectApplied === undefined ? {} : { onInspectApplied: options.onInspectApplied }),
    })
  }

  it('folds only a tool\'s subcalls and keeps its sibling tool visible', async () => {
    const view = await mountTable(nestedInput({ initialTools: [NESTED_TOOL_ID] }))

    const summary = view.ui.getByRole('row', {
      name: /Collapsed subcalls summary, 2 tool calls · bash, read/,
    })
    expect(summary.getAttribute('data-collapsed-summary')).toBe('tool')
    expect(summary.textContent).toBe('…2 tool calls · bash, read')
    expect(summary.tabIndex).toBe(0)
    expect(view.ui.getByRole('row', { name: /TOOL.*run_code/ })).toBeTruthy()
    expect(view.ui.getByRole('row', { name: /TOOL.*write/ })).toBeTruthy()
    expect(view.ui.queryByRole('row', { name: /SUBTOOL/ })).toBeNull()
  })

  it.each(['click', 'Enter', ' '])('expands a folded subcall summary with %j', async (activation) => {
    const view = await mountTable(nestedInput({ initialTools: [NESTED_TOOL_ID] }))
    const summary = view.ui.getByRole('row', { name: /Collapsed subcalls summary/ })

    if (activation === 'click') await view.click(summary)
    else await view.key(summary, activation)

    expect(view.ui.getAllByRole('row', { name: /SUBTOOL/ })).toHaveLength(2)
    expect(view.ui.queryByRole('row', { name: /Collapsed subcalls summary/ })).toBeNull()
  })

  it('preserves nested fold state while outer summaries expand', async () => {
    const view = await mountTable(nestedInput({
      initialAssistants: [NESTED_ASSISTANT_ID],
      initialTools: [NESTED_TOOL_ID],
      initialTurns: [1],
    }))

    expect(view.ui.getByRole('row', { name: /Collapsed turn summary/ })).toBeTruthy()
    expect(view.ui.queryByRole('row', { name: /Collapsed assistant summary/ })).toBeNull()
    expect(view.ui.queryByRole('row', { name: /Collapsed subcalls summary/ })).toBeNull()

    await view.click(view.ui.getByRole('row', { name: /Collapsed turn summary/ }))
    expect(view.ui.getByRole('row', { name: /Collapsed assistant summary, 4 tool calls/ }))
      .toBeTruthy()
    expect(view.ui.queryByRole('row', { name: /Collapsed subcalls summary/ })).toBeNull()

    await view.click(view.ui.getByRole('row', { name: /Collapsed assistant summary/ }))
    expect(view.ui.getByRole('row', { name: /Collapsed subcalls summary, 2 tool calls/ }))
      .toBeTruthy()
    expect(view.ui.getByRole('row', { name: /TOOL.*write/ })).toBeTruthy()
    expect(view.ui.queryByRole('row', { name: /SUBTOOL/ })).toBeNull()

    await view.click(view.ui.getByRole('row', { name: /Collapsed subcalls summary/ }))
    expect(view.ui.getAllByRole('row', { name: /SUBTOOL/ })).toHaveLength(2)
    expect(view.ui.queryByRole('row', { name: /Collapsed/ })).toBeNull()
  })

})

it('preserves seconds and token units in translated metric labels', () => {
  expect(makeTranslate(es)('unit.seconds', { value: '1.25' })).toBe('1.25 s')
  expect(makeTranslate(pt)('unit.tokens', { value: 42 })).toBe('42 tok')
})
