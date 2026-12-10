// @vitest-environment jsdom
/** Todo display acceptance: the plan strip and its projection-bound dock adapter. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { TodoItem } from '@deepseek-ai/dsh-tool-todo/client'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { TodoDockProps } from '../src/client/skeleton/TodoPanel.ts'
import { TodoDock, TodoPanel, todoDockEntry } from '../src/client/skeleton/TodoPanel.ts'
import { NS, zh } from '../src/client/locales.ts'
import { mountComponent, settle, type MountHandle } from './native.ts'

const t: TodoDockProps['t'] = makeTranslate(zh, commonZh)
const mounts: MountHandle[] = []
const text = (mount: MountHandle) => mount.container.textContent.replace(/\u2002/gu, ' ')

afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

const LIST: readonly TodoItem[] = [
  { content: '搭骨架', status: 'completed' },
  { content: '写组件', status: 'in_progress' },
  { content: '补测试', status: 'pending' },
]

const PARALLEL: readonly TodoItem[] = [
  { content: '搭骨架', status: 'completed' },
  { content: '写组件', status: 'in_progress' },
  { content: '跑后台构建', status: 'in_progress' },
  { content: '读源码', status: 'in_progress' },
  { content: '补测试', status: 'pending' },
]

async function panel(todos: readonly TodoItem[]) {
  const mount = await mountComponent(TodoPanel as never, { todos, t })
  mounts.push(mount)
  return mount
}

describe('TodoPanel', () => {
  it('renders no panel while the list is empty', async () => {
    const mount = await panel([])
    expect(mount.container.querySelector('[data-testid="todo-panel"]')).toBeNull()
  })

  it('starts collapsed with the per-status count summary visible', async () => {
    const mount = await panel(LIST)
    const header = mount.container.querySelector('button')!
    expect(mount.container.querySelector('[data-testid="todo-panel"]')).not.toBeNull()
    expect(mount.container.textContent).toContain('任务')
    expect(text(mount)).toContain('1 已完成 · 1 进行中 · 1 待处理')
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(mount.container.querySelector('ul')).toBeNull()
  })

  it('omits the completed segment while nothing is done yet', async () => {
    const mount = await panel([
      { content: '写组件', status: 'in_progress' },
      { content: '补测试', status: 'pending' },
    ])
    expect(text(mount)).toContain('1 进行中 · 1 待处理')
    expect(mount.container.textContent).not.toContain('已完成')
  })

  it('expands to show one row per item with its status glyph', async () => {
    const mount = await panel(LIST)
    mount.container.querySelector('button')!.click()
    await settle()
    expect(mount.container.querySelector('button')!.getAttribute('aria-expanded')).toBe('true')
    const items = [...mount.container.querySelectorAll('li')]
    expect(items.map(li => li.getAttribute('data-status'))).toEqual(['completed', 'in_progress', 'pending'])
    expect(items.map(li => li.querySelector('[data-state]')?.getAttribute('data-state')))
      .toEqual(['done', 'ongoing', 'idle'])
    expect([...mount.container.querySelectorAll('[role="img"]')].map(node => node.getAttribute('aria-label')))
      .toEqual(['已完成', '进行中', '待处理'])
  })

  it('collapse hides an expanded list; the header keeps the count summary', async () => {
    const mount = await panel(LIST)
    mount.container.querySelector('button')!.click()
    await settle()
    mount.container.querySelector('button')!.click()
    await settle()
    expect(mount.container.querySelector('ul')).toBeNull()
    expect(text(mount)).toContain('1 已完成 · 1 进行中 · 1 待处理')
    expect(mount.container.textContent).not.toContain('写组件')
  })

  it('counts every parallel active item', async () => {
    const mount = await panel(PARALLEL)
    mount.container.querySelector('button')!.click()
    await settle()
    const statuses = [...mount.container.querySelectorAll('li')].map(li => li.getAttribute('data-status'))
    expect(statuses.filter(status => status === 'in_progress')).toHaveLength(3)
    expect(text(mount)).toContain('1 已完成 · 3 进行中 · 1 待处理')
  })

  it('an all-completed list collapses the summary to the done count alone', async () => {
    const mount = await panel([{ content: '都完了', status: 'completed' }])
    expect(text(mount)).toContain('1 已完成')
    expect(mount.container.textContent).not.toContain('进行中')
    expect(mount.container.textContent).not.toContain('待处理')
  })
})

describe('TodoDock', () => {
  it('follows pushed projection updates', async () => {
    const projection = createSnapshotStore<readonly TodoItem[] | null | undefined>(undefined)
    const atoms = new SnapshotAtoms()
    const atom = atoms.of(projection)
    const mount = await mountComponent(TodoDock as never, {
      sources: {}, keyedSources: { projection: () => atom }, store: undefined, actions: {}, t,
    })
    mounts.push(mount)
    expect(mount.container.querySelector('[data-testid="todo-panel"]')).toBeNull()
    projection.set(LIST)
    await settle()
    expect(text(mount)).toContain('1 已完成 · 1 进行中 · 1 待处理')
    projection.set(null)
    await settle()
    expect(mount.container.querySelector('[data-testid="todo-panel"]')).toBeNull()
  })

  it('registers before the goal and queue entries', () => {
    expect(todoDockEntry.name).toBe('conversation-todo-dock')
    expect(todoDockEntry.inject).toEqual(['slots'])
    const register = vi.fn(() => () => undefined)
    const inject = vi.fn((_name: string, callback: () => () => void) => callback())
    todoDockEntry.apply({ slots: { inject, register } } as never)
    expect(inject).toHaveBeenCalledWith('conversation.input.dock', expect.any(Function))
    expect(register).toHaveBeenCalledWith({ name: 'conversation.input.dock', id: 'todo', order: 0, locale: NS }, TodoDock)
  })
})
