// @vitest-environment jsdom
/** Composer task strip: active plan, progress, toggle, and draft removal. */
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TaskDock } from '../src/client/TaskDock.ts'
import { en } from '../src/client/locales.ts'
import { createViewStore } from '../src/client/store.ts'
import type { ViewState } from '../src/client/store.ts'
import { taskId, treeId, treeSchema } from '../src/records.ts'
import type { TimelineView } from '../src/records.ts'
import { patchTasks } from '../src/tasks.ts'
import { Screen } from './screen.ts'

afterEach(() => { document.body.replaceChildren() })

const tree = treeSchema.parse({
  id: 'release', title: 'Prepare the release', description: '', createdAt: 1,
  tasks: patchTasks([], [
    { id: taskId.parse('code'), title: 'Review code', status: 'done', timeShare: 1 },
    { id: taskId.parse('checks'), title: 'Check the release', status: 'active', timeShare: 3, done: [1, 2] },
  ], 1, 10),
})
const view: TimelineView = {
  annotations: [], activeTreeId: tree.id, reports: [], error: null,
  trees: [treeSchema.parse({ ...tree, id: 'older', title: 'Earlier plan' }), tree],
}
const state: ViewState = {
  tree: treeId.parse('older'), collapsed: {}, drafts: {}, zoom: null, level: null, scrollMs: 0, scrollLeft: 0,
  anchor: null, historyReport: undefined, tab: 'timeline', historyOpen: false,
  details: { tasks: [], timeline: [] },
}
const source = <T>(value: T) => ({ getSnapshot: () => value, subscribe: () => () => {} })

const settingsSource = (decimals: 0 | 1 | 2 | 3, segmented: boolean) =>
  source({ value: { progressDecimals: decimals, segmentedProgress: segmented } })

async function bench(options: { decimals?: 0 | 1 | 2 | 3; segmented?: boolean; draft?: boolean; stored?: TimelineView | null } = {}) {
  const update = vi.fn()
  const toggleSidebar = vi.fn()
  const removeTree = vi.fn().mockResolvedValue({ action: 'remove', removed: true, notified: false, draft: true })
  const atoms = new SnapshotAtoms()
  const handle = createViewStore().create()
  handle.actions.update(state)
  const props = {
    sessionId: 'session',
    store: atoms.of(handle),
    actions: { update, toggle: vi.fn(), forgetTree: vi.fn(), open: vi.fn(), draft: vi.fn() },
    sources: {
      settings: atoms.of(settingsSource(options.decimals ?? 2, options.segmented ?? false)),
      session: atoms.of(source({
        blank: options.draft ?? false, running: false, awaitingFirstTurn: false, pendingSubmissions: [],
      })),
    },
    keyedSources: { projection: () => atoms.of(source(options.stored === undefined ? view : options.stored)) },
    toggleSidebar,
    removeTree,
    t: (key: keyof typeof en) => en[key],
  } as never
  const mounted = await mountComponent(TaskDock, props)
  await settle()
  const screen = new Screen(mounted.container)
  const setSettings = async (decimals: 0 | 1 | 2 | 3, segmented: boolean): Promise<void> => {
    mounted.setProps({
      ...(props as object),
      sources: { ...(props as { sources: object }).sources, settings: atoms.of(settingsSource(decimals, segmented)) },
    } as never)
    await settle()
  }
  return { mounted, screen, update, toggleSidebar, removeTree, setSettings }
}

describe('the composer task strip', () => {
  it('shows the active tree and weighted progress, independent of the sidebar selection', async () => {
    const b = await bench()
    expect(b.screen.getByRole('region', { name: en.tasks })).toBeTruthy()
    expect(b.screen.getByText('Prepare the release')).toBeTruthy()
    const bar = b.screen.getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('62.50')
    expect(b.mounted.container.querySelector('.timeline-dock-percent')?.textContent).toBe('62.50%')
  })

  it('opens the active tree in the Task Tree tab and clears an older tree detail state', async () => {
    const b = await bench()
    b.screen.getByRole('region', { name: en.tasks }).querySelector('.timeline-dock-bar')?.dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    )
    await settle()
    expect(b.update).toHaveBeenCalledWith({ tree: tree.id, tab: 'tasks', details: { ...state.details, tasks: [] } })
    expect(b.toggleSidebar).toHaveBeenCalledWith(false)
  })

  it('updates the dock breakdown when the display setting changes', async () => {
    const b = await bench({ segmented: false })
    expect(b.mounted.container.querySelectorAll('[data-part]').length).toBe(0)
    await b.setSettings(2, true)
    expect(b.mounted.container.querySelectorAll('[data-part]').length).toBeGreaterThan(0)
  })

  it('keeps draft removal separate and hides when no tree is active', async () => {
    const b = await bench({ draft: true })
    const remove = b.screen.getByRole('button', { name: en.removeDraftTree })
    remove.click()
    await settle()
    expect(b.removeTree).toHaveBeenCalledWith(tree.id)
    const empty = await bench({ stored: null })
    expect(empty.screen.queryByRole('region', { name: en.tasks })).toBeNull()
  })
})
