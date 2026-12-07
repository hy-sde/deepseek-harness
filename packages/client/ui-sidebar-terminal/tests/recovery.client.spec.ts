// @vitest-environment jsdom
/** Session terminal recovery hides ordinary work and keeps failed lookup retryable. */
import { afterEach, expect, it, vi } from 'vitest'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { TerminalRecovery } from '../src/client/TerminalRecovery.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren() })
const t = makeTranslate(en)

async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (check()) return
    await settle()
  }
  throw new Error('condition not met')
}

it('restores on mount without adding controls during a successful lookup', async () => {
  const pending = Promise.withResolvers<undefined>()
  const restore = vi.fn(() => pending.promise)
  const mount = await mountComponent(TerminalRecovery as never, { restore, t } as never)
  try {
    expect(restore).toHaveBeenCalledOnce()
    expect(mount.container.querySelector('button,[role]')).toBeNull()
    pending.resolve(undefined)
    await pending.promise
    await mount.setProps({ restore, t } as never)
    expect(restore).toHaveBeenCalledOnce()
    expect(mount.container.querySelector('button,[role]')).toBeNull()
  } finally {
    pending.resolve(undefined)
    await mount.dispose()
  }
})

it.each([new Error('Host unavailable'), 'Host unavailable'])('offers recovery retry for a failed lookup: %s', async (reason) => {
  const pending = Promise.withResolvers<undefined>()
  const restore = vi.fn<() => Promise<void>>().mockRejectedValueOnce(reason).mockImplementationOnce(() => pending.promise)
  const mount = await mountComponent(TerminalRecovery as never, { restore, t } as never)
  try {
    await waitFor(() => mount.container.querySelector('button') !== null)
    const retry = mount.container.querySelector('button')!
    expect(retry.getAttribute('title')).toBe('Terminal recovery failed: Host unavailable')
    retry.click()
    await settle()
    expect(restore).toHaveBeenCalledTimes(2)
    expect(mount.container.querySelector('button,[role]')).toBeNull()
    pending.resolve(undefined)
    await pending.promise
    expect(mount.container.querySelector('button,[role]')).toBeNull()
  } finally {
    pending.resolve(undefined)
    await mount.dispose()
  }
})

it('keeps the current Session failure when an earlier Session lookup later succeeds', async () => {
  const pending = Promise.withResolvers<undefined>()
  const previous = vi.fn(() => pending.promise)
  const current = vi.fn(async () => { throw new Error('Current Session failed') })
  const mount = await mountComponent(TerminalRecovery as never, { restore: previous, t } as never)
  try {
    await mount.setProps({ restore: current, t } as never)
    await waitFor(() => mount.container.querySelector('button') !== null)
    expect(mount.container.querySelector('button')!.getAttribute('title')).toContain('Current Session failed')
    pending.resolve(undefined)
    await pending.promise
    expect(mount.container.querySelector('button')!.getAttribute('title')).toContain('Current Session failed')
  } finally {
    pending.resolve(undefined)
    await mount.dispose()
  }
})

it('ignores an earlier Session failure after a replacement Session recovers', async () => {
  const pending = Promise.withResolvers<undefined>()
  const previous = vi.fn(() => pending.promise)
  const completed = Promise.resolve()
  const current = vi.fn(() => completed)
  const mount = await mountComponent(TerminalRecovery as never, { restore: previous, t } as never)
  try {
    await mount.setProps({ restore: current, t } as never)
    await completed
    pending.reject(new Error('Previous Session failed'))
    await pending.promise.catch(() => {})
    await settle()
    expect(mount.container.querySelector('button,[role]')).toBeNull()
  } finally {
    pending.resolve(undefined)
    await mount.dispose()
  }
})
