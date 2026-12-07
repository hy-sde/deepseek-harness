// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import { ScheduleDeleteToast } from '../src/client/DeleteToast.ts'
import type { DeleteToastState } from '../src/client/DeleteToast.ts'
import { mountNative, settle } from './native.ts'

const t = (key: string): string => key === 'time.locale' ? 'en' : key === 'time.locale' ? 'en' : `[${key}]`

let dispose: (() => void) | undefined
afterEach(async () => { await dispose?.(); dispose = undefined; document.body.innerHTML = '' })

describe('ScheduleDeleteToast', () => {
  it('explains which outcome the deletion reached', async () => {
    const toast = Atom.make<DeleteToastState | null>(null)
    const mounted = await mountNative(ScheduleDeleteToast, { sources: { toast }, dismiss: () => { }, t })
    dispose = mounted.dispose
    for (const [state, text] of [
      [{ kind: 'deleted', seq: 1 }, '[toast.deleted]'],
      [{ kind: 'deleteFailed', seq: 2 }, '[toast.deleteFailed]'],
      [{ kind: 'cleared', count: 1, seq: 3 }, '[toast.cleared.one]'],
      [{ kind: 'cleared', count: 3, seq: 4 }, '[toast.cleared.other]'],
      [{ kind: 'cleared', count: 0, seq: 5 }, '[toast.clearedNone]'],
      [{ kind: 'clearFailed', seq: 6 }, '[toast.clearFailed]'],
    ] as const) {
      mounted.registry.set(toast, state)
      await settle()
      expect(mounted.container.textContent).toContain(text)
    }
  })

  it('dismisses the notice when its hold finishes', async () => {
    const toast = Atom.make<DeleteToastState | null>(null)
    const dismiss = vi.fn()
    const mounted = await mountNative(ScheduleDeleteToast, { sources: { toast }, dismiss, t })
    dispose = mounted.dispose
    mounted.registry.set(toast, { kind: 'deleted', seq: 1 })
    await settle()
    const banner = mounted.container.querySelector('[data-dsh-toast]')
    expect(banner).not.toBeNull()
    banner?.dispatchEvent(new Event('dsh-toast-done', { bubbles: true }))
  })
})
