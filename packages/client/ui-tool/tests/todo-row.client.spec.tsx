// @vitest-environment jsdom
/** todo_write atomic Tool presentation and its plan-summary model. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TodoItem } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { TodoRow, todoToolview } from '../src/client/tool/toolviews/todo-row.ts'
import { planSummary } from '../src/client/tool/toolviews/plan-summary.ts'
import { CONVERSATION_NS as NS } from '../src/client/locale.ts'
import { zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { click, disclosure, findText } from './native.ts'

type TodoRowProps = Parameters<typeof TodoRow>[0]

const t: TodoRowProps['t'] = makeTranslate(zh, commonZh)

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

const LIST: TodoItem[] = [
  { content: '搭骨架', status: 'completed' },
  { content: '写组件', status: 'in_progress' },
  { content: '补测试', status: 'pending' },
]

const PARALLEL: TodoItem[] = [
  { content: '搭骨架', status: 'completed' },
  { content: '写组件', status: 'in_progress' },
  { content: '跑后台构建', status: 'in_progress' },
  { content: '读源码', status: 'in_progress' },
  { content: '补测试', status: 'pending' },
]

describe('planSummary', () => {
  it('counts done/total and names the single active item with no extra count', () => {
    expect(planSummary(LIST)).toEqual({ done: 1, total: 3, activeContent: '写组件', activeExtra: 0 })
  })

  it('reports the extra active count separately when several items are in progress', () => {
    expect(planSummary(PARALLEL)).toEqual({ done: 1, total: 5, activeContent: '写组件', activeExtra: 2 })
  })

  it('has no hint when nothing is in progress', () => {
    expect(planSummary([{ content: '都完了', status: 'completed' }]))
      .toEqual({ done: 1, total: 1, activeContent: null, activeExtra: 0 })
  })

  it('has no hint when the first active item carries no usable content', () => {
    expect(planSummary([{ status: 'in_progress' }, { content: 'x', status: 'in_progress' }]))
      .toMatchObject({ activeContent: null, activeExtra: 0 })
    expect(planSummary([{ content: 42, status: 'in_progress' }]).activeContent).toBeNull()
    expect(planSummary([{ content: '', status: 'in_progress' }]).activeContent).toBeNull()
    expect(planSummary([{ content: '   ', status: 'in_progress' }, { content: 'x', status: 'in_progress' }]))
      .toMatchObject({ activeContent: null, activeExtra: 0 })
  })

  it('is empty-safe', () => {
    expect(planSummary([])).toEqual({ done: 0, total: 0, activeContent: null, activeExtra: 0 })
  })
})

const resultNode = (argsRaw: string, over?: Partial<ToolResultNode>): ToolResultNode => {
  const call = over?.call === undefined ? { name: 'todo_write', argsRaw } : over.call
  return {
    kind: 'tool-result', seq: 10, time: 2_000, callTime: 1_000, callId: 'c1',
    name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
    call,
    content: [], isError: false, subCalls: [], ...over,
  }
}

function rowProps(block: TodoRowProps['block']): TodoRowProps {
  return {
    callId: 'c1', toolName: 'todo_write',
    ...('kind' in block ? { phase: 'result' as const, block } : { phase: block.phase, block }),
    openFile: vi.fn(),
    sources: {
      todoHistory: createSnapshotStore<undefined>(undefined),
      session: createSnapshotStore({ hasMore: false }),
    },
    t,
  } as unknown as TodoRowProps
}

async function mountRow(block: TodoRowProps['block']): Promise<ComponentMount> {
  const mount = await mountComponent(TodoRow as never, rowProps(block) as never)
  mounts.push(mount)
  return mount
}

describe('TodoRow', () => {
  const ARGS = JSON.stringify({ todos: LIST })

  it('summarizes counts and the active item from the call args', async () => {
    const mount = await mountRow(resultNode(ARGS))
    expect(findText(mount.container, '更新任务清单')).toBeTruthy()
    expect(findText(mount.container, '1/3 已完成 · 写组件')).toBeTruthy()
  })

  it('reports the extra active count outside the ellipsized summary text', async () => {
    const mount = await mountRow(resultNode(JSON.stringify({ todos: PARALLEL })))
    const summary = findText(mount.container, '1/5 已完成 · 写组件')
    const extra = findText(mount.container, '+2')
    expect(summary).toBeTruthy()
    expect(extra).toBeTruthy()
    expect(summary?.contains(extra as Node)).toBe(false)
    expect(mount.container.textContent).toContain('1/5 已完成 · 写组件+2')
  })

  it('omits the active clause when no item is in progress and reads running-call args', async () => {
    const args = JSON.stringify({ todos: [{ content: 'x', status: 'completed' }] })
    const mount = await mountRow({
      phase: 'start' as const, args: PartialArguments.fromText(args), callId: 'c1', name: 'todo_write', argsRaw: args,
      turn: 1, step: 1, time: 1_000, subCalls: [],
    })
    expect(findText(mount.container, '1/1 已完成')).toBeTruthy()
  })

  it('keeps the counts when an active item has unusable content', async () => {
    const args = JSON.stringify({ todos: [{ content: 'done', status: 'completed' }, { content: 42, status: 'in_progress' }] })
    const mount = await mountRow(resultNode(args))
    expect(findText(mount.container, '1/2 已完成')).toBeTruthy()
    expect(mount.container.textContent).not.toContain('+')
  })

  it('keeps non-ok execution states visible through the shared row states', async () => {
    const args = JSON.stringify({ todos: LIST })
    const running = await mountRow({
      phase: 'start' as const, args: PartialArguments.fromText(args), callId: 'c1', name: 'todo_write', argsRaw: args,
      turn: 1, step: 1, time: 1_000, subCalls: [],
    })
    expect(running.container.querySelector('[data-state="running"]')).not.toBeNull()
    expect(running.container.querySelector('[data-state="running"] svg')).not.toBeNull()
    const stopped = await mountRow(resultNode(args, { isError: true, error: { name: 'Interrupted', code: 'interrupted' } }))
    expect(stopped.container.querySelector('[data-state="stopped"]')).not.toBeNull()
  })

  it('falls back to the generic summary on malformed args and marks the error state', async () => {
    const mount = await mountRow(resultNode('not json', { isError: true }))
    expect(mount.container.querySelector('[data-state="error"]')).not.toBeNull()
    expect(mount.container.querySelector('[data-state="error"] svg')).not.toBeNull()
    expect(findText(mount.container, 'not json')).toBeTruthy()
  })

  it('falls back when parsed args carry no todos array', async () => {
    const mount = await mountRow(resultNode('{"other":1}'))
    expect(findText(mount.container, '{"other":1}')).toBeTruthy()
  })

  it('leading toggle expands a read-only checklist', async () => {
    const mount = await mountRow(resultNode(ARGS))
    click(disclosure(mount.container, false))
    await settle()
    expect(disclosure(mount.container, true)).toBeTruthy()
    expect(findText(mount.container, '搭骨架')).toBeTruthy()
    expect(mount.container.querySelectorAll('li[class*="_item_"]')).toHaveLength(3)
    expect(mount.container.querySelector('[aria-label="进行中"]')).not.toBeNull()
    expect(findText(mount.container, '输入')).toBeUndefined()
  })

  it.each([
    { label: 'null root', argsRaw: 'null' },
    { label: 'non-object root', argsRaw: '42' },
    { label: 'null items', argsRaw: '{"todos":[null]}' },
  ])('falls back to the generic summary on valid JSON with an invalid shape ($label)', async ({ argsRaw }) => {
    const mount = await mountRow(resultNode(argsRaw))
    expect(findText(mount.container, argsRaw)).toBeTruthy()
  })

  it('window-truncated result falls back to the callId summary', async () => {
    const mount = await mountRow(resultNode('', { call: null }))
    expect(findText(mount.container, 'c1')).toBeTruthy()
  })

  it('injects the keyed toolview declaration directly', () => {
    expect(todoToolview.name).toBe('todo-toolview')
    expect(todoToolview.inject).toEqual(['slots', 'uiConversation'])
    const register = vi.fn((_spec: unknown, _component: unknown) => () => undefined)
    const inject = vi.fn((_name: string, callback: () => () => void) => callback())
    todoToolview.apply({
      slots: { inject, register },
      uiConversation: { events: { register: vi.fn() }, views: { register: vi.fn() } },
    } as never)
    expect(inject).toHaveBeenCalledWith('tool.call.toolview', expect.any(Function))
    const [spec, component] = register.mock.calls[0] ?? []
    expect(spec).toMatchObject({ name: 'tool.call.toolview', key: 'todo_write', locale: NS })
    expect((spec as { inject?: unknown } | undefined)?.inject).toEqual(expect.any(Function))
    expect(component).toBe(TodoRow)
  })
})
