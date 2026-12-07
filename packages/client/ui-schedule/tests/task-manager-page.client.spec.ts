// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import { TaskManagerPage } from '../src/client/TaskManagerPage.ts'
import { createEditorStore } from '../src/client/editor-store.ts'
import type { CatalogSnapshot } from '../src/client/catalog-source.ts'
import { mountNative, input, settle } from './native.ts'

const t = (key: string, params?: Record<string, unknown>): string => {
  if (key === 'time.locale') return 'en'
  return params === undefined ? `[${key}]` : `[${key}:${JSON.stringify(params)}]`
}
const record = (id: string, title: string, status: 'active' | 'paused' | 'ended' = 'active') => ({
  kind: 'at', id, title, prompt: `Prompt for ${id}`,
  scheduledAt: '2026-01-12T09:00:00.000Z', target: { kind: 'new', create: {} },
  status, involvedSessionIds: [],
})
const snapshot = (records: readonly unknown[]): CatalogSnapshot<never> => ({
  records: records as never, status: 'ready', deleting: [], settled: true, readRequest: 1, readSettled: 1,
})

function pageProps(records: readonly unknown[], overrides: Record<string, unknown> = {}) {
  const editor = createEditorStore().create()
  return {
    sources: {
      catalog: Atom.make(snapshot(records)),
      sessions: Atom.make({ ids: [], byId: {}, pinnedSessionIds: [], archivedSessionIds: [] }),
      workspaces: Atom.make({ items: [] }),
    },
    store: Atom.make(editor.getSnapshot()),
    actions: editor.actions,
    t,
    onNewTask: () => { },
    onUseRecommendation: () => { },
    onClearEnded: async () => { },
    onCreateTask: async () => ({ failed: 'host.createError' }),
    onRetry: async () => { },
    onDelete: async () => 'deleted',
    loadHistory: async () => ({ ok: true, value: { records: [], earlierRecordsUnavailable: false, earlierRecordsPruned: false,
      retention: { days: 30, records: 500 } } }),
    onOpenSession: () => { },
    hostActions: { edit: async () => 'saved', run: async () => 'queued', loadNewSessionInterval: async () => 60 },
    ...overrides,
  }
}
let dispose: (() => void) | undefined
afterEach(async () => { await dispose?.(); dispose = undefined; document.body.innerHTML = '' })

describe('TaskManagerPage', () => {
  it('renders the active task catalog and switches status filters', async () => {
    const mounted = await mountNative(TaskManagerPage, pageProps([
      record('a', 'Weekly report'), record('b', 'Paused digest', 'paused'),
    ]))
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('Weekly report')
    expect(mounted.container.textContent).not.toContain('Paused digest')
    const paused = [...mounted.container.querySelectorAll('button')].find(button => button.textContent === '[status.paused]')
    paused?.click()
    await settle()
    expect(mounted.container.textContent).toContain('Paused digest')
  })

  it('filters rows by the search query', async () => {
    const mounted = await mountNative(TaskManagerPage, pageProps([
      record('a', 'Weekly report'), record('b', 'Daily digest'),
    ]))
    dispose = mounted.dispose
    await settle()
    const search = mounted.container.querySelector('input[type="search"]')
    input(search as Element, 'digest')
    await settle()
    expect(mounted.container.textContent).not.toContain('Weekly report')
    expect(mounted.container.textContent).toContain('Daily digest')
  })

  it('starts a new conversation from the primary action', async () => {
    const onNewTask = vi.fn()
    const mounted = await mountNative(TaskManagerPage, pageProps([record('a', 'Weekly report')], { onNewTask }))
    dispose = mounted.dispose
    await settle()
    const action = [...mounted.container.querySelectorAll('button')].find(button => button.textContent === '[new.action]')
    action?.click()
    expect(onNewTask).toHaveBeenCalled()
  })

  it('opens one task in the shared detail and pauses it', async () => {
    const edit = vi.fn(async () => 'saved' as const)
    const mounted = await mountNative(TaskManagerPage, pageProps([record('a', 'Weekly report')], {
      hostActions: { edit, run: async () => 'queued' as const, loadNewSessionInterval: async () => 60 },
    }))
    dispose = mounted.dispose
    await settle()
    const row = mounted.container.querySelector('[aria-label="Weekly report"]')
    ;(row as HTMLElement).click()
    await settle()
    expect(mounted.container.textContent).toContain('[detail.rule]')
    const pause = mounted.container.querySelector('[aria-label="[host.pause]"]')
    ;(pause as HTMLElement).click()
    await settle()
    expect(edit).toHaveBeenCalledWith(expect.objectContaining({ id: 'a', action: 'update', patch: { active: false } }))
  })

  it('offers recommendations when no active task exists and prefills a Session', async () => {
    const onUseRecommendation = vi.fn()
    const mounted = await mountNative(TaskManagerPage, pageProps([], { onUseRecommendation }))
    dispose = mounted.dispose
    await settle()
    const tile = mounted.container.querySelector('[aria-label="[recommend.dailyBrief.title]"]')
    ;(tile as HTMLElement).click()
    expect(onUseRecommendation).toHaveBeenCalledWith('[recommend.dailyBrief.prompt]')
  })

  it('opens manual creation with the rule editor', async () => {
    const mounted = await mountNative(TaskManagerPage, pageProps([]))
    dispose = mounted.dispose
    await settle()
    const menuTrigger = mounted.container.querySelector('[aria-label="[host.createMethod]"]')
    ;(menuTrigger as HTMLElement).click()
    await settle()
    const manual = mounted.container.querySelector('[data-menu-item-id="manual"]') as HTMLElement | null
    expect(manual).not.toBeNull()
    manual?.click()
    await settle()
    expect(mounted.container.querySelector('fieldset')).not.toBeNull()
    expect(mounted.container.textContent).toContain('[host.manualCreate]')
  })
})
