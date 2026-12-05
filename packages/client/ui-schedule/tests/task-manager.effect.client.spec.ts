// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { Effect, Exit } from 'effect'
import { Scope } from 'effect'
import { BrowserHost } from '@effect/ui/html'

import { TaskManagerPageEffect } from '../src/client/TaskManagerPage.component.ts'
import type { TaskManagerPageEffectProps, TaskManagerRecordLike } from '../src/client/TaskManagerPage.component.ts'
import { TaskManagerIconEffect } from '../src/client/TaskManagerIcon.component.ts'
import type { TaskManagerKey } from '../src/client/task-manager-locales.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import cssPage from '../src/client/TaskManagerPage.module.css'

const LABELS: Partial<Record<TaskManagerKey, string>> = {
  'title': 'Automation tasks',
  'host.create': 'Create',
  'host.createMethod': 'Choose a creation method',
  'host.manualCreate': 'Create manually',
  'new.action': 'New',
  'statusFilter.label': 'Task status',
  'statusFilter.all': 'All',
  'status.active': 'Enabled',
  'status.paused': 'Paused',
  'status.ended': 'Ended',
  'search.label': 'Search tasks',
  'search.placeholder': 'Search automation tasks',
  'search.clear': 'Clear search',
  'empty.action': 'New automation task',
  'list.label': 'Task catalog',
  'list.loading': 'Loading automation tasks…',
  'list.error': 'Could not load automation tasks.',
  'list.retry': 'Retry',
  'list.empty': 'No tasks yet. Tasks created in your sessions appear here.',
  'list.emptyActive': 'No active automation tasks',
  'list.emptyPaused': 'No paused automation tasks',
  'list.emptyInactive': 'No ended automation tasks',
  'list.noMatches': 'No matching tasks',
  'list.nextPrefix': 'Next ',
  'time.locale': 'en',
  'frequency.once': 'Once',
}

const t = ((key: TaskManagerKey, params?: Record<string, string | number>) => {
  const label = LABELS[key] ?? (key as string)
  return params === undefined
    ? label
    : label.replace(/\{(\w+)\}/g, (hit, name: string) =>
      String(params[name as keyof typeof params] ?? hit))
}) as unknown as TranslateNS<'schedule.manager'>

const record: TaskManagerRecordLike = {
  kind: 'at',
  id: 'task-1' as TaskManagerRecordLike['id'],
  title: 'Weekly report',
  prompt: 'Write the weekly report.',
  scheduledAt: '2026-01-12T09:00:00.000Z',
  target: { kind: 'new' } as TaskManagerRecordLike['target'],
  involvedSessionIds: [],
  status: 'active',
}

const pausedRecord: TaskManagerRecordLike = {
  ...record,
  id: 'task-2' as TaskManagerRecordLike['id'],
  title: 'Paused digest',
  prompt: 'Send the paused digest.',
  status: 'paused',
}

const props: TaskManagerPageEffectProps = {
  records: [record, pausedRecord],
  status: 'ready',
  t,
  onNewTask: () => { },
  onUseRecommendation: () => { },
  onRetry: () => Promise.resolve(),
}

let scopes: Scope.Closeable[] = []

async function mount(
  component: unknown,
  mountProps: unknown,
  key: string,
): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  scopes.push(scope)
  await new Promise<void>((resolve) => {
    Effect.runFork(
      Effect.provideService(
        Effect.gen(function*() {
          yield* BrowserHost.mountEffect(component as never, mountProps as never, container, {
            head: false,
            key: `${key}-${scopes.length}`,
          })
          yield* Effect.never
        }) as Effect.Effect<void, never, Scope.Scope>,
        Scope.Scope,
        scope,
      ),
    )
    setTimeout(resolve, 80)
  })
  for (let i = 0; i < 50 && container.firstElementChild === null; i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const root = container.firstElementChild
  if (root === null) {
    throw new Error(`mount ${key} produced no root element`)
  }
  return root as HTMLElement
}

describe('TaskManagerPageEffect (panel registrant twin)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(() => {
    for (const scope of scopes) Effect.runSync(Scope.close(scope, Exit.void))
    scopes = []
    document.body.innerHTML = ''
  })

  it('renders the page shell with the React DOM shape and class names', async () => {
    const root = await mount(TaskManagerPageEffect, props, 'schedule-shell')
    expect(root.getAttribute('data-testid')).toBe('task-manager-page')
    expect(root.className).toBe(cssPage.page!)
    expect(root.querySelector(`.${cssPage.pageHeading!.split(' ')[0]!} h1`)?.textContent).toBe('Automation tasks')
    const tabs = root.querySelectorAll(`.${cssPage.filterTab!.split(' ')[0]!}`)
    expect(tabs.length).toBe(4)
    const searchInput = root.querySelector(`.${cssPage.searchField!.split(' ')[0]!} input`)
    expect(searchInput?.getAttribute('placeholder')).toBe('Search automation tasks')
  })

  it('renders active rows with the next-run metadata and keeps paused rows marked', async () => {
    const root = await mount(TaskManagerPageEffect, props, 'schedule-rows')
    const rows = root.querySelectorAll(`li > .${cssPage.row!.split(' ')[0]!}`)
    expect(rows.length).toBe(1)
    expect(rows[0]!.getAttribute('aria-label')).toBe('Weekly report')
    expect(rows[0]!.className).not.toContain(cssPage.selectedRow!.split(' ')[0]!)
    expect(rows[0]!.querySelector(`.${cssPage.nextRunRelative!.split(' ')[0]!}`)).not.toBeNull()
    const paused = await mount(TaskManagerPageEffect, { ...props, records: [pausedRecord] }, 'schedule-rows-paused')
    const allTab = [...paused.querySelectorAll('button[aria-pressed]')].find(button => button.textContent === 'All')!
    allTab.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    const pausedRows = paused.querySelectorAll(`li > .${cssPage.row!.split(' ')[0]!}`)
    expect(pausedRows.length).toBe(1)
    expect(pausedRows[0]!.className).toContain(cssPage.endedRow!.split(' ')[0]!)
    expect(pausedRows[0]!.querySelector(`.${cssPage.metadata!.split(' ')[0]!}`)?.textContent).toBe('Paused')
  })

  it('selects a row on click and clears the selection on Escape', async () => {
    const root = await mount(TaskManagerPageEffect, props, 'schedule-select')
    const row = root.querySelector(`li > .${cssPage.row!.split(' ')[0]!}`) as HTMLButtonElement
    expect(row.className).not.toContain(cssPage.selectedRow!.split(' ')[0]!)
    row.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    const selected = root.querySelector(`li > .${cssPage.row!.split(' ')[0]!}`) as HTMLButtonElement
    expect(selected.className).toContain(cssPage.selectedRow!.split(' ')[0]!)
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    const cleared = root.querySelector(`li > .${cssPage.row!.split(' ')[0]!}`) as HTMLButtonElement
    expect(cleared.className).not.toContain(cssPage.selectedRow!.split(' ')[0]!)
  })

  it('filters by status and searches by substring across name and prompt', async () => {
    const root = await mount(TaskManagerPageEffect, props, 'schedule-filter')
    const pausedTab = [...root.querySelectorAll('button')]
      .find(button => button.getAttribute('aria-pressed') !== null && button.textContent === 'Paused')!
    pausedTab.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    let rows = root.querySelectorAll(`li > .${cssPage.row!.split(' ')[0]!}`)
    expect(rows.length).toBe(1)
    expect(rows[0]!.className).toContain(cssPage.endedRow!.split(' ')[0]!)
    const input = root.querySelector(`.${cssPage.searchField!.split(' ')[0]!} input`) as HTMLInputElement
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, 'weekly report')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    const allTab = [...root.querySelectorAll('button')]
      .find(button => button.getAttribute('aria-pressed') !== null && button.textContent === 'All')!
    allTab.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    rows = root.querySelectorAll(`li > .${cssPage.row!.split(' ')[0]!}`)
    expect(rows.length).toBe(1)
    expect(rows[0]!.getAttribute('aria-label')).toBe('Weekly report')
  })

  it('shows the filter-specific empty state and fires NewTask from it', async () => {
    const onNewTask = vi.fn()
    const root = await mount(TaskManagerPageEffect, { ...props, records: [], onNewTask }, 'schedule-empty')
    const empty = root.querySelector(`.${cssPage.empty!.split(' ')[0]!}`)
    expect(empty).not.toBeNull()
    expect(empty!.querySelector('h2')?.textContent).toBe('No active automation tasks')
    const emptyButton = [...(empty!.querySelectorAll('button'))]
      .find(button => button.textContent === 'New automation task')!
    emptyButton.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(onNewTask).toHaveBeenCalledTimes(1)
  })

  it('renders the loading state while the catalog query is pending', async () => {
    const root = await mount(TaskManagerPageEffect, { ...props, records: [], status: 'loading' }, 'schedule-loading')
    expect(root.querySelector(`.${cssPage.empty!.split(' ')[0]!}`)?.getAttribute('aria-label'))
      .toBe('Loading automation tasks…')
    expect(root.querySelector('ul')?.getAttribute('aria-busy')).toBe('true')
  })
})

describe('TaskManagerIconEffect (panel-list icon twin)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(() => {
    for (const scope of scopes) Effect.runSync(Scope.close(scope, Exit.void))
    scopes = []
    document.body.innerHTML = ''
  })

  it('renders the decorative clock glyph sized by the owner seat', async () => {
    const root = await mount(TaskManagerIconEffect, { size: 18 }, 'schedule-icon')
    expect(root.tagName.toLowerCase()).toBe('svg')
    expect(root.getAttribute('width')).toBe('18')
    expect(root.getAttribute('height')).toBe('18')
    expect(root.getAttribute('data-icon')).toBe('dsw-icon-clock-outline-regular')
    expect(root.getAttribute('aria-hidden')).toBe('true')
    expect(root.querySelector('use')?.getAttribute('href')).toBe('#dsw-icon-clock-outline-regular')
  })
})
