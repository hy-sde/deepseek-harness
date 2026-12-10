// @vitest-environment jsdom
/** Present UI derives statuses and details from durable tool records. */
import { afterEach, expect, it, vi } from 'vitest'
import type { StartedToolCall, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { PresentRow } from '../src/client/PresentRow.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks() })

/** The props a Present row reads: its call stage, the recorded block, and injected copy. */
interface Props {
  readonly phase?: 'preparing' | 'start' | 'result'
  readonly block: StartedToolCall | ToolResultNode | Record<string, unknown>
  readonly callId: string
  readonly toolName: string
  readonly openFile: () => void
  readonly inspect?: (() => void) | undefined
  readonly t: ReturnType<typeof makeTranslate>
}
const running: StartedToolCall = { phase: 'start' as const, args: PartialArguments.fromText('{"files":[{"path":"report.txt"}]}'), callId: 'p', name: 'present', argsRaw: '{"files":[{"path":"report.txt"}]}', turn: 1, step: 1, time: 1, subCalls: [] }
const settled: ToolResultNode = { kind: 'tool-result', seq: 2, time: 2, callId: 'p', name: 'present', args: PartialArguments.fromText(running.argsRaw), call: { name: 'present', argsRaw: running.argsRaw }, callTime: 1, content: [{ type: 'text', text: 'Presented report.txt (4 bytes)' }], isError: false, subCalls: [] }
function props(block: Props['block'], inspect?: () => void): Props {
  const phase = 'kind' in block ? 'result' as const : (block.phase ?? 'start') as 'preparing' | 'start'
  return { phase, block, callId: 'p', toolName: 'present', openFile: vi.fn(), inspect, t: makeTranslate(en) }
}

/** The leaf element carrying exactly this copy, as the reader sees it. */
function text(container: ParentNode, value: string): Element | undefined {
  return [...container.querySelectorAll('*')].find(node => node.children.length === 0 && node.textContent === value)
}

/** The one button whose accessible name is this copy. */
function button(container: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(node => node.getAttribute('aria-label') === name || node.textContent === name)
}

async function mount(block: Props['block'], inspect?: () => void) {
  return mountComponent(PresentRow as never, props(block, inspect) as never)
}

it('discloses the saved result and offers call inspection', async () => {
  const inspect = vi.fn()
  const view = await mount(settled, inspect)
  expect(text(view.container, 'Delivered')).toBeDefined()
  expect(text(view.container, 'report.txt')).toBeDefined()
  expect(view.container.querySelector('[data-tool="present"] svg')).not.toBeNull()
  expect(view.container.querySelector('[data-tool="present"] [data-state]')).toBeNull()
  expect(text(view.container, 'Presented report.txt (4 bytes)')).toBeUndefined()
  const row = view.container.querySelector<HTMLElement>('[role="button"][aria-expanded]')!
  expect(row).not.toBeNull()
  row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await settle()
  expect(text(view.container, 'Presented report.txt (4 bytes)')).toBeDefined()
  button(view.container, 'Inspect call')!.click()
  await settle()
  expect(inspect).toHaveBeenCalledOnce()
  row.click()
  await settle()
  expect(row.getAttribute('aria-expanded')).toBe('false')
  await view.dispose()
})

it('shows a non-expandable preparation before delivery arguments exist', async () => {
  const view = await mount({
    phase: 'preparing', args: PartialArguments.EMPTY, callId: 'p', name: 'present', turn: 1, step: 1, time: 1, subCalls: [],
  })
  expect(view.container.querySelector('[data-state="preparing"] svg')).not.toBeNull()
  expect(view.container.querySelector('button')).toBeNull()
  expect(view.container.querySelector('pre')).toBeNull()
  await view.dispose()
})

it.each([
  [running, 'running', 'Delivering'],
  [{ ...settled, isError: true }, 'error', 'Delivery failed'],
  [{ ...settled, error: { name: 'Interrupted', code: 'interrupted' } }, 'stopped', 'Interrupted'],
] as const)('renders call lifecycle without claiming failed delivery', async (block, state, label) => {
  const view = await mount(block)
  expect(view.container.querySelector('[data-tool="present"]')?.getAttribute('data-state')).toBe(state)
  expect(view.container.querySelector('[data-tool="present"] svg')).not.toBeNull()
  expect(view.container.querySelector('[data-tool="present"] [data-state]')).toBeNull()
  expect(text(view.container, label)).toBeDefined()
  expect(text(view.container, 'Delivered')).toBeUndefined()
  await view.dispose()
})

it.each(['', '{', 'null', '[]', '{"files":null}', '{"files":[null,{},1,{"path":false},{"path":"good.txt"}]}'])('tolerates partial arguments %s', async (argsRaw) => {
  const view = await mount({ ...running, argsRaw })
  expect(text(view.container, 'Delivering')).toBeDefined()
  expect(view.container.querySelector('button')).toBeNull()
  await view.dispose()
})

it('shows orphaned error details and non-text results', async () => {
  const view = await mount({ ...settled, call: null, content: [], isError: true, error: { name: 'Missing', code: 'missing' } })
  view.container.querySelector<HTMLElement>('[role="button"][aria-expanded]')!.click()
  await settle()
  expect(text(view.container, 'Missing: missing')).toBeDefined()
  view.setProps(props({ ...settled, content: [{ type: 'reasoning', text: 'Recorded detail' }] }) as never)
  await settle()
  expect(view.container.textContent).toContain('Recorded detail')
  view.setProps(props({ ...settled, content: [] }) as never)
  await settle()
  expect(view.container.querySelector('button')).toBeNull()
  await view.dispose()
})
