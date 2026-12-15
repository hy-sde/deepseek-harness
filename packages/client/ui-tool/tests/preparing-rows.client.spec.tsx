// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { contextMenuHook, makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type { StartedToolCall, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import { en } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { en as common } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { GenericToolCard, type GenericToolCardProps } from '../src/client/tool/toolviews/GenericToolCard.ts'
import { FileMutationRow } from '../src/client/tool/toolviews/file-mutation-row.ts'
import { ReadRow } from '../src/client/tool/toolviews/read-row.ts'
import { ReadImageRow } from '../src/client/tool/toolviews/read-image-row.ts'
import { SearchRow } from '../src/client/tool/toolviews/search-row.ts'
import { WebRow } from '../src/client/tool/toolviews/web-row.ts'
import { DetailsRow } from '../src/client/tool/toolviews/details-row.ts'
import { TodoRow } from '../src/client/tool/toolviews/todo-row.ts'
import { AskQuestionRow } from '../src/client/tool/toolviews/ask-question-row.ts'
import { BashRow } from '../src/client/tool/toolviews/bash-sample.ts'
import { parsedToolCall } from '../src/client/tool/models/raw-tool-call.ts'
import type { AskQuestionRowProps } from '../src/client/tool/toolviews/ask-question-row.ts'
import type { TodoRowProps } from '../src/client/tool/toolviews/todo-row.ts'
import { toolRowModel } from '../src/client/tool/models/tool-call-model.ts'
import { button, click, disclosure, findText, keydown, mountView, noFileGesture, type MountHandle } from './native.ts'

const mounts: MountHandle[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

/**
 * The preparation harness feeds one row the whole injected surface, because
 * each row reads the faces it declares and ignores the rest.
 */
type Props = GenericToolCardProps & Partial<AskQuestionRowProps & TodoRowProps & { resolveFilePath: (path: string) => string }>


const SESSIONS = createSnapshotStore<SessionListState>({
  ids: [], byId: {}, phase: 'ready', projectionsBySession: {},
})

function preparation(name: string, args = new PartialArguments()): Extract<Props, { phase: 'preparing' }> {
  return {
    getFileTriggerProps: () => noFileGesture,
    contextMenuPart: contextMenuHook(), resolveFilePath: (path: string) => path,
    phase: 'preparing', callId: 'call', toolName: name,
    block: { phase: 'preparing', args, callId: 'call', name, turn: 1, step: 1, time: 1, subCalls: [] },
    cwd: '/workspace', t: makeTranslate(en, common), openFile: vi.fn(), loadImage: vi.fn(async () => { throw new Error('stub: no image load') }),
    sources: {
      sessions: SESSIONS,
      todoHistory: createSnapshotStore<undefined>(undefined),
      session: createSnapshotStore({ hasMore: false }),
    } as never,
    keyedSources: { projection: () => undefined } as never,
    renderSlot: vi.fn(() => null) as never, revealPanel: vi.fn(() => false), reviewPanel: vi.fn(() => false),
  } satisfies Extract<Props, { phase: 'preparing' }>
}

async function mountRow(component: unknown, props: Props): Promise<ComponentMount<Props>> {
  const mount = component === GenericToolCard
    ? await mountView('GenericToolCardHarness', (h, p: Props) => GenericToolCard(h, p), props)
    : await mountComponent(component as never, props)
  mounts.push(mount)
  return mount
}

describe('tool preparation', () => {
  it.each(['read', 'write', 'edit'])('%s does not expose a malformed completed path as a file link', (name) => {
    const args = PartialArguments.fromText(String.raw`{"file_path":"unsafe.txt\q"}`)
    const props = preparation(name, args)
    expect(toolRowModel(name, props.block).filePath).toBeUndefined()
    expect(args.invalid).toBe(true)
  })

  it.each([
    ['read', ReadRow], ['read_image', ReadImageRow], ['write', FileMutationRow], ['edit', FileMutationRow], ['apply_patch', FileMutationRow],
    ['grep', SearchRow], ['glob', SearchRow], ['web_search', WebRow], ['web_fetch', WebRow],
    ['todo_write', TodoRow], ['ask_user_question', AskQuestionRow], ['subagent', DetailsRow], ['subagent_fork', DetailsRow],
    ['run_code', GenericToolCard], ['custom_tool', GenericToolCard],
  ] as const)('%s has a tool-owned prefix without arguments or disclosure', async (name, Component) => {
    const props = preparation(name)
    const view = await mountRow(Component, props)
    expect(view.container.querySelector('[data-state="preparing"]')).not.toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()
    expect(view.container.textContent?.trim()).not.toBe('')
    expect(view.container.querySelector('button')).toBeNull()
    expect(view.container.querySelector('pre')).toBeNull()
    expect(parsedToolCall(props.block)).toBeNull()
    expect(toolRowModel(name, props.block)).toMatchObject({ state: 'preparing', bodyRaw: null, output: null, filePath: undefined })
    click(view.container.firstElementChild)
    keydown(view.container.firstElementChild, 'Enter')
    await settle()
    expect(view.container.querySelector('[aria-expanded="true"]')).toBeNull()
  })

  it.each([['write', 'content'], ['edit', 'new_string']])('%s hides content progress without a path', async (name, field) => {
    const args = new PartialArguments()
    args.append(`{"${field}":"hello`)
    const view = await mountRow(FileMutationRow, preparation(name, args))
    expect(findText(view.container, '1KB')).toBeUndefined()
    expect(view.container.querySelector('button')).toBeNull()
  })

  it.each([
    ['subagent', 'Create subagent'],
    ['subagent_fork', 'Fork subagent'],
  ])('%s keeps its streamed description through dispatch and creation', async (name, title) => {
    const args = new PartialArguments()
    const props = preparation(name, args)
    const view = await mountRow(DetailsRow, props)
    expect(findText(view.container, title)).toBeTruthy()
    args.append('{"prompt":"Research products in detail.","description":"Research')
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(findText(view.container, 'Research')).toBeTruthy()
    args.append(' CLI products"}')
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(findText(view.container, 'Research CLI products')).toBeTruthy()
    const argsRaw = JSON.stringify({ description: 'Research CLI products', prompt: 'Research products in detail.' })
    const started: StartedToolCall = {
      ...props.block, phase: 'start', args: PartialArguments.fromText(argsRaw), argsRaw,
    }
    view.setProps({ ...props, phase: 'start', block: started })
    await settle()
    expect(findText(view.container, 'Research CLI products')).toBeTruthy()
    const settled: ToolResultNode = {
      kind: 'tool-result', seq: 3, time: 3, callId: 'call', callTime: 2, name,
      args: started.args, call: { name, argsRaw }, isError: false, subCalls: [],
      content: [{ type: 'text', text: 'started subagent child-1' }],
    }
    view.setProps({ ...props, phase: 'result', block: settled })
    await settle()
    expect(findText(view.container, 'Research CLI products')).toBeTruthy()
    expect(findText(view.container, 'Agent response')).toBeUndefined()
    click(disclosure(view.container, false))
    await settle()
    expect(view.container.textContent).toContain('Research CLI products')
    expect(findText(view.container, 'Research products in detail.')).toBeTruthy()
    expect(findText(view.container, 'child-1')).toBeTruthy()
  })

  it('names patch files once the streamed patch text completes', async () => {
    const args = new PartialArguments()
    const props = preparation('apply_patch', args)
    const view = await mountRow(FileMutationRow, props)
    args.append(String.raw`{"input":"*** Begin Patch\n*** Update File: src/a.ts\n@@\n-old\n+new`)
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(toolRowModel('apply_patch', props.block, '/workspace').summary).toBe('')
    expect(findText(view.container, 'src/a.ts')).toBeUndefined()
    args.append(String.raw`\n*** End Patch"}`)
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(findText(view.container, 'Edit')).toBeTruthy()
    expect(findText(view.container, 'src/a.ts')).toBeTruthy()
  })

  it('retains the file row through streamed arguments, dispatch, and result', async () => {
    const args = new PartialArguments()
    const props = preparation('write', args)
    const view = await mountRow(FileMutationRow, props)
    const preparingRow = view.container.querySelector('[data-tool="write"]')
    args.append('{"file_path":"hello')
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(view.container.querySelector('button')).toBeNull()
    args.append('.txt"')
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(findText(view.container, 'hello.txt')).toBeTruthy()
    expect(findText(view.container, '1KB')).toBeUndefined()
    args.append(',"content":"hello')
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(findText(view.container, 'hello.txt')).toBeTruthy()
    expect(findText(view.container, '1KB')).toBeTruthy()
    args.append('"}')
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(findText(view.container, '1KB')).toBeTruthy()
    click(findText(view.container, 'hello.txt'))
    expect(props.openFile).not.toHaveBeenCalled()
    const started: StartedToolCall = {
      phase: 'start', args: PartialArguments.fromText('{"file_path":"hello.txt","content":"hello"}'), callId: 'call', name: 'write', turn: 1, step: 1, time: 2, subCalls: [],
      argsRaw: '{"file_path":"hello.txt","content":"hello"}',
    }
    view.setProps({ ...props, phase: 'start', block: started })
    await settle()
    const row = view.container.querySelector('[data-tool="write"]')
    expect(row).toBe(preparingRow)
    expect(findText(view.container, 'hello.txt')).toBeTruthy()
    expect(view.container.querySelector('[data-state="running"]')).not.toBeNull()
    expect(findText(view.container, '1KB')).toBeTruthy()
    expect(row?.textContent).toMatch(/1KB.*\+1 -0/)
    click(findText(view.container, 'hello.txt'))
    expect(props.openFile).not.toHaveBeenCalled()
    const result: ToolResultNode = {
      kind: 'tool-result', seq: 3, time: 3, callId: 'call', callTime: 2,
      name: 'write', args: PartialArguments.fromText(started.argsRaw),
      call: { name: 'write', argsRaw: started.argsRaw }, content: [], isError: false, subCalls: [],
      meta: { operation: 'create', path: '/workspace/hello.txt' },
    }
    view.setProps({ ...props, phase: 'result', block: result })
    await settle()
    expect(view.container.querySelector('[data-tool="write"]')).toBe(row)
    expect(view.container.querySelector('[data-state="ok"]')).not.toBeNull()
    expect(findText(view.container, '1KB')).toBeTruthy()
    expect(row?.textContent).toMatch(/1KB.*\+1 -0/)
    click(button(view.container, 'hello.txt'))
    expect(props.openFile).toHaveBeenCalledWith('/workspace/hello.txt')
  })

  it('keeps the combined edit size before diff totals in every stage', async () => {
    const argsRaw = JSON.stringify({ file_path: 'hello.txt', old_string: 'a'.repeat(600), new_string: 'b'.repeat(425) })
    const args = PartialArguments.fromText(argsRaw)
    const props = preparation('edit', args)
    const view = await mountRow(FileMutationRow, props)
    const row = view.container.querySelector('[data-tool="edit"]')
    expect(findText(view.container, '2KB')).toBeTruthy()
    const started: StartedToolCall = { ...props.block, phase: 'start', argsRaw }
    view.setProps({ ...props, phase: 'start', block: started })
    await settle()
    expect(row?.textContent).toMatch(/2KB.*\+1 -1/)
    const result: ToolResultNode = {
      kind: 'tool-result', seq: 3, time: 3, callId: 'call', callTime: 2,
      name: 'edit', args, call: { name: 'edit', argsRaw }, content: [], isError: false, subCalls: [],
      meta: { diffs: [{ path: 'hello.txt', oldText: 'before', newText: 'after' }] },
    }
    view.setProps({ ...props, phase: 'result', block: result })
    await settle()
    expect(view.container.querySelector('[data-tool="edit"]')).toBe(row)
    expect(row?.textContent).toMatch(/2KB.*\+1 -1/)
  })

  it.each([
    ['custom_tool', GenericToolCard, 'Tool call', 'custom_tool · Inspect this file'],
    ['subagent', DetailsRow, 'Create subagent', 'Inspect this file'],
    ['subagent_fork', DetailsRow, 'Fork subagent', 'Inspect this file'],
  ] as const)('%s retains its title and tool-name rule when arguments arrive', async (name, Component, title, summary) => {
    const props = preparation(name)
    const view = await mountRow(Component, props)
    expect(findText(view.container, title)).toBeTruthy()
    expect(toolRowModel(name, props.block).summary).toBe(name === 'custom_tool' ? name : '')
    expect(findText(view.container, name) !== undefined).toBe(name === 'custom_tool')
    expect(view.container.querySelector('button')).toBeNull()
    const started: StartedToolCall = {
      phase: 'start', args: PartialArguments.fromText('{"prompt":"Inspect this file"}'), callId: 'call', name, turn: 1, step: 1, time: 2, subCalls: [],
      argsRaw: '{"prompt":"Inspect this file"}',
    }
    view.setProps({ ...props, phase: 'start', block: started })
    await settle()
    expect(findText(view.container, title)).toBeTruthy()
    expect(findText(view.container, summary)).toBeTruthy()
    expect(disclosure(view.container, false)).toBeTruthy()
    const result: ToolResultNode = {
      kind: 'tool-result', seq: 3, time: 3, callId: 'call', callTime: 2,
      name, args: PartialArguments.fromText(started.argsRaw),
      call: { name, argsRaw: started.argsRaw }, content: [], isError: false, subCalls: [],
    }
    view.setProps({ ...props, phase: 'result', block: result })
    await settle()
    expect(findText(view.container, title)).toBeTruthy()
    expect(findText(view.container, summary)).toBeTruthy()
  })

  it('updates edit progress when the combined strings cross a kilobyte', async () => {
    const args = new PartialArguments()
    args.append(`{"file_path":"hello.txt","old_string":"${'a'.repeat(600)}","new_string":"`)
    const props = preparation('edit', args)
    const view = await mountRow(FileMutationRow, props)
    expect(findText(view.container, '1KB')).toBeTruthy()
    args.append('b'.repeat(424))
    expect(args.refresh()).toBe(false)
    args.append('b')
    expect(args.refresh()).toBe(true)
    view.setProps({ ...props, block: { ...props.block } })
    await settle()
    expect(findText(view.container, '2KB')).toBeTruthy()
  })

  it('shows a streamed Bash description without enabling expansion', async () => {
    const args = new PartialArguments()
    args.append('{"description":"List files')
    const view = await mountRow(BashRow, preparation('bash', args))
    expect(view.container.querySelector('[data-state="preparing"]')).not.toBeNull()
    expect(findText(view.container, 'List files')).toBeTruthy()
    expect(view.container.querySelector('button')).toBeNull()
  })
})
