// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { mountComponent, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { ExitCodeBadge } from '../src/client/tool/components/ExitCodeBadge.ts'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

describe('ExitCodeBadge', () => {
  it('renders the neutral capsule with dot and label', async () => {
    const mount = await mountComponent(ExitCodeBadge as never, { label: 'exit 137' })
    mounts.push(mount)
    const badge = mount.container.querySelector('span[data-tone="neutral"]')
    expect(badge).not.toBeNull()
    expect(badge?.querySelector('span[aria-hidden="true"]')).not.toBeNull()
    expect(badge?.textContent).toContain('exit 137')
  })
})
