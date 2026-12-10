// @vitest-environment jsdom
/** A detached tab cannot render Session-scoped extension rows. */
import { afterEach, expect, it, vi } from 'vitest'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { TabMenuContent } from '../src/client/shell/TabMenuContent.ts'

const mounts: ComponentMount[] = []

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
})

it('renders no extension rows for another target or an unretained Session', async () => {
  // The Session seat draws the extension rows; neither target names a retained Session.
  const SessionArea = vi.fn(() => null)
  const views = { getSnapshot: () => [], subscribe: () => () => {} }
  const props = {
    target: { kind: 'image', value: { url: 'blob:original' } },
    dismiss: vi.fn(),
    SessionArea,
    sources: { views },
  }
  const mount = await mountComponent(TabMenuContent, props as never)
  mounts.push(mount)
  expect(mount.container.textContent).toBe('')
  mount.setProps({ ...props, target: { kind: 'tab', value: { sessionId: 'gone', paneId: 'gone', tab: {} } } } as never)
  await settle()
  expect(mount.container.textContent).toBe('')
  expect(SessionArea).not.toHaveBeenCalled()
})
