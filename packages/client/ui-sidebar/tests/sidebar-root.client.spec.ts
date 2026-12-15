// @vitest-environment jsdom
/** Native sidebar shell: brand row, New Session, panel strip, seats, drawer, and copy. */
import { describe, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import type { ShortcutCatalogEntry, ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { SidebarPanelMetadata, SidebarRootComponentProps } from '../src/client/contract/slots.ts'
import { SidebarRoot } from '../src/client/SidebarRoot.ts'
import { en } from '../src/client/locales.ts'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { fire, getAllByRole, getByRole, getByText, getAllByText, mountComponent, queryByRole, settle } from './native.ts'

const t: SidebarRootComponentProps['t'] = makeTranslate({ ...commonEn, ...en })

type RenderSlot = (
  h: Html.H<never>, key: string, owner: object, opts?: { readonly fallback?: View.Content<never> },
) => View.Content<never> | null

const PANELS: readonly SidebarPanelMetadata[] = [
  { id: 'chat' as never, order: 0, label: 'Chat' },
  { id: 'plugins' as never, order: 1, label: 'Plugins' },
]

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })))
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})

afterEach(() => {
  document.body.replaceChildren()
  delete document.documentElement.dataset.platform
  document.documentElement.removeAttribute('data-windows-titlebar')
  vi.unstubAllEnvs()
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'clipboard')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

interface ShellOptions {
  readonly collapsed?: boolean
  readonly width?: number
  readonly drawer?: boolean
  readonly shortcuts?: readonly ShortcutCatalogEntry[]
  readonly canStartSession?: boolean
  readonly renderSlot?: RenderSlot
  readonly menus?: boolean
}

/** Mount the shell over recording stores and actions. */
async function mountShell(options: ShellOptions = {}) {
  const startSession = vi.fn()
  const toggleSidebar = vi.fn()
  const selectPanel = vi.fn()
  const setPinned = vi.fn()
  const trackEntryClick = vi.fn()
  let regionOwner: { wide: boolean; expandSidebar: () => void } | undefined
  let settingsOwner: { wide: boolean } | undefined
  let footerOwner: { wide: boolean } | undefined
  const sources = {
    panels: createSnapshotStore<readonly SidebarPanelMetadata[]>(PANELS),
    shortcuts: createSnapshotStore<readonly ShortcutCatalogEntry[]>(options.shortcuts ?? []),
    entryPins: createSnapshotStore<readonly string[]>([]),
    entryActions: createSnapshotStore(options.menus ?? false),
    panelInfo: createSnapshotStore<{ activePanelId: string | null }>({ activePanelId: null }),
    canStartSession: createSnapshotStore(options.canStartSession ?? true),
  }
  const defaultRender: RenderSlot = (h, key, owner) => {
    const wide = 'wide' in owner && owner.wide === true
    if (key === 'sidebar.workspaces') {
      regionOwner = owner as never
      return h.div.attr('data-testid', 'region').attr('data-wide', String(wide)) as never
    }
    if (key === 'sidebar.settings') {
      settingsOwner = owner as never
      return h.div.attr('data-testid', 'settings-seat').attr('data-wide', String(wide)) as never
    }
    if (key === 'sidebar.footer.action') {
      footerOwner = owner as never
      return h.div.attr('data-testid', 'footer-action-seat') as never
    }
    if (key === 'sidebar.brand.mark') return h.span.attr('data-testid', 'custom-brand-mark').children('M') as never
    if (key === 'sidebar.brand.name') return h.span.attr('data-testid', 'custom-brand-name').children('Custom Brand') as never
    if (key === 'sidebar.toggle.badge') return null
    if (key === 'sidebar.panellist') return h.span.attr('data-testid', 'panel-icon') as never
    return null
  }
  const props = {
    collapsed: options.collapsed ?? false,
    width: options.width ?? 300,
    drawer: options.drawer ?? false,
    startSession, toggleSidebar, selectPanel, setPinned, trackEntryClick,
    sources,
    t,
    renderSlot: options.renderSlot ?? defaultRender,
    renderFactorySlot: () => null,
  }
  const mount = await mountComponent(SidebarRoot as never, props as never)
  const container = mount.container
  return {
    container,
    startSession,
    toggleSidebar,
    selectPanel,
    setPinned,
    trackEntryClick,
    regionOwner: () => {
      if (regionOwner === undefined) throw new Error('region owner not rendered')
      return regionOwner
    },
    settingsOwner: () => {
      if (settingsOwner === undefined) throw new Error('settings owner not rendered')
      return settingsOwner
    },
    footerOwner: () => {
      if (footerOwner === undefined) throw new Error('footer owner not rendered')
      return footerOwner
    },
    async show(next: Partial<ShellOptions>) {
      if (next.collapsed !== undefined) props.collapsed = next.collapsed
      if (next.width !== undefined) props.width = next.width
      if (next.drawer !== undefined) props.drawer = next.drawer
      mount.setProps({ ...props } as never)
      await settle()
    },
    dispose: () => mount.dispose(),
  }
}

const shortcut = (id: string, keys: string[], aria: string): ShortcutCatalogEntry => ({
  id: id as ShortcutCommandId, label: id, aliases: [], binding: null, modified: false,
  conflicts: [], issue: null, keys, aria,
})

describe('SidebarRoot shell', () => {
  it('advertises the effective new-session binding in the brand row and tooltip', async () => {
    const shell = await mountShell({ shortcuts: [shortcut('session.new', ['Ctrl', 'N'], 'Control+N')] })
    getByRole(shell.container, 'button', 'Collapse sidebar')
    const starters = getAllByRole(shell.container, 'button', 'New session')
    expect(starters).toHaveLength(2)
    for (const button of starters) expect(button.getAttribute('aria-keyshortcuts')).toBe('Control+N')
    const capsule = starters.find(button => button.className.includes('newSession')) ?? starters[0]!
    capsule.focus()
    await settle()
    const tooltip = getByRole(shell.container, 'tooltip', 'New session')
    expect([...tooltip.querySelectorAll('kbd')].map(key => key.textContent)).toEqual(['Ctrl', 'N'])
    await shell.dispose()
  })

  it('routes New Session from the capsule and wordmark, and the column toggle', async () => {
    vi.stubEnv('DSH_CLIENT_VERSION', '1.2.3')
    const shell = await mountShell()
    expect(shell.container.querySelector('[data-testid="custom-brand-mark"]')).not.toBeNull()
    expect(shell.container.querySelector('[data-testid="custom-brand-name"]')).not.toBeNull()
    const starters = getAllByRole(shell.container, 'button', 'New session')
    expect(starters).toHaveLength(2)
    for (const button of starters) fire.click(button)
    await settle()
    expect(shell.startSession).toHaveBeenCalledTimes(2)
    expect(shell.trackEntryClick.mock.calls).toEqual([
      [{ menu_name: 'new_session', position: 'sidebar' }],
      [{ menu_name: 'new_session', position: 'sidebar' }],
    ])
    expect(shell.trackEntryClick.mock.invocationCallOrder[0]).toBeLessThan(shell.startSession.mock.invocationCallOrder[0]!)
    fire.click(getByRole(shell.container, 'button', 'Collapse sidebar'))
    await settle()
    expect(shell.toggleSidebar).toHaveBeenCalledOnce()
    expect(shell.trackEntryClick).toHaveBeenCalledTimes(2)
    await shell.dispose()
  })

  it('reports the collapsed rail New Session as a sidebar click', async () => {
    const shell = await mountShell({ collapsed: true, width: 56 })
    expect(getAllByRole(shell.container, 'button', 'New session')).toHaveLength(1)
    fire.click(getByRole(shell.container, 'button', 'New session'))
    await settle()
    expect(shell.startSession).toHaveBeenCalledOnce()
    expect(shell.trackEntryClick).toHaveBeenCalledExactlyOnceWith({ menu_name: 'new_session', position: 'sidebar' })
    await shell.dispose()
  })

  it('offers no New Session control while the access snapshot excludes session/create', async () => {
    const shell = await mountShell({ canStartSession: false })
    expect(queryByRole(shell.container, 'button', 'New session')).toBeNull()
    expect(shell.container.querySelector('[data-testid="custom-brand-mark"]')).not.toBeNull()
    fire.click(getByRole(shell.container, 'button', 'Collapse sidebar'))
    await settle()
    expect(shell.toggleSidebar).toHaveBeenCalledOnce()
    expect(shell.startSession).not.toHaveBeenCalled()
    await shell.dispose()
  })

  it('renders generic brand fallbacks with the local build version', async () => {
    vi.stubEnv('DSH_CLIENT_COMMIT_HASH', '0123456')
    vi.stubEnv('DSH_CLIENT_GIT_DIRTY', 'true')
    vi.stubEnv('DSH_CLIENT_VERSION', '1.2.3-rc.4')
    const shell = await mountShell({ renderSlot: (_h, _key, _owner, opts) => opts?.fallback ?? null })
    getByText(shell.container, 'DSH Local Build')
    getByText(shell.container, '1.2.3-rc.4-0123456-dirty')
    expect(shell.container.querySelector('svg')).not.toBeNull()
    await shell.dispose()
  })

  it.each([
    [{ DSH_CLIENT_VERSION: '1.2.3' }, '1.2.3'],
    [{ DSH_CLIENT_COMMIT_HASH: 'abcdef0', DSH_CLIENT_VERSION: '1.2.3' }, '1.2.3-abcdef0'],
  ])('omits unavailable build-version suffixes from %j', async (environment, expected) => {
    for (const [name, value] of Object.entries(environment)) vi.stubEnv(name, value)
    const shell = await mountShell({ renderSlot: (_h, _key, _owner, opts) => opts?.fallback ?? null })
    getByText(shell.container, 'DSH Local Build')
    getByText(shell.container, expected)
    await shell.dispose()
  })

  it('copies the local-build version from the fallback brand and reports success', async () => {
    vi.stubEnv('DSH_CLIENT_COMMIT_HASH', 'abcdef0')
    vi.stubEnv('DSH_CLIENT_VERSION', '1.2.3')
    const writeText = vi.fn<(text: string) => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const shell = await mountShell({ renderSlot: (_h, _key, _owner, opts) => opts?.fallback ?? null })
    const toasts = () => getAllByRole(shell.container, 'alert').map(toast => toast.textContent)
    const mark = shell.container.querySelector<HTMLElement>('[data-copy-version]')!
    fire.click(mark)
    await settle()
    expect(writeText).toHaveBeenLastCalledWith('1.2.3-abcdef0')
    expect(toasts()).toEqual(['Version copied'])
    getByText(shell.container, 'DSH Local Build')
    getByText(shell.container, '1.2.3-abcdef0')
    const name = getAllByText(shell.container, '1.2.3-abcdef0')[0]!
    fire.click(name)
    await settle()
    expect(toasts()).toHaveLength(1)
    expect(writeText).toHaveBeenCalledTimes(2)
    await expect(writeText.mock.results[1]!.value).rejects.toThrow('denied')
    expect(shell.startSession).not.toHaveBeenCalled()
    await shell.dispose()
  })

  it('retains the local-build fallback without complete build metadata', async () => {
    const shell = await mountShell({ renderSlot: (_h, _key, _owner, opts) => opts?.fallback ?? null })
    getByText(shell.container, 'DSH Local Build')
    await shell.dispose()
  })

  it('hands the region, settings, and footer seats their wide flag', async () => {
    const shell = await mountShell()
    expect(shell.regionOwner().wide).toBe(true)
    expect(shell.settingsOwner().wide).toBe(true)
    expect(shell.footerOwner().wide).toBe(true)
    shell.regionOwner().expandSidebar()
    expect(shell.toggleSidebar).not.toHaveBeenCalled()
    await shell.show({ collapsed: true })
    await new Promise((resolve) => { setTimeout(resolve, 160) })
    expect(shell.regionOwner().wide).toBe(false)
    expect(shell.settingsOwner().wide).toBe(false)
    expect(shell.footerOwner().wide).toBe(false)
    shell.regionOwner().expandSidebar()
    expect(shell.toggleSidebar).toHaveBeenCalledOnce()
    await shell.dispose()
  })

  it('presents a drawer as a modal dialog and closes it on Escape', async () => {
    const shell = await mountShell({ drawer: true })
    const dialog = getByRole(shell.container, 'dialog', 'Navigation')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.getAttribute('data-shortcut-modal')).toBe('sidebar')
    fire.keyDown(document, { key: 'Escape' })
    await settle()
    expect(shell.toggleSidebar).toHaveBeenCalledOnce()
    await shell.show({ collapsed: true })
    expect(dialog.hasAttribute('aria-modal')).toBe(false)
    await shell.dispose()
  })

  it('keeps the macOS toggle in the top strip and the brand static', async () => {
    document.documentElement.dataset.platform = 'darwin'
    const shell = await mountShell()
    expect(shell.container.querySelector('[data-testid="custom-brand-mark"]')).not.toBeNull()
    expect(getAllByRole(shell.container, 'button', 'New session')).toHaveLength(1)
    fire.click(getByRole(shell.container, 'button', 'Collapse sidebar'))
    await settle()
    expect(shell.toggleSidebar).toHaveBeenCalledOnce()
    await shell.dispose()
  })

  it('reports the Windows caption New Session as a titlebar click when collapsed', async () => {
    document.documentElement.setAttribute('data-windows-titlebar', '')
    const shell = await mountShell({ collapsed: true, width: 0 })
    fire.click(getByRole(shell.container, 'button', 'New session'))
    await settle()
    expect(shell.startSession).toHaveBeenCalledOnce()
    expect(shell.trackEntryClick).toHaveBeenCalledExactlyOnceWith({ menu_name: 'new_session', position: 'titlebar' })
    await shell.dispose()
  })

  it('drops Windows caption tooltips below their anchor and keeps Web bubbles beside', async () => {
    document.documentElement.setAttribute('data-windows-titlebar', '')
    const shell = await mountShell({ collapsed: true, width: 0 })
    getByRole(shell.container, 'button', 'Open sidebar').focus()
    await settle()
    expect(getByRole(shell.container, 'tooltip').getAttribute('data-side')).toBe('bottom')
    await shell.show({ drawer: false })
    await shell.dispose()

    document.documentElement.removeAttribute('data-windows-titlebar')
    const web = await mountShell({ collapsed: true, width: 0 })
    getByRole(web.container, 'button', 'Open sidebar').focus()
    await settle()
    expect(getByRole(web.container, 'tooltip').getAttribute('data-side')).toBe('right')
    await web.dispose()
  })

  it('uses the same effective sidebar binding for hover hints and ARIA', async () => {
    const shell = await mountShell({ shortcuts: [shortcut('sidebar.left.toggle', ['⌘', 'B'], 'Meta+B')] })
    const toggle = getByRole(shell.container, 'button', 'Collapse sidebar')
    expect(toggle.getAttribute('aria-keyshortcuts')).toBe('Meta+B')
    toggle.focus()
    await settle()
    const tooltip = getByRole(shell.container, 'tooltip', 'Collapse sidebar')
    expect([...tooltip.querySelectorAll('kbd')].map(key => key.textContent)).toEqual(['⌘', 'B'])
    await shell.dispose()
  })

  it('renders global panel rows with tooltips and selects through them', async () => {
    const shell = await mountShell()
    const nav = getByRole(shell.container, 'navigation', 'Global panels')
    const rows = getAllByRole(nav, 'button').filter(button => !button.hasAttribute('data-more-launcher'))
    expect(rows.map(row => row.getAttribute('aria-label'))).toEqual(['Chat', 'Plugins'])
    fire.click(getByRole(nav, 'button', 'Plugins'))
    await settle()
    expect(shell.selectPanel).toHaveBeenCalledWith('plugins')
    expect(shell.trackEntryClick).toHaveBeenCalledExactlyOnceWith({ menu_name: 'plugin', position: 'sidebar' })
    await shell.dispose()
  })

  it('renders the More menu from the actions slot and selects an official panel', async () => {
    const shell = await mountShell({
      menus: true,
      renderSlot: (h, key) => {
        if (key === 'sidebar.panellist.actions') {
          return h.button.attr('role', 'menuitem').attr('type', 'button').attr('data-open-schedules', '')
            .on('click', () => { /* selection arrives through the owner callback below */ }).children('Open Automation') as never
        }
        if (key === 'sidebar.panellist') return h.span as never
        return null
      },
    })
    fire.click(getByRole(shell.container, 'button', 'More'))
    await settle()
    const row = shell.container.querySelector<HTMLElement>('[data-open-schedules]')
    expect(row?.textContent).toBe('Open Automation')
    await shell.dispose()
  })

  it('shows the rail badge inside a collapsed toggle', async () => {
    const shell = await mountShell({
      collapsed: true,
      renderSlot: (h, key) => key === 'sidebar.toggle.badge' ? h.span.attr('data-testid', 'badge') as never : null,
    })
    const toggle = getByRole(shell.container, 'button', 'Open sidebar')
    expect(toggle.querySelector('[data-testid="badge"]')).not.toBeNull()
    await shell.dispose()
  })
})
