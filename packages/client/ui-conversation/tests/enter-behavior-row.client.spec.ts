// @vitest-environment jsdom
/** Busy-Enter preference row: copy, default, selection, and live preference changes. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { EnterBehaviorRow } from '../src/client/settings/EnterBehaviorRow.ts'
import type { BusyEnterBehavior } from '../src/client/contract/composer-submission.ts'
import { en } from '../src/client/locales.ts'
import { mountNative, settle, type NativeMount } from './native-harness.ts'

const t = makeTranslate(en) as never
const mounts: NativeMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

async function mount(preference: BusyEnterBehavior = 'queue') {
  const behavior = createSnapshotStore<BusyEnterBehavior>(preference)
  const atom = new SnapshotAtoms().of(behavior)
  const setBusyEnter = vi.fn((next: BusyEnterBehavior) => { behavior.set(next) })
  const mount = await mountNative(EnterBehaviorRow, {
    sources: { busyEnter: atom }, keyedSources: {}, store: undefined, actions: {}, setBusyEnter, t,
  })
  mounts.push(mount)
  return { mount, behavior, setBusyEnter }
}

describe('EnterBehaviorRow', () => {
  it('explains the busy-only scope over Enter and Send and shows Queue by default', async () => {
    const { mount } = await subject()
    expect(mount.container.textContent).toContain('Send behavior while busy')
    expect(mount.container.textContent).toContain('What Enter and the Send button do while the agent is running; Cmd/Ctrl+Enter uses the other behavior')
    expect(mount.container.querySelector('button')!.getAttribute('aria-expanded')).toBe('false')
    expect(mount.container.querySelector('button')!.textContent).toContain('Queue')
  })

  it('selects Steer, follows later preference changes, and closes outside', async () => {
    const { mount, behavior, setBusyEnter } = await subject()
    const trigger = mount.container.querySelector('button')!
    trigger.click()
    await settle()
    const steer = [...document.querySelectorAll('[role="menuitem"]')].find(node => node.textContent === 'Steer')!
    ;(steer as HTMLElement).click()
    await settle()
    expect(setBusyEnter).toHaveBeenCalledWith('steer')
    expect(mount.container.querySelector('button')!.textContent).toContain('Steer')

    behavior.set('queue')
    await settle()
    const queueTrigger = mount.container.querySelector('button')!
    expect(queueTrigger.textContent).toContain('Queue')
    queueTrigger.click()
    await settle()
    expect([...document.querySelectorAll('[role="menuitem"]')].some(node => node.textContent === 'Steer')).toBe(true)
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await settle()
    expect([...document.querySelectorAll('[role="menuitem"]')].some(node => node.textContent === 'Steer')).toBe(false)
  })
})

async function subject() {
  return mount()
}
