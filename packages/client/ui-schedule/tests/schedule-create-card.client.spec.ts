// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { ScheduleCreateCard } from '../src/client/ScheduleCreateCard.ts'
import type { ScheduleCreateCardInput } from '../src/client/ScheduleCreateCard.ts'
import { mountNative, settle } from './native.ts'

const t = (key: string, params?: Record<string, unknown>): string => {
  if (key === 'time.locale') return 'en'
  return params === undefined ? `[${key}]` : `[${key}:${JSON.stringify(params)}]`
}
const task = {
  id: 'task-1', kind: 'at', title: 'Weekly report', prompt: 'Write the report.',
  scheduledAt: '2026-01-12T09:00:00.000Z',
}
const block = {
  kind: 'tool-result', seq: 1, time: 0, callId: 'call-1', name: 'schedule_create',
  args: { fromText: () => ({}) }, call: { name: 'schedule_create', argsRaw: '{"title":"Weekly report"}' },
  callTime: 0, content: [{ type: 'text', text: JSON.stringify(task) }], isError: false, subCalls: [],
}
const Wrapper = Html.component({
  name: 'CardWrapper', props: componentProps<ScheduleCreateCardInput>(), model: Schema.Struct({}), message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => ScheduleCreateCard(h, h.props),
})

let dispose: (() => void) | undefined
afterEach(async () => { await dispose?.(); dispose = undefined; document.body.innerHTML = '' })

describe('ScheduleCreateCard', () => {
  it('shows the created task and opens its detail', async () => {
    const openTaskDetail = vi.fn()
    const mounted = await mountNative(Wrapper, {
      callId: 'call-1', toolName: 'schedule_create', block, t, openTaskDetail,
    })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('Weekly report')
    const open = [...mounted.container.querySelectorAll('button')].find(button => button.textContent === '[card.open]')
    open?.click()
    expect(openTaskDetail).toHaveBeenCalledWith('task-1')
  })

  it('states a deleted task without offering its detail', async () => {
    const mounted = await mountNative(Wrapper, {
      callId: 'call-1', toolName: 'schedule_create', block, t, openTaskDetail: () => { }, currentTask: null,
    })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('[card.deleted]')
  })

  it('falls back to the raw result when it names no complete task', async () => {
    const broken = { ...block, content: [{ type: 'text', text: '{"id":""}' }] }
    const mounted = await mountNative(Wrapper, {
      callId: 'call-1', toolName: 'schedule_create', block: broken, t, openTaskDetail: () => { },
    })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.querySelector('pre')?.textContent).toBe('{"id":""}')
  })
})
