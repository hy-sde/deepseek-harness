// @vitest-environment jsdom
/**
 * Behavior specs for the sidebar shell twin: SidebarRootEffect must produce
 * the same DOM shape as the React SidebarRoot.tsx (root column geometry,
 * drawer modal attributes, toggle control, brand identity, panel strip,
 * slot anchors) and route its messages to the owner callbacks exactly like
 * the React component's handlers.
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import css from '../src/client/SidebarRoot.module.css'
import { SidebarRootEffect } from '../src/client/SidebarRoot.component.ts'

afterEach(cleanup)

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: { component: unknown; options: Record<string, never> } = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

async function mountEffect(container: HTMLElement, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(SidebarRootEffect, props))
  const mount = renderer.mount('ui-sidebar.effect.twins', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 20))
  document.body.replaceChildren()
})

type TrackCall = { readonly menu_name: string; readonly position: string }

const baseProps = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  collapsed: false,
  width: 320,
  drawer: false,
  windowsTitlebar: false,
  darwin: false,
  wide: true,
  panels: [
    { id: 'chat', order: 0, label: 'Chat' },
    { id: 'plugins', order: 1, label: 'Plugins' },
  ],
  unpinned: [],
  activePanelId: 'chat',
  hasEntryActions: false,
  canStartSession: true,
  buildVersion: undefined,
  shortcut: { id: 'sidebar.toggle', keys: '⌘B', aria: 'Command+B' },
  newShortcut: { id: 'session.create', keys: '⌘N', aria: 'Command+N' },
  startSession: vi.fn(),
  toggleSidebar: vi.fn(),
  selectPanel: vi.fn(),
  trackEntryClick: vi.fn<(attributes: TrackCall) => void>(),
  t: (key: string) => `t:${key}`,
  ...overrides,
})

describe('SidebarRootEffect', () => {
  it('renders the expanded column with brand identity, panel strip, and slot anchors', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, baseProps())

    const root = container.firstElementChild
    expect(root).not.toBeNull()
    expect(root?.classList.contains(`${css.root}`)).toBe(true)
    expect(root?.classList.contains(`${css.collapsed}`)).toBe(false)
    expect(root?.getAttribute('style')).toContain('320px')

    // Logo row carries the brand button (New Session) and the toggle.
    const logoRow = root?.querySelector(`.${css.logoRow}`)
    expect(logoRow?.getAttribute('data-window-drag')).toBe('')
    const brand = logoRow?.querySelector(`button.${css.brand}`)
    expect(brand?.getAttribute('aria-label')).toBe('t:session.new.label')
    expect(brand?.getAttribute('aria-keyshortcuts')).toBe('Command+N')
    const toggle = logoRow?.querySelector('[data-sidebar-toggle]')
    expect(toggle?.getAttribute('aria-label')).toBe('t:toggle.collapse')
    expect(toggle?.getAttribute('aria-keyshortcuts')).toBe('Command+B')
    // The toggle icon carries css.panelIcon: the collapsed-rail rules hide it
    // and swap the whale mark for the expand glyph on hover.
    const toggleIcon = toggle?.querySelector('svg[data-icon="dsw-icon-panel-left-outline-regular"]')
    expect(toggleIcon?.getAttribute('width')).toBe('16')
    expect(toggleIcon?.classList.contains(`${css.panelIcon}`)).toBe(true)

    // Brand identity falls back to the local-build mark.
    expect(root?.querySelector(`.${css.fallbackBrandName}`)?.textContent).toBe('t:brand.localBuild')

    // Panel strip lists non-unpinned rows with the active row marked.
    const strip = root?.querySelector(`.${css.panelStrip}`)
    expect(strip?.getAttribute('aria-label')).toBe('t:panels.label')
    const rows = strip?.querySelectorAll('button')
    expect(rows?.length).toBe(2)
    const active = root?.querySelector(`.${css.panelActive}`)
    expect(active?.getAttribute('aria-label')).toBe('Chat')
    expect(active?.getAttribute('aria-current')).toBe('page')

    // Slot anchors mark every sub-seat the React shell renders through slots.
    expect(root?.querySelector('[data-slot="sidebar.brand.mark"]')).not.toBeNull()
    expect(root?.querySelector('[data-slot="sidebar.brand.name"]')).not.toBeNull()
    expect(root?.querySelectorAll('[data-slot="sidebar.panellist"]').length).toBe(2)
    expect(root?.querySelector('[data-slot="sidebar.workspaces"]')).not.toBeNull()
    expect(root?.querySelector('[data-slot="sidebar.settings"]')).not.toBeNull()
    expect(root?.querySelector('[data-slot="sidebar.footer.action"]')).not.toBeNull()
    expect(root?.querySelector('[data-more-launcher]')).toBeNull()
  })

  it('renders the collapsed rail and drawer modal attributes', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, baseProps({ collapsed: true, wide: false, drawer: true }))

    const root = container.firstElementChild
    expect(root?.classList.contains(`${css.root}`)).toBe(true)
    expect(root?.classList.contains(`${css.collapsed}`)).toBe(true)
    expect(root?.getAttribute('style') ?? '').not.toContain('width')
    expect(root?.getAttribute('role')).toBe('dialog')
    expect(root?.getAttribute('data-shortcut-modal')).toBe('sidebar')
    // A collapsed drawer is not modal yet; the expanded mount below is.
    expect(root?.getAttribute('aria-modal')).toBeNull()
    expect(root?.getAttribute('aria-label')).toBe('t:navigation.label')
    expect(root?.getAttribute('tabindex')).toBe('-1')

    // Collapsed rail: the whale mark replaces the wide brand.
    expect(root?.querySelector(`.${css.railMark}`)).not.toBeNull()
    expect(root?.querySelector(`.${css.brand}`)).toBeNull()
    // The toggle announces the open direction while collapsed.
    const toggle = root?.querySelector('[data-sidebar-toggle]')
    expect(toggle?.getAttribute('aria-label')).toBe('t:toggle.open')
    // Drawer autofocus marks the toggle.
    expect(toggle?.getAttribute('data-modal-autofocus')).toBe('')
    // The collapsed rail carries the toggle badge slot.
    expect(root?.querySelector('[data-slot="sidebar.toggle.badge"]')).not.toBeNull()

    // The owner projects railIn after a live collapse; a cold collapsed
    // mount (railIn undefined) carries only the collapsed class.
    expect(root?.classList.contains(`${css.railIn}`)).toBe(false)
    const rail = await mountEffect(container, baseProps({ collapsed: true, wide: false, railIn: true }))
    expect(container.children[1]?.classList.contains(`${css.railIn}`)).toBe(true)
    // wide mounts never take the rail class.
    await mountEffect(container, baseProps({ railIn: true }))
    expect(container.children[2]?.classList.contains(`${css.railIn}`)).toBe(false)
    void rail

    // An expanded drawer is modal; a collapsed drawer is not.
    const modal = await mountEffect(container, baseProps({ drawer: true, collapsed: false }))
    const modalRoot = container.children[3]
    expect(modalRoot?.getAttribute('aria-modal')).toBe('true')
    expect(modal.model()).toEqual({})
  })

  it('filters unpinned panel rows and keeps the fixed panel', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, baseProps({
      panels: [
        { id: 'chat', order: 0, label: 'Chat' },
        { id: 'plugins', order: 1, label: 'Plugins' },
        { id: 'files', order: 2, label: 'Files' },
      ],
      unpinned: ['files'],
    }))

    const rows = container.querySelectorAll(`.${css.panelRow}`)
    const labels = [...rows].map(row => row.getAttribute('aria-label'))
    expect(labels).toEqual(['Chat', 'Plugins'])
  })

  it('routes ToggleSidebar and SelectPanel to the owner callbacks', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const toggleSidebar = vi.fn()
    const selectPanel = vi.fn()
    const trackEntryClick = vi.fn<(attributes: TrackCall) => void>()
    const mount = await mountEffect(container, baseProps({ toggleSidebar, selectPanel, trackEntryClick }))

    container.querySelector<HTMLElement>('[data-sidebar-toggle]')?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(toggleSidebar).toHaveBeenCalledTimes(1)

    // Official panels report their analytics category before selection;
    // unofficial panels select without reporting.
    container.querySelectorAll<HTMLElement>(`.${css.panelRow}`)[1]?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(trackEntryClick).toHaveBeenCalledWith({ menu_name: 'plugin', position: 'sidebar' })
    expect(selectPanel).toHaveBeenCalledWith('plugins')

    container.querySelectorAll<HTMLElement>(`.${css.panelRow}`)[0]?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(trackEntryClick).toHaveBeenCalledTimes(1)
    expect(selectPanel).toHaveBeenCalledWith('chat')

    // The messages are also reachable directly through the mount face.
    mount.send({ _tag: 'ToggleSidebar' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(toggleSidebar).toHaveBeenCalledTimes(2)

    mount.send({ _tag: 'SelectPanel', id: 'chat' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(selectPanel).toHaveBeenCalledWith('chat')
  })

  it('tracks the New Session entry click with the sidebar position', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const startSession = vi.fn()
    const trackEntryClick = vi.fn<(attributes: TrackCall) => void>()
    const mount = await mountEffect(container, baseProps({ startSession, trackEntryClick }))

    container.querySelector<HTMLElement>(`button.${css.brand}`)?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(trackEntryClick).toHaveBeenCalledWith({ menu_name: 'new_session', position: 'sidebar' })
    expect(startSession).toHaveBeenCalledTimes(1)

    mount.send({ _tag: 'OpenNewSession', position: 'titlebar' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(trackEntryClick).toHaveBeenLastCalledWith({ menu_name: 'new_session', position: 'titlebar' })
    expect(startSession).toHaveBeenCalledTimes(2)
  })

  it('skips the brand New Session on macOS and the strip when panels are empty', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, baseProps({ darwin: true, panels: [] }))

    // macOS keeps the brand a plain span.
    expect(container.querySelector(`button.${css.brand}`)).toBeNull()
    expect(container.querySelector(`.${css.brand}`)).not.toBeNull()
    expect(container.querySelector(`.${css.panelStrip}`)).toBeNull()
    // The foot row still carries the standalone New Session control.
    expect(container.querySelector(`.${css.newSession}`)).not.toBeNull()
  })

  it('renders the More launcher only when entry actions exist', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const trackEntryClick = vi.fn<(attributes: TrackCall) => void>()
    await mountEffect(container, baseProps({ hasEntryActions: true, trackEntryClick }))

    const more = container.querySelector('[data-more-launcher]')
    expect(more?.getAttribute('aria-haspopup')).toBe('menu')
    expect(more?.getAttribute('aria-expanded')).toBe('false')

    // The launcher reports the More entry click; opening the menu itself
    // stays owner wiring.
    ;(more as HTMLElement | null)?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(trackEntryClick).toHaveBeenCalledWith({ menu_name: 'more', position: 'sidebar' })
  })

  it('renders the build version brand and routes copy clicks without New Session', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const startSession = vi.fn()
    await mountEffect(container, baseProps({ buildVersion: '2026.12.04', startSession }))

    expect(container.querySelector('[data-copy-version]')).not.toBeNull()
    expect(container.querySelector(`.${css.buildVersion}`)?.textContent).toBe('2026.12.04')
    expect(container.querySelector(`.${css.fallbackBrandName}`)).toBeNull()

    // The copy affordance owns its click: the brand button's New Session
    // action does not fire for it (mirrors the React closest() guard).
    container.querySelector<HTMLElement>('[data-copy-version]')?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(startSession).not.toHaveBeenCalled()

    // A direct brand-button click still opens New Session.
    container.querySelector<HTMLElement>(`button.${css.brand}`)?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(startSession).toHaveBeenCalledTimes(1)
  })
})
