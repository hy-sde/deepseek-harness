// @vitest-environment jsdom
/** The Browser tab title: the current page title, falling back to the tab title. */
import { afterEach, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { PaneId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { browserAddressCheckpoint } from '../src/client/BrowserPersistence.ts'
import { createBrowserStore } from '../src/client/store.ts'
import { BrowserTitle } from '../src/client/view/BrowserTitle.ts'
import { mountNative, settle, type NativeMount } from './native-harness.ts'

const TAB = brandString<TabId>('tab')
const mounts: NativeMount[] = []

afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

function info(): SidebarRightTabInfo {
  return {
    sidebar: { expanded: true, fullscreen: false },
    panel: { id: brandString<PaneId>('pane'), isFloating: false },
    tab: {
      id: TAB, kind: 'browser', title: 'Browser', contentId: 'sidebar://browser/1', visible: true,
      navigation: { address: 'sidebar://browser/1', params: undefined, revision: 0 },
      signal: new AbortController().signal,
      actions: { bindCommands: (() => vi.fn()) as never, openTab: vi.fn(), openResource: vi.fn(), close: vi.fn() },
    },
  }
}

function bench() {
  const store = createBrowserStore().create('browser-title')
  const tabInfo = createSnapshotStore(info())
  return { store, tabInfo, props: { sources: { tabInfo }, store } }
}

it('uses the current page title and falls back to the tab title', async () => {
  const h = bench()
  const mount = await mountNative(BrowserTitle as never, h.props as never)
  mounts.push(mount)
  expect(mount.container.textContent).toBe('Browser')

  h.store.actions.replace(TAB, browserAddressCheckpoint(
    { kind: 'https', url: 'https://example.test/', title: 'Loaded page' }, 1))
  await mount.setProps(h.props as never)
  await settle()
  expect(mount.container.textContent).toBe('Loaded page')

  h.store.actions.forget(TAB)
  await mount.setProps(h.props as never)
  await settle()
  expect(mount.container.textContent).toBe('Browser')
})
