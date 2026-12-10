// @vitest-environment jsdom
/**
 * Trajectory view registration on the real slot ring, its session-bound
 * injections, and the timeline projection the overview above the ledger reads.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as localePlugin from '@deepseek-ai/dsh-client-locale/client'
import { SlotTestRuntime, stubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import { UiConversation, type ViewTab } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { SessionBinding } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { apply, inject } from '@deepseek-ai/dsh-client-ui-trajectory/client'
import type { TrajectoryTurnModel } from '../src/client/layout.ts'
import { deriveTrajectoryTimeline } from '../src/client/timeline.ts'
import { EMPTY_TRAJECTORY_SNAPSHOT } from '../src/client/trajectory-snapshot-builder.ts'
import type { TrajectorySnapshot } from '../src/client/trajectory-contract.ts'
import type { TrajectoryViewInjected } from '../src/client/TrajectoryView.ts'

const SID = 's1' as SessionId

const runtimes: SlotTestRuntime[] = []

afterEach(async () => {
  vi.restoreAllMocks()
  localStorage.clear()
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

/** Session event nodes as the trajectory snapshot builder receives them. */
const NODES = [
  { kind: 'user' as const, seq: 1, time: 1_000, content: [{ type: 'text' as const, text: 'hello' }], source: null },
  {
    kind: 'assistant' as const, seq: 2, time: 2_000, turn: 1, step: 1,
    blocks: [{ kind: 'text' as const, text: 'world' }],
  },
]

function historySnapshot(nodes: readonly object[]): TrajectorySnapshot {
  return {
    eventNodes: nodes as never,
    eventLocations: new Map(),
    requests: [],
    callSchemas: new Map(),
    partial: null,
    runningCalls: [],
  }
}

/** Tab projection twin of the render-side consumption path. */
function tabsOf(slots: SlotRegistry): ViewTab[] {
  return slots.entries('conversation.view')
    .map(entry => ({
      id: entry.options.id!,
      label: resolveSlotLabel(entry.options.label) ?? entry.options.id!,
    }))
}

/** One mounted trajectory plugin on a real ring, with its seam doubles. */
interface Bench {
  readonly runtime: SlotTestRuntime
  readonly feature: { dispose(): Promise<void> }
  readonly trajectoryStore: ReturnType<typeof createSnapshotStore<TrajectorySnapshot | undefined>>
  readonly loadOlder: ReturnType<typeof vi.fn<() => Promise<void>>>
  readonly descriptor: { resolve(binding: SessionBinding): { sources: Record<string, ObservableSnapshot<TrajectorySnapshot>> } }
}

async function bench(): Promise<Bench> {
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  runtime.ctx.provide('configForms', {
    developerTools: { enabled: createSnapshotStore(true) },
    get: () => stubConfigForm().scope,
  } as never)
  await runtime.mount(localePlugin)
  const trajectoryStore = createSnapshotStore<TrajectorySnapshot | undefined>(historySnapshot(NODES))
  const loadOlder = vi.fn<() => Promise<void>>(() => Promise.resolve())
  runtime.ctx.provide('remote.toolResults', {})
  const uiConversation = new UiConversation(runtime.ctx, runtime.sessions)
  vi.spyOn(uiConversation, 'binding').mockReturnValue({
    target: () => trajectoryStore,
  } as never)
  vi.spyOn(uiConversation, 'imageUrl').mockRejectedValue(new Error('bench views load no images'))
  vi.spyOn(uiConversation, 'peekImageUrl').mockReturnValue(undefined)
  await runtime.sessions.add({ id: SID, session: { loadOlder } })
  const reference = runtime.sessions.retain(SID)
  await reference.ready
  // The conversation entry's role: the ring must be declared before riders land.
  runtime.slots.register({
    name: 'root',
    children: { 'conversation.view': { kind: 'list', scope: 'session' } },
  } as never, (() => null) as never)
  const provide = vi.spyOn(runtime.ctx.uiSession, 'provide')
  const feature = await runtime.mount({ inject: [...inject], apply })
  const descriptor = provide.mock.calls[0]![0] as Bench['descriptor'] & typeof provide.mock.calls[0][0]
  return { runtime, feature, trajectoryStore, loadOlder, descriptor }
}

function injectedOf(runtime: SlotTestRuntime): (sessionId: SessionId) => TrajectoryViewInjected {
  const entry = runtime.slots.entries('conversation.view')
    .find(candidate => candidate.options.id === 'trajectory')
  if (entry === undefined) throw new Error('trajectory view is not registered')
  return entry.inject as NonNullable<typeof entry.inject> & ((sessionId: SessionId) => TrajectoryViewInjected)
}

describe('plugin registration', () => {
  it('registers trajectory after chat on the ring', async () => {
    const b = await bench()
    expect(tabsOf(b.runtime.slots)).toEqual([{ id: 'trajectory', label: 'Trajectory' }])
  })

  it('fiber disposal removes the tab', async () => {
    const b = await bench()
    expect(tabsOf(b.runtime.slots).map(tab => tab.id)).toEqual(['trajectory'])

    await b.feature.dispose()

    expect(tabsOf(b.runtime.slots)).toEqual([])
  })

  it('labels the trajectory tab in the active locale', async () => {
    const b = await bench()
    const labelOf = (): string | undefined =>
      tabsOf(b.runtime.slots).find(tab => tab.id === 'trajectory')?.label
    expect(labelOf()).toBe('Trajectory')
    const locale = b.runtime.ctx.get('locale') as { setLocale(id: string): void }
    locale.setLocale('zh')
    expect(labelOf()).toBe('轨迹')
    locale.setLocale('en')
    expect(labelOf()).toBe('Trajectory')
  })

  it('keeps one total standard source for a Session binding', async () => {
    const b = await bench()
    using reference = b.runtime.sessions.retain(SID)
    await reference.ready
    const resolveSource = (): ObservableSnapshot<TrajectorySnapshot> =>
      b.descriptor.resolve(reference.binding).sources.trajectory!

    const source = b.runtime.ctx.uiSession.adapter
      .bindingSource(reference).getSnapshot().sources.trajectory as ObservableSnapshot<TrajectorySnapshot>

    expect(resolveSource()).toBe(source)
    expect(resolveSource()).toBe(source)
    b.trajectoryStore.set(undefined)
    expect(source.getSnapshot()).toBe(EMPTY_TRAJECTORY_SNAPSHOT)
  })

  it('shares one browser-wide duration preference across session injections', async () => {
    const b = await bench()
    const injectEntry = injectedOf(b.runtime)
    const first = injectEntry(SID)
    await b.runtime.sessions.add({ id: 's2' })
    using reference = b.runtime.sessions.retain('s2' as SessionId)
    await reference.ready
    const second = injectEntry(reference.sessionId)

    expect(second.sources.duration).toBe(first.sources.duration)
    first.setActualDuration(true)
    expect(second.sources.duration.getSnapshot()).toBe(true)
    expect(localStorage.getItem('dsh.trajectory.duration')).toBe('true')
    expect(localStorage.getItem(`dsh.trajectory.duration.${SID}`)).toBeNull()
  })

  it('reports whether loading older history changed the Trajectory snapshot', async () => {
    const b = await bench()
    const injected = injectedOf(b.runtime)(SID)

    expect(await injected.loadOlder()).toBe(false)

    b.loadOlder.mockImplementationOnce(() => {
      b.trajectoryStore.set(historySnapshot([...NODES]))
      return Promise.resolve()
    })
    expect(await injected.loadOlder()).toBe(true)
  })
})

const turns = [{
  turn: 1,
  groups: [{
    title: 'Step 1',
    cells: [
      { index: 1, kind: 'message', text: 'assistant', startedAt: 1_000, timeSeconds: 1 },
      { index: 2, kind: 'tool', text: 'bash', startedAt: 2_000, timeSeconds: 1 },
      { index: 3, kind: 'user', text: 'unknown', timeSeconds: 0 },
    ],
  }],
}] satisfies readonly TrajectoryTurnModel[]

describe('timeline projection', () => {
  it('uses equal-width operation slots and stable semantic lanes', () => {
    expect(deriveTrajectoryTimeline(turns)).toEqual({
      start: 0,
      end: 3,
      spans: [
        {
          index: 1, isError: false, kind: 'message', label: 'assistant',
          lane: 1, start: 0, end: 1,
        },
        {
          index: 2, isError: false, kind: 'tool', label: 'bash',
          lane: 2, start: 1, end: 2,
        },
        {
          index: 3, isError: false, kind: 'user', label: 'unknown',
          lane: 0, start: 2, end: 3,
        },
      ],
      turnBoundaries: [{ turn: 1, time: 0 }],
    })
  })

  it('ignores durations and idle gaps while retaining turn boundaries', () => {
    const separatedTurns = [
      {
        turn: 1,
        groups: [{
          title: 'Step 1',
          cells: [
            { index: 1, kind: 'message', text: 'first', startedAt: 1_000, timeSeconds: 1 },
            { index: 2, kind: 'tool', text: 'within-turn gap', startedAt: 4_000, timeSeconds: 1 },
          ],
        }],
      },
      {
        turn: 2,
        groups: [{
          title: 'Step 1',
          cells: [
            { index: 3, kind: 'message', text: 'after user idle', startedAt: 40_000, timeSeconds: 1 },
          ],
        }],
      },
    ] satisfies readonly TrajectoryTurnModel[]

    expect(deriveTrajectoryTimeline(separatedTurns)).toMatchObject({
      start: 0,
      end: 3,
      spans: [
        { index: 1, start: 0, end: 1 },
        { index: 2, start: 1, end: 2 },
        { index: 3, start: 2, end: 3 },
      ],
      turnBoundaries: [
        { turn: 1, time: 0 },
        { turn: 2, time: 2 },
      ],
    })
  })

  it('compresses every idle gap in duration mode while actual mode retains wall time', () => {
    const separatedTurns = [
      {
        turn: 1,
        groups: [{
          title: 'Step 1',
          cells: [
            { index: 1, kind: 'message', text: 'first', startedAt: 1_000, timeSeconds: 1 },
            { index: 2, kind: 'tool', text: 'within-turn gap', startedAt: 4_000, timeSeconds: 1 },
          ],
        }],
      },
      {
        turn: 2,
        groups: [{
          title: 'Step 1',
          cells: [
            { index: 3, kind: 'message', text: 'after user idle', startedAt: 40_000, timeSeconds: 1 },
          ],
        }],
      },
    ] satisfies readonly TrajectoryTurnModel[]

    expect(deriveTrajectoryTimeline(separatedTurns, 'duration')).toMatchObject({
      start: 1_000,
      end: 4_000,
      spans: [
        { index: 1, start: 1_000, end: 2_000 },
        { index: 2, start: 2_000, end: 3_000 },
        { index: 3, start: 3_000, end: 4_000 },
      ],
      turnBoundaries: [
        { turn: 1, time: 1_000 },
        { turn: 2, time: 3_000 },
      ],
    })
    expect(deriveTrajectoryTimeline(separatedTurns, 'actual')).toMatchObject({
      start: 1_000,
      end: 41_000,
      spans: [
        { index: 1, start: 1_000, end: 2_000 },
        { index: 2, start: 4_000, end: 5_000 },
        { index: 3, start: 40_000, end: 41_000 },
      ],
    })
  })

  it('projects between-turn compaction without inventing a turn boundary', () => {
    const withStandaloneCompaction = [
      {
        turn: 1,
        groups: [{
          title: 'Step 1',
          cells: [{ index: 1, kind: 'message', text: 'before', timeSeconds: 0 }],
        }],
      },
      {
        turn: null,
        groups: [{
          title: 'Compaction 3',
          cells: [{ index: 2, kind: 'compacted', text: 'summary', timeSeconds: 0 }],
        }],
      },
      {
        turn: 2,
        groups: [{
          title: 'Step 1',
          cells: [{ index: 3, kind: 'message', text: 'after', timeSeconds: 0 }],
        }],
      },
    ] satisfies readonly TrajectoryTurnModel[]

    expect(deriveTrajectoryTimeline(withStandaloneCompaction)).toMatchObject({
      spans: [
        { index: 1, start: 0, end: 1 },
        { index: 2, start: 1, end: 2 },
        { index: 3, start: 2, end: 3 },
      ],
      turnBoundaries: [
        { turn: 1, time: 0 },
        { turn: 2, time: 2 },
      ],
    })
  })

  it('produces no model for empty input', () => {
    expect(deriveTrajectoryTimeline([])).toBeNull()
  })
})
