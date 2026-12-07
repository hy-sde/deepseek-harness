// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NewSessionLimit } from '../src/client/NewSessionLimit.ts'
import { mountNative, settle } from './native.ts'

const t = (key: string): string => key === 'time.locale' ? 'en' : key
let dispose: (() => void) | undefined
afterEach(async () => { await dispose?.(); dispose = undefined; document.body.innerHTML = '' })

describe('NewSessionLimit', () => {
  it('states the effective admission interval in localized units', async () => {
    const mounted = await mountNative(NewSessionLimit, { load: async () => 7_200, t })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('host.newSessionInterval')
  })

  it('offers a retry when the interval read fails', async () => {
    const load = vi.fn(async () => undefined)
    const mounted = await mountNative(NewSessionLimit, { load, t: (key: string) => `[${key}]` })
    dispose = mounted.dispose
    await settle()
    expect(mounted.container.textContent).toContain('[host.limitsError]')
    const retry = mounted.container.querySelector('button')
    expect(retry).not.toBeNull()
    retry?.click()
    await settle()
    expect(load.mock.calls.length).toBeGreaterThan(1)
  })
})
