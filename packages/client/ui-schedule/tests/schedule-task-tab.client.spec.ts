// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { Atom } from 'effect/reactivity'
import { ScheduleTaskTab } from '../src/client/ScheduleTaskTab.ts'
import { ScheduleTaskTabTitle } from '../src/client/ScheduleTaskTabTitle.ts'
import { createEditorStore } from '../src/client/editor-store.ts'
import { TaskTabBindings } from '../src/client/task-tab-bindings.ts'
import type { CatalogSnapshot } from '../src/client/catalog-source.ts'
import { mountNative, settle } from './native.ts'

const t = (key: string): string => key === 'time.locale' ? 'en' : key === 'time.locale' ? 'en' : `[${key}]`
const record = {
  kind: 'at', id: 'task-1', title: 'Weekly report', prompt: 'Write the report.',
  scheduledAt: '2026-01-12T09:00:00.000Z', target: { kind: 'new', create: {} },
  status: 'active', involvedSessionIds: [],
}
const catalog: CatalogSnapshot<never> = {
  records: [record] as never, status: 'ready', deleting: [], settled: true, readRequest: 1, readSettled: 1,
}
const tabInfo = {
  sidebar: { expanded: true, fullscreen: false },
  panel: { id: 'pane-1', isFloating: false },
  tab: {
    id: 'tab-1', kind: 'scheduleTask', contentId: 'task-1',
    navigation: { params: { sessionId: 'session-1', id: 'task-1' }, revision: 1 },
    visible: true, signal: new AbortController().signal,
    actions: { close: () => { } },
  },
}
let dispose: (() => void) | undefined
afterEach(async () => { await dispose?.(); dispose = undefined; document.body.innerHTML = '' })

function faces() {
  const editor = createEditorStore().create()
  const taskBindings = new TaskTabBindings(() => ['tab-1'])
  return {
    sources: {
      catalog: Atom.make(catalog),
      sessions: Atom.make({ ids: [], byId: {}, pinnedSessionIds: [], archivedSessionIds: [] }),
      workspaces: Atom.make({ items: [] }),
      tabInfo: Atom.make(tabInfo),
    },
    store: Atom.make(editor.getSnapshot()),
    actions: editor.actions,
    taskBindings,
    sessionId: 'session-1',
    tab: tabInfo.tab,
    t,
    onRetry: async () => { },
    onDelete: async () => 'deleted',
    loadHistory: async () => ({ ok: true, value: { records: [], earlierRecordsUnavailable: false, earlierRecordsPruned: false,
      retention: { days: 30, records: 500 } } }),
    onOpenSession: () => { },
    hostActions: {
      edit: async () => 'saved', run: async () => 'queued', loadNewSessionInterval: async () => 60,
    },
  }
}

describe('ScheduleTaskTabTitle', () => {
  it('names the task the tab shows', async () => {
    const mounted = await mountNative(ScheduleTaskTabTitle, faces())
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('Weekly report')
  })
})

describe('ScheduleTaskTab', () => {
  it('renders the same detail the Tasks page shows and offers both views', async () => {
    const mounted = await mountNative(ScheduleTaskTab, faces())
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('Weekly report')
    expect(mounted.container.querySelector('[role="tablist"]')).not.toBeNull()
    expect(mounted.container.querySelectorAll('[role="tab"]')).toHaveLength(2)
  })

  it('reports a missing task once a later read confirms it', async () => {
    const props = faces()
    const empty: CatalogSnapshot<never> = { ...catalog, records: [], readSettled: 2 }
    props.sources.catalog = Atom.make(empty)
    const mounted = await mountNative(ScheduleTaskTab, props)
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('[detail.missing]')
  })
})
