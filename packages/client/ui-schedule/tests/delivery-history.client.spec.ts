// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeliveryHistory } from '../src/client/DeliveryHistory.ts'
import { mountNative, settle } from './native.ts'

const t = (key: string): string => key === 'time.locale' ? 'en' : key === 'time.locale' ? 'en' : `[${key}]`
const record = (id: string, prompt?: string) => ({
  scheduledAt: '2026-01-12T09:00:00.000Z',
  deliveredAt: '2026-01-12T09:00:01.000Z',
  messageId: id,
  targetSessionId: 'session-1',
  ...(prompt === undefined ? {} : { prompt }),
})
const page = {
  id: 'task-1',
  records: [record('m-2', 'Write the report'), record('m-1')],
  earlierRecordsUnavailable: false,
  earlierRecordsPruned: false,
  retention: { days: 30, records: 500 },
  nextBefore: 'm-1',
}
let dispose: (() => void) | undefined
afterEach(async () => { await dispose?.(); dispose = undefined; document.body.innerHTML = '' })

const props = (loadHistory: (request: unknown) => Promise<unknown>, extra: Record<string, unknown> = {}) => ({
  id: 'task-1', latestMessageId: 'm-3', timeZone: 'UTC', loadHistory,
  onOpenSession: () => { }, sessionTitles: { 'session-1': 'Session one' },
  availableSessionIds: ['session-1'], t, ...extra,
})

describe('DeliveryHistory', () => {
  it('lists saved deliveries and opens their Session', async () => {
    const onOpenSession = vi.fn()
    const mounted = await mountNative(DeliveryHistory, props(async () => ({ ok: true, value: page }), { onOpenSession }))
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('Write the report')
    const open = [...mounted.container.querySelectorAll('button')].find(button => button.textContent === 'Session one')
    open?.click()
    expect(onOpenSession).toHaveBeenCalledWith('session-1')
  })

  it('retries a failed read from the same point', async () => {
    const loadHistory = vi.fn(async () => ({ ok: false, error: { code: 'x', details: {} } }))
    const mounted = await mountNative(DeliveryHistory, props(loadHistory))
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('[delivery.error]')
    const retry = [...mounted.container.querySelectorAll('button')].find(button => button.textContent === '[delivery.retry]')
    retry?.click()
    await settle()
    expect(loadHistory.mock.calls.length).toBeGreaterThan(1)
  })

  it('loads older deliveries on request and explains pruning', async () => {
    const older = { ...page, records: [record('m-0')], nextBefore: undefined, earlierRecordsPruned: true }
    const loadHistory = vi.fn(async request => ({
      ok: true, value: request.before === undefined ? page : older,
    }))
    const mounted = await mountNative(DeliveryHistory, props(loadHistory))
    dispose = mounted.dispose
    await settle()
    const more = [...mounted.container.querySelectorAll('button')].find(button => button.textContent === '[delivery.loadMore]')
    more?.click()
    await settle()
    expect(loadHistory).toHaveBeenLastCalledWith({ id: 'task-1', limit: 20, before: 'm-1' })
    expect(mounted.container.textContent).toContain('[delivery.pruned]')
  })
})
