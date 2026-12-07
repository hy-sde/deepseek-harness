// @vitest-environment jsdom
/** The Settings entry that leaves Settings for the Plugins page. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, mountNative, settle } from './native-mount.ts'
import { PluginsSettingsLink, type PluginsSettingsLinkProps } from '../src/client/PluginsSettingsLink.ts'

afterEach(cleanup)

describe('PluginsSettingsLink', () => {
  it('closes Settings and opens the Plugins page when selected, rendering nothing visible', async () => {
    const calls: string[] = []
    const props = {
      close: vi.fn(() => { calls.push('close') }),
      openPlugins: vi.fn(() => { calls.push('open') }),
    } satisfies Pick<PluginsSettingsLinkProps, 'close' | 'openPlugins'>
    const mount = await mountNative(PluginsSettingsLink, props)
    await settle()
    expect(calls).toEqual(['close', 'open'])
    expect(mount.container.querySelector('[hidden]')).not.toBeNull()
    expect(mount.container.textContent).toBe('')
  })
})
