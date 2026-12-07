// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import { SessionScheduleMark } from '../src/client/SessionScheduleMark.ts'
import { SessionScheduleHover } from '../src/client/SessionScheduleHover.ts'
import { ScheduleCatalogAction } from '../src/client/ScheduleCatalogAction.ts'
import type { CatalogSnapshot } from '../src/client/catalog-source.ts'
import { mountNative, settle } from './native.ts'

const t = (key: string, params?: Record<string, unknown>): string => {
  if (key === 'time.locale') return 'en'
  return params === undefined ? `[${key}]` : `[${key}:${JSON.stringify(params)}]`
}
const record = (id: string, sessionId = 'session-1', status: 'active' | 'paused' = 'active') => ({
  kind: 'at', id, title: `Task ${id}`, prompt: `Prompt ${id}`,
  scheduledAt: '2026-01-12T09:00:00.000Z',
  target: { kind: 'session', sessionId }, status, involvedSessionIds: [],
})
const catalog = (records: readonly unknown[]): CatalogSnapshot<never> => ({
  records: records as never, status: 'ready', deleting: [], settled: true, readRequest: 1, readSettled: 1,
})
let dispose: (() => void) | undefined
afterEach(async () => { await dispose?.(); dispose = undefined; document.body.innerHTML = '' })

describe('SessionScheduleMark', () => {
  it('marks a Session with active scheduled tasks and reports their count', async () => {
    const source = Atom.make<CatalogSnapshot<never>>(catalog([]))
    const mounted = await mountNative(SessionScheduleMark, {
      sessionId: 'session-1', sources: { catalog: source }, t,
    })
    dispose = mounted.dispose
    expect(mounted.container.querySelector('[data-session-schedule-mark]')).toBeNull()
    mounted.registry.set(source, catalog([record('a')]))
    await settle()
    expect(mounted.container.querySelector('[data-session-schedule-mark]')).not.toBeNull()
    expect(mounted.container.textContent).toContain('[mark.aria:{"count":1}]')
  })
})

describe('SessionScheduleHover', () => {
  it('lists at most two tasks and reports the omitted remainder', async () => {
    const source = Atom.make<CatalogSnapshot<never>>(catalog([
      record('a'), record('b'), record('c'),
    ]))
    const mounted = await mountNative(SessionScheduleHover, {
      sessionId: 'session-1', sources: { catalog: source }, t,
    })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.querySelectorAll('[data-session-schedule-task]')).toHaveLength(2)
    expect(mounted.container.textContent).toContain('[hover.more:{"count":1}]')
  })
})

describe('ScheduleCatalogAction', () => {
  it('opens a sole reminder directly', async () => {
    const openTaskDetail = vi.fn()
    const source = Atom.make<CatalogSnapshot<never>>(catalog([record('a')]))
    const mounted = await mountNative(ScheduleCatalogAction, {
      sessionId: 'session-1', sources: { catalog: source }, t,
      onDelete: async () => 'deleted', onRetry: async () => { }, openTaskDetail,
    })
    dispose = mounted.dispose
    await settle()
    mounted.container.querySelector('[data-schedule-reminder-entry]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
    expect(openTaskDetail).toHaveBeenCalledWith('a')
  })

  it('lists several reminders and deletes one', async () => {
    const onDelete = vi.fn(async () => 'deleted')
    const source = Atom.make<CatalogSnapshot<never>>(catalog([record('a'), record('b')]))
    const mounted = await mountNative(ScheduleCatalogAction, {
      sessionId: 'session-1', sources: { catalog: source }, t,
      onDelete, onRetry: async () => { }, openTaskDetail: () => { },
    })
    dispose = mounted.dispose
    await settle()
    mounted.container.querySelector('[data-schedule-reminder-entry]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
    const deleteButton = mounted.container.querySelector('[aria-label="[delete.label:{\\"title\\":\\"Task a\\"}]"]')
    deleteButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
    expect(onDelete).toHaveBeenCalledWith('a')
  })
})
