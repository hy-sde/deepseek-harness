// @vitest-environment jsdom
/**
 * Mobile devices preserve the header control's identity; desktops release
 * its header space while open.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import * as uiPrimitives from '@deepseek-ai/dsh-client-ui-primitives'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ExpandButton } from '../src/client/shell/ExpandButton.ts'
import { createSidebarRightStore } from '../src/client/stores.ts'

// jsdom has no CSS.escape, which an anchored tooltip calls while it mounts.
globalThis.CSS ??= { escape: (value: string) => value.replace(/[^\w-]/g, character => `\\${character}`) } as never

const SESSION = 's-test' as SessionId
const mounts: ComponentMount[] = []

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** Mount the button over its real store and an empty shortcut catalog. */
async function mountButton(shortcuts: readonly ShortcutCatalogEntry[] = [], mobile = false) {
  vi.spyOn(uiPrimitives, 'isMobileDevice').mockReturnValue(mobile)
  const instance = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create()
  const props = {
    sessionId: SESSION,
    store: instance,
    actions: instance.actions,
    // Copy is the dictionary's contract; the key stands in for the translation.
    t: (key: string) => key,
    sources: { shortcuts: { getSnapshot: () => shortcuts, subscribe: () => () => {} } },
  }
  const mount = await mountComponent(ExpandButton, props as never)
  mounts.push(mount)
  const control = (): HTMLElement | null => mount.container.querySelector('[data-sidebar-right-expand]')
  return { instance, mount, control }
}

describe('ExpandButton', () => {
  it('advertises the configured expand binding', async () => {
    const { instance, control, mount } = await mountButton([{ id: 'sidebar.right.toggle' as never, label: 'Toggle', aliases: [],
      binding: null, keys: ['Ctrl', 'B'], aria: 'Control+B', modified: true, conflicts: [], issue: null }], true)
    expect(control()?.getAttribute('aria-keyshortcuts')).toBe('Control+B')
    fireEvent.pointerEnter(control()!)
    const tooltip = await within(mount.container).findByRole('tooltip')
    expect(tooltip.textContent).toContain('chrome.expand')
    expect([...tooltip.querySelectorAll('kbd')].map(key => key.textContent)).toEqual(['Ctrl', 'B'])
    instance.actions.setExpanded(SESSION, true)
    await settle()
    expect(within(mount.container).queryByRole('tooltip')).toBeNull()
  })

  it('offers the way in while the session has no surface yet, and asks the panel to expand', async () => {
    const { instance, control } = await mountButton()
    const button = control()
    if (button === null) throw new Error('expected the expand control')
    expect(button.getAttribute('aria-label')).toBe('chrome.expandAria')
    fireEvent.click(button)
    await settle()
    expect(instance.getSnapshot().bySession[SESSION]?.layout.expanded).toBe(true)
    expect(control()).toBeNull()
    instance.actions.setExpanded(SESSION, false)
    await settle()
    expect(control()?.hasAttribute('disabled')).toBe(false)
  })

  it.each(['push', 'fullscreen'] as const)('retains the disabled control through mobile %s panel opening and closing', async (mode) => {
    const { instance, control } = await mountButton([], true)
    const button = control()
    if (button === null) throw new Error('expected the expand control')
    instance.actions.setMode(SESSION, mode)
    instance.actions.setExpanded(SESSION, true)
    await settle()
    expect(control()).toBe(button)
    expect(button.hasAttribute('disabled')).toBe(true)
    instance.actions.setExpanded(SESSION, false)
    await settle()
    expect(control()).toBe(button)
    expect(button.hasAttribute('disabled')).toBe(false)
  })

  it('releases header space for a manually fullscreen panel on desktop', async () => {
    const { instance, control } = await mountButton()
    instance.actions.setMode(SESSION, 'fullscreen')
    instance.actions.setExpanded(SESSION, true)
    await settle()
    expect(instance.getSnapshot().bySession[SESSION]?.layout.mode).toBe('fullscreen')
    expect(control()).toBeNull()
    instance.actions.setExpanded(SESSION, false)
    await settle()
    expect(control()?.hasAttribute('disabled')).toBe(false)
  })
})
