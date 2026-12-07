// @vitest-environment jsdom
/** Native window-chrome controls for the fully hidden sidebar. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { ShortcutCatalogEntry, ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import { HeaderLeadingControls } from '../src/client/HeaderLeadingControls.ts'
import { en } from '../src/client/locales.ts'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { fire, getByRole, mountComponent, queryByRole, settle } from './native.ts'

const t = makeTranslate({ ...commonEn, ...en })

afterEach(() => {
  document.body.replaceChildren()
  delete document.documentElement.dataset.platform
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const toggleShortcut: ShortcutCatalogEntry = {
  id: 'sidebar.left.toggle' as ShortcutCommandId, label: 'Toggle sidebar', aliases: [], binding: null,
  modified: false, conflicts: [], issue: null, keys: ['⌘', 'B'], aria: 'Meta+B',
}

async function mountControls(options: {
  readonly desktop?: boolean
  readonly canStartSession?: boolean
  readonly shortcuts?: readonly ShortcutCatalogEntry[]
} = {}) {
  if (options.desktop === true) document.documentElement.dataset.platform = 'darwin'
  const startSession = vi.fn()
  const toggleSidebar = vi.fn()
  const selectPanel = vi.fn()
  const trackEntryClick = vi.fn()
  const props = {
    toggleSidebar, startSession, selectPanel, setPinned: vi.fn(), trackEntryClick,
    sources: {
      panels: createSnapshotStore([]),
      shortcuts: createSnapshotStore(options.shortcuts ?? [toggleShortcut]),
      entryPins: createSnapshotStore([]),
      entryActions: createSnapshotStore(false),
      panelInfo: createSnapshotStore({ activePanelId: null }),
      canStartSession: createSnapshotStore(options.canStartSession ?? true),
    },
    t,
    renderFactorySlot: () => null,
  }
  const mount = await mountComponent(HeaderLeadingControls as never, props as never)
  return { container: mount.container, startSession, toggleSidebar, trackEntryClick, dispose: () => mount.dispose() }
}

describe('HeaderLeadingControls', () => {
  it('opens the sidebar and advertises the shared binding', async () => {
    const controls = await mountControls()
    const opener = getByRole(controls.container, 'button', 'Open sidebar')
    expect(opener.hasAttribute('data-sidebar-opener')).toBe(true)
    expect(opener.getAttribute('aria-keyshortcuts')).toBe('Meta+B')
    fire.click(opener)
    await settle()
    expect(controls.toggleSidebar).toHaveBeenCalledOnce()
    expect(controls.trackEntryClick).not.toHaveBeenCalled()
    await controls.dispose()
  })

  it('shows New Session only on Desktop and reports a titlebar click first', async () => {
    const web = await mountControls()
    expect(queryByRole(web.container, 'button', 'New session')).toBeNull()
    await web.dispose()

    const desktop = await mountControls({ desktop: true })
    const button = getByRole(desktop.container, 'button', 'New session')
    fire.click(button)
    await settle()
    expect(desktop.startSession).toHaveBeenCalledOnce()
    expect(desktop.trackEntryClick).toHaveBeenCalledExactlyOnceWith({ menu_name: 'new_session', position: 'titlebar' })
    expect(desktop.trackEntryClick.mock.invocationCallOrder[0]).toBeLessThan(desktop.startSession.mock.invocationCallOrder[0]!)
    await desktop.dispose()
  })

  it('keeps only the sidebar toggle while access excludes starting a Session', async () => {
    const controls = await mountControls({ desktop: true, canStartSession: false })
    getByRole(controls.container, 'button', 'Open sidebar')
    expect(queryByRole(controls.container, 'button', 'New session')).toBeNull()
    await controls.dispose()
  })

  it.each([undefined, 'darwin', 'win32'] as const)('shows the desktop New Session control per platform (%s)', async (platform) => {
    const controls = await mountControls({ desktop: platform !== undefined })
    getByRole(controls.container, 'button', 'Open sidebar')
    expect(queryByRole(controls.container, 'button', 'New session') !== null).toBe(platform !== undefined)
    await controls.dispose()
  })
})
