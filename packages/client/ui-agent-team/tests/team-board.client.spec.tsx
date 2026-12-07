// @vitest-environment jsdom
/** Shared tasks section: rows, expansion, ordering, folding, progress, and hover details. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TeamProjection, TeamTaskId, TeamTaskView as TeamTask } from '@deepseek-ai/dsh-agent-team/client'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { TeamBoard, TeamProgress, type TeamBoardProps, type TeamProgressProps } from '../src/client/TeamBoard.ts'
import { createTeamBoardStore } from '../src/client/team-board-store.ts'
import { en, zh } from '../src/client/locales.ts'
import type { PanelDetailsProps, PanelFoldProps } from '@deepseek-ai/dsh-client-ui-session-panel/client'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const SESSION = 'root-session-id' as SessionId
const WORKER = 'worker-id' as SessionId
const NESTED = 'nested-id' as SessionId
const TASK_1 = 'task-1' as TeamTaskId
const TASK_2 = 'task-2' as TeamTaskId
const task: TeamTask = {
  id: TASK_1,
  revision: 1,
  subject: 'Implement runtime',
  description: 'Build the Team runtime',
  status: 'in_progress',
  ownerId: SESSION,
  ownerName: 'lead',
  blockedBy: [],
  writeScopes: ['src'],
  ready: false,
  writeScopeWarnings: ['write scopes overlap with task-2'],
}
const team: TeamProjection = { enabled: true, tasks: [task] }
type Projections = SessionListState['projectionsBySession']

function summary(id: SessionId, title?: string): SessionSummary {
  return {
    id, ...(title === undefined ? {} : { title }), displayTitle: title ?? id,
    running: false, retainedBy: {}, blank: false, updatedAt: 0,
  }
}

/** One Session's board store, as the registration mints it. */
type BoardStore = ReturnType<ReturnType<typeof createTeamBoardStore>['create']>

/** The Session panel's Factories as this suite renders them: fold control and row details. */
function renderPanelFactory(h: Html.H<unknown>, name: string, input: object): View.Content<unknown> {
  if (name === 'conversation.session.panel.details') {
    const { title, lines = [], status, facts = [] } = input as PanelDetailsProps
    return h.div.attr('data-session-panel-details', '').children(
      title === undefined ? null : h.div.children(title),
      ...lines.map((line, index) => h.div.key(`line-${index}`).children(line)),
      status === undefined ? null : h.div.attr('data-state', status.state).children(status.label),
      facts.length === 0 ? null : h.div.children(
        ...facts.map(fact => h.span.key(fact.kind).attr('data-fact', fact.kind).children(fact.label)),
      ),
    )
  }
  const fold = input as PanelFoldProps
  return h.button.attr('type', 'button').attr('data-fold', '')
    .attr('aria-expanded', fold.expanded ? 'true' : 'false').attr('aria-label', fold.name)
    .on('click', () => { fold.onToggle(); return undefined }).children(fold.label)
}

function bench(options: {
  projections?: Projections
  sessionId?: SessionId
  byId?: Record<SessionId, SessionSummary>
  value?: TeamProjection
  store?: BoardStore
} = {}) {
  const sessionId = options.sessionId ?? SESSION
  const byId = options.byId ?? { [SESSION]: summary(SESSION) }
  const sessions = createSnapshotStore<SessionListState>({
    ids: Object.keys(byId) as SessionId[], byId, phase: 'ready',
    projectionsBySession: options.projections ?? { [SESSION]: { state: 'ready', error: null, values: { agentTeam: options.value ?? team } } },
  })
  const projection: ObservableSnapshot<TeamProjection | undefined> = {
    getSnapshot: () => sessions.getSnapshot().projectionsBySession[sessionId]?.values.agentTeam,
    subscribe: listener => sessions.subscribe(listener),
  }
  const store = options.store ?? createTeamBoardStore().create()
  const props = {
    sessionId,
    keyedSources: { projection: () => projection },
    store, actions: store.actions, renderFactorySlot: renderPanelFactory,
    t: makeTranslate(zh, commonZh),
  } as unknown as TeamBoardProps
  return { props, sessions, projection, store }
}

async function setProjectionSnapshot(
  sessions: ReturnType<typeof bench>['sessions'], sessionId: SessionId, snapshot: Projections[SessionId],
): Promise<void> {
  const current = sessions.getSnapshot()
  sessions.set({ ...current, projectionsBySession: { ...current.projectionsBySession, [sessionId]: snapshot } })
  await settle()
}

async function setProjection(
  sessions: ReturnType<typeof bench>['sessions'], sessionId: SessionId, value: TeamProjection,
): Promise<void> {
  await setProjectionSnapshot(sessions, sessionId, { state: 'ready', error: null, values: { agentTeam: value } })
}

function row(subject = task.subject, container: ParentNode = document): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLElement>('[data-team-task]')]
    .find(item => new RegExp(subject, 'u').test(item.querySelector('button')?.textContent ?? ''))
  if (found === undefined) throw new Error(`no task row for ${subject}`)
  return found.querySelector('button')!
}

function ownerValue(): string | null {
  return document.querySelector('[data-team-task-owner] span:last-child')?.textContent ?? null
}

function hasText(container: ParentNode, text: string): boolean {
  return [...container.querySelectorAll('*')].some(node => node.textContent === text)
}

function shownTasks(): (string | null)[] {
  return [...document.querySelectorAll('[data-team-task]')].map(item => item.getAttribute('data-team-task'))
}

function fold(): HTMLElement | null {
  return document.querySelector('[data-fold]')
}

function taskButtons(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>('[data-team-panel] [data-team-task] button')]
}

function enableTooltips(): void {
  class TooltipObserver implements ResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void {
      const size = { inlineSize: 160, blockSize: 30 }
      this.callback([{
        target, borderBoxSize: [size], contentBoxSize: [size], devicePixelContentBoxSize: [size], contentRect: new DOMRect(),
      }], this)
    }
    unobserve(): void {}
    disconnect(): void {}
  }
  vi.stubGlobal('ResizeObserver', TooltipObserver)
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
}

/** The text the progress beside the section title renders for these props. */
async function progressText(props: TeamBoardProps): Promise<string> {
  const progress = { keyedSources: props.keyedSources, t: props.t } as TeamProgressProps
  const mount = await mountComponent(TeamProgress as never, progress as never)
  const text = mount.container.textContent ?? ''
  await mount.dispose()
  return text
}

describe('TeamBoard', () => {
  it('leaves the title to the panel and shows compact initially closed rows', async () => {
    const b = bench()
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    expect(mount.container.querySelector('h1, h2, h3, h4, h5, h6')).toBeNull()
    expect(taskButtons()).toEqual([row()])
    expect(row().getAttribute('aria-expanded')).toBe('false')
    expect(row().textContent).toBe(task.subject)
    expect(row().querySelector(`[role="img"][aria-label="${zh['status.in_progress']}"]`)).toBeTruthy()
    expect(row().querySelector('[data-state="ongoing"]')).toBeTruthy()
    expect(row().querySelector('[data-icon="dsw-icon-chevron-down-outline-regular"]')).toBeTruthy()
    expect(mount.container.textContent).not.toContain(task.description)
    expect(mount.container.textContent).not.toContain(zh.owner)
    expect(fold()).toBeNull()
    await mount.dispose()
  })

  it('expands the full description before the owner and keeps only one task open', async () => {
    const longSubject = 'A complete subject that must remain readable when the task is expanded'
    const description = 'First line\n'.repeat(30) + 'Final description line'
    const b = bench({ value: { ...team, tasks: [
      { ...task, subject: longSubject, description },
      { ...task, id: TASK_2, subject: 'Review implementation', ownerId: WORKER, ownerName: 'worker' },
    ] } })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    const first = row(longSubject)
    first.click()
    await settle()
    expect(first.getAttribute('aria-expanded')).toBe('true')
    expect(row(longSubject)).toBe(first)
    const details = document.getElementById(first.getAttribute('aria-controls')!)!
    const owner = details.querySelector('[data-team-task-owner]')!
    expect(owner.tagName).toBe('P')
    expect(owner.textContent).toBe(`${zh.owner}: lead`)
    expect(ownerValue()).toBe('lead')
    const paragraphs = details.querySelectorAll('p')
    expect(paragraphs).toHaveLength(2)
    expect(paragraphs[0]?.textContent).toBe(description)
    expect(paragraphs[1]).toBe(owner)
    expect(details.querySelector('dl, dt, dd')).toBeNull()
    expect(mount.container.textContent).not.toContain(TASK_1)
    expect(mount.container.textContent).not.toContain('src')
    expect(mount.container.textContent).not.toContain(task.writeScopeWarnings[0]!)
    expect(taskButtons()).toHaveLength(2)
    row('Review implementation').click()
    await settle()
    expect(first.getAttribute('aria-expanded')).toBe('false')
    expect(ownerValue()).toBe('worker')
    expect(document.querySelectorAll('[data-team-task-details]')).toHaveLength(1)
    expect(mount.container.textContent).not.toContain(description)
    row('Review implementation').click()
    await settle()
    expect(ownerValue()).toBeNull()
    expect(taskButtons().every(button => button.getAttribute('aria-expanded') === 'false')).toBe(true)
    await mount.dispose()
  })

  it('lists tasks in progress, then pending, then completed, and excludes deleted tombstones from rows and counts', async () => {
    const b = bench({ value: { ...team, tasks: [
      { ...task, subject: 'Pending first', status: 'pending', ready: true },
      { ...task, id: TASK_2, subject: 'Completed second', status: 'completed' },
      { ...task, id: 'third' as TeamTaskId, subject: 'Active third' },
      { ...task, id: 'deleted' as TeamTaskId, subject: 'Deleted task', status: 'deleted' },
    ] } })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    expect(taskButtons().map(button => button.textContent)).toEqual(['Active third', 'Pending first', 'Completed second'])
    expect(await progressText(b.props)).toBe([
      b.props.t('progress.completed', { count: 1 }), b.props.t('progress.active', { count: 1 }), b.props.t('progress.pending', { count: 1 }),
    ].join('\u2002·\u2002'))
    expect(mount.container.textContent).not.toContain('Deleted task')
    expect(row('Pending first').querySelector('[data-state="idle"]')).toBeTruthy()
    expect(row('Completed second').querySelector('[data-state="done"]')).toBeTruthy()
    row('Completed second').click()
    await settle()
    expect(row('Completed second').getAttribute('aria-expanded')).toBe('true')
    expect(ownerValue()).toBe('lead')
    expect(hasText(mount.container, task.description)).toBe(true)
    await mount.dispose()
  })

  /** A task named by its id. */
  const named = (id: string, status: TeamTask['status']): TeamTask => ({ ...task, id: id as TeamTaskId, subject: id, status, ready: true })

  it('keeps source order within the tasks in progress and the pending ones, and lists the latest completed task first', async () => {
    const b = bench({ value: { ...team, tasks: [
      named('done-1', 'completed'), named('wait-1', 'pending'), named('run-1', 'in_progress'), named('done-2', 'completed'),
      named('wait-2', 'pending'), named('run-2', 'in_progress'),
    ] } })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    expect(shownTasks()).toEqual(['run-1', 'run-2', 'wait-1', 'wait-2', 'done-2', 'done-1'])
    // Six tasks show in full: folding would hold back one task for a control that takes a row itself.
    expect(fold()).toBeNull()
    await mount.dispose()
  })

  it('holds two tasks back from seven, behind a fold control that shows them and folds again', async () => {
    const tasks = [
      named('done-1', 'completed'), named('done-2', 'completed'), named('run-1', 'in_progress'), named('wait-1', 'pending'),
      named('wait-2', 'pending'), named('wait-3', 'pending'), named('wait-4', 'pending'),
    ]
    const b = bench({ value: { ...team, tasks } })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    expect(shownTasks()).toEqual(['run-1', 'wait-1', 'wait-2', 'wait-3', 'wait-4'])
    const control = fold() as HTMLElement
    expect([control.textContent, control.getAttribute('aria-label'), control.getAttribute('aria-expanded')])
      .toEqual(['显示其余 2 个', '显示其余 2 个（共享任务）', 'false'])
    // The control follows the list instead of joining it, so the list holds only tasks.
    expect(mount.container.querySelector('ul')!.contains(control)).toBe(false)
    control.click()
    await settle()
    expect(shownTasks()).toEqual(['run-1', 'wait-1', 'wait-2', 'wait-3', 'wait-4', 'done-2', 'done-1'])
    expect([fold()?.textContent, fold()?.getAttribute('aria-label'), fold()?.getAttribute('aria-expanded')]).toEqual(['收起', '收起（共享任务）', 'true'])
    fold()!.click()
    await settle()
    expect(shownTasks()).toHaveLength(5)
    // The progress beside the title counts every task, shown or held back.
    expect(await progressText(b.props)).toBe([
      b.props.t('progress.completed', { count: 2 }), b.props.t('progress.active', { count: 1 }), b.props.t('progress.pending', { count: 4 }),
    ].join('\u2002·\u2002'))
    await mount.dispose()
  })

  it('keeps the fold in the Session store while the section is unmounted', async () => {
    const store = createTeamBoardStore().create()
    const tasks = Array.from({ length: 8 }, (_, index) => named(`wait-${index}`, 'pending'))
    const first = await mountComponent(TeamBoard as never, bench({ value: { ...team, tasks }, store }).props as never)
    fold()!.click()
    await settle()
    expect(store.getSnapshot()).toEqual({ unfolded: true })
    await first.dispose()
    const second = await mountComponent(TeamBoard as never, bench({ value: { ...team, tasks }, store }).props as never)
    expect(shownTasks()).toHaveLength(8)
    expect(fold()?.getAttribute('aria-expanded')).toBe('true')
    await second.dispose()
  })

  it.each(Object.entries({ zh, en }))('names the fold control with its visible text first in %s', (_locale, copy) => {
    for (const label of [copy['list.more'].replace('{count}', '3'), copy['list.less']]) {
      expect(copy['list.foldName'].replace('{label}', label).startsWith(label)).toBe(true)
    }
  })

  it('announces blocked status without displaying readiness, dependencies, scopes, warnings, or task ids', async () => {
    const { ownerId: _ownerId, ownerName: _ownerName, ...unowned } = task
    const b = bench({ value: { ...team, tasks: [
      { ...unowned, status: 'pending', blockedBy: [TASK_2, 'missing' as TeamTaskId] },
      { ...task, id: TASK_2, subject: 'Prepare shared types', status: 'completed' },
    ] } })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    expect(row().querySelector(`[role="img"][aria-label="${zh.blocked}"]`)).toBeTruthy()
    expect(row().querySelector('[data-state="warning"]')).toBeTruthy()
    row().click()
    await settle()
    expect(ownerValue()).toBe(zh.unowned)
    const details = document.querySelector<HTMLElement>('[data-team-task-details]')!
    expect(details.textContent).toBe(`${task.description}${zh.owner}: ${zh.unowned}`)
    expect(details.querySelector('dl, dt, dd')).toBeNull()
    for (const metadata of [
      TASK_1, TASK_2, 'Prepare shared types', 'missing', 'src', task.writeScopeWarnings[0]!, zh.blocked,
    ]) expect(hasText(details, metadata)).toBe(false)
    expect(b.sessions.getSnapshot().projectionsBySession[SESSION]!.values.agentTeam?.tasks[0]).toEqual({
      ...unowned, status: 'pending', blockedBy: [TASK_2, 'missing' as TeamTaskId],
    })
    await mount.dispose()
  })

  it('keeps the pending glyph and shows only the owner when description is empty', async () => {
    const mount = await mountComponent(TeamBoard as never, bench({ value: { ...team, tasks: [{
      ...task, status: 'pending', ready: true, description: '', writeScopes: [], writeScopeWarnings: [],
    }] } }).props as never)
    row().click()
    await settle()
    expect(row().querySelector(`[role="img"][aria-label="${zh['status.pending']}"]`)).toBeTruthy()
    expect(row().querySelector('[data-state="idle"]')).toBeTruthy()
    expect(ownerValue()).toBe('lead')
    expect(document.querySelector('[data-team-task-details]')?.children).toHaveLength(1)
    expect(document.querySelector('[data-team-task-details] p:not([data-team-task-owner])')).toBeNull()
    await mount.dispose()
  })

  it('renders a saved owner path without loading its parent catalog', async () => {
    const b = bench({ value: { ...team, tasks: [{ ...task, ownerId: NESTED, ownerName: 'worker/checker' }] } })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    row().click()
    await settle()
    expect(ownerValue()).toBe('worker/checker')
    b.sessions.update((draft) => { draft.byId[NESTED] = { ...summary(NESTED), displayTitle: 'Display title' } })
    await settle()
    expect(ownerValue()).toBe('worker/checker')
    await mount.dispose()
  })

  it('uses the owner Session ID when the saved task has no name', async () => {
    const { ownerName: _ownerName, ...historical } = task
    const b = bench({ value: { ...team, tasks: [{ ...historical, ownerId: WORKER }] }, projections: {
      [SESSION]: { state: 'ready', error: null, values: {
        agentTeam: { ...team, tasks: [{ ...historical, ownerId: WORKER }] },
        subagentCatalog: [{ id: WORKER, createdAt: 0, mode: 'continuable', label: 'Worker', name: 'worker' }],
      } },
    } })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    row().click()
    await settle()
    expect(ownerValue()).toBe(WORKER)
    await mount.dispose()
  })

  it('hides retained tasks while Team is disabled and shows them when enabled', async () => {
    const b = bench()
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    await setProjection(b.sessions, SESSION, { ...team, enabled: false })
    expect(await progressText(b.props)).toBe('')
    expect(mount.container.querySelector('[data-team-panel]')).toBeNull()
    expect(mount.container.textContent).not.toContain(task.subject)
    await setProjection(b.sessions, SESSION, team)
    expect(row()).toBeTruthy()
    await mount.dispose()
  })

  it('accepts absent baselines, capability removal, empty tasks, and deleted-only snapshots', async () => {
    const b = bench({ projections: {} })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    expect(mount.container.querySelector('[data-team-panel]')).toBeNull()
    await setProjectionSnapshot(b.sessions, SESSION, { state: 'idle', error: null, values: { agentTeam: team } })
    expect(row()).toBeTruthy()
    await setProjectionSnapshot(b.sessions, SESSION, { state: 'idle', error: null, values: {} })
    expect(mount.container.querySelector('[data-team-panel]')).toBeNull()
    for (const tasks of [[], [{ ...task, status: 'deleted' as const }]]) {
      await setProjection(b.sessions, SESSION, { enabled: true, tasks })
      expect(mount.container.textContent).not.toContain(zh.empty)
      expect(mount.container.querySelector('h1, h2, h3, h4, h5, h6')).toBeNull()
      expect(mount.container.querySelector('button')).toBeNull()
      expect(mount.container.querySelector('[data-team-panel]')).toBeNull()
    }
    await mount.dispose()
  })

  it('reads only the current Session projection', async () => {
    const b = bench({ sessionId: WORKER })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    expect(mount.container.querySelector('[data-team-panel]')).toBeNull()
    await setProjection(b.sessions, WORKER, { ...team, tasks: [{ ...task, subject: 'Current task' }] })
    expect(row('Current task')).toBeTruthy()
    await setProjection(b.sessions, SESSION, { ...team, tasks: [{ ...task, subject: 'Other task' }] })
    expect(mount.container.textContent).not.toContain('Other task')
    await mount.dispose()
  })

  it('keeps failures beside valid tasks but shows only an alert without visible tasks', async () => {
    const b = bench({ value: { ...team, failure: 'revision is not contiguous' } })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    expect(mount.container.querySelector('[role="alert"]')!.textContent).toBe('任务记录无效：revision is not contiguous')
    expect(row()).toBeTruthy()
    for (const tasks of [[], [{ ...task, status: 'deleted' as const }]]) {
      await setProjectionSnapshot(b.sessions, SESSION, { state: 'ready', error: null, values: {
        agentTeam: { enabled: true, tasks, failure: 'invalid task' },
        subagentCatalog: [{ id: WORKER, createdAt: 0, mode: 'continuable', label: 'Worker' }],
      } })
      const alert = mount.container.querySelector('[role="alert"]')!
      expect(alert.textContent).toBe('任务记录无效：invalid task')
      expect(mount.container.querySelectorAll('[role="alert"]')).toHaveLength(1)
      expect(mount.container.textContent).toBe(alert.textContent)
      expect(mount.container.textContent).not.toContain(zh.empty)
      expect(await progressText(b.props)).toBe('')
    }
    await setProjection(b.sessions, SESSION, { enabled: false, tasks: [], failure: 'invalid task' })
    expect(mount.container.textContent).toBe('')
    expect(mount.container.querySelector('[data-team-panel]')).toBeNull()
    await mount.dispose()
  })

  it('renders nothing for empty or deleted-only tasks even when members exist', async () => {
    const b = bench()
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    for (const tasks of [[], [{ ...task, status: 'deleted' as const }]]) {
      await setProjectionSnapshot(b.sessions, SESSION, { state: 'ready', error: null, values: {
        agentTeam: { enabled: true, tasks },
        subagentCatalog: [{ id: WORKER, createdAt: 0, mode: 'continuable', label: 'Worker' }],
      } })
      expect(mount.container.textContent).toBe('')
      expect(mount.container.querySelector('[data-team-panel]')).toBeNull()
    }
    await mount.dispose()
  })

  it('keeps live updates and expansion tied to task identity without sorting or polling', async () => {
    const b = bench()
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    row().click()
    await settle()
    await setProjection(b.sessions, SESSION, { ...team, tasks: [
      { ...task, id: TASK_2, subject: 'New task', status: 'pending', ready: true },
      { ...task, status: 'completed', description: 'Updated details' },
    ] })
    expect(taskButtons().map(button => button.textContent)).toEqual(['New task', task.subject])
    expect(row().getAttribute('aria-expanded')).toBe('true')
    expect(row('New task').getAttribute('aria-expanded')).toBe('false')
    expect(hasText(mount.container, 'Updated details')).toBe(true)
    await setProjection(b.sessions, SESSION, { ...team, tasks: [{ ...task, status: 'deleted' }] })
    expect(mount.container.textContent).not.toContain('Updated details')
    await mount.dispose()
  })

  it('uses translated English progress and details without Show more or Show less controls', async () => {
    const b = bench()
    const mount = await mountComponent(TeamBoard as never, { ...b.props, t: makeTranslate(en) } as never)
    expect(await progressText({ ...b.props, t: makeTranslate(en) })).toBe(makeTranslate(en)('progress.active', { count: 1 }))
    row().click()
    await settle()
    expect(ownerValue()).toBe('lead')
    expect(document.querySelector('[data-team-task-owner]')?.textContent).toBe(`${en.owner}: lead`)
    expect(mount.container.textContent).not.toContain(TASK_1)
    expect(mount.container.textContent).not.toContain('Show more')
    expect(mount.container.textContent).not.toContain('Show less')
    await mount.dispose()
  })

  it('shows the clipped owner tooltip after 500ms of hover', async () => {
    vi.useFakeTimers()
    enableTooltips()
    const ownerId = '8c0404a0-4c67-48ab-9513-50b4a755d6de' as SessionId
    const { ownerName: _ownerName, ...historical } = task
    const b = bench({
      value: { ...team, tasks: [{ ...historical, ownerId }] },
    })
    const mount = await mountComponent(TeamBoard as never, b.props as never)
    row().click()
    await settle()
    await vi.advanceTimersByTimeAsync(20)
    const owner = [...mount.container.querySelectorAll<HTMLElement>('[data-team-task-owner] span')].find(node => node.textContent === ownerId && node.children.length === 0)!
    expect(owner.closest('[data-team-task-owner]')).not.toBeNull()
    const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(80)
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(80)
    owner.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }))
    await vi.advanceTimersByTimeAsync(500)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    owner.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', bubbles: true }))
    scrollWidth.mockImplementation(function (this: Element) { return this === owner ? 240 : 80 })
    owner.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }))
    await vi.advanceTimersByTimeAsync(499)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    const tooltip = document.querySelector('[role="tooltip"]')!
    expect(tooltip.textContent).toBe(ownerId)
    expect(mount.container.contains(tooltip)).toBe(false)
    expect(document.querySelectorAll('[data-team-task-owner]')).toHaveLength(1)
    row().click()
    await settle()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    expect(ownerValue()).toBeNull()
    await mount.dispose()
  })

  it('shows the subject, owner, description, and state in a hover card after 500ms, and none while the row is expanded', async () => {
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(any-hover: hover)' })))
    vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
    vi.useFakeTimers()
    const mount = await mountComponent(TeamBoard as never, bench().props as never)
    const button = row()
    await vi.advanceTimersByTimeAsync(20)
    const anchor = button
    const details = (): string[] | null => {
      const card = document.querySelector('[data-session-panel-details]')
      return card === null ? null : [...card.children].map(child => child.textContent ?? '')
    }
    anchor.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }))
    await vi.advanceTimersByTimeAsync(499)
    expect(details()).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(details()).toEqual([task.subject, '负责人：lead', task.description, '进行中'])
    // Expanding the row shows the same details in place, so the card closes and stays closed.
    button.click()
    await vi.advanceTimersByTimeAsync(200)
    expect(details()).toBeNull()
    anchor.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', bubbles: true }))
    anchor.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', bubbles: true }))
    await vi.advanceTimersByTimeAsync(500)
    expect(details()).toBeNull()
    await mount.dispose()
  })
})
