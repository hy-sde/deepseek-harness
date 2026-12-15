// @vitest-environment jsdom
/** Global panel rows, launcher pins, the More menu, analytics, and trailing content. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { SidebarPanelMetadata } from '../src/client/contract/slots.ts'
import { SidebarRoot } from '../src/client/SidebarRoot.ts'
import { en } from '../src/client/locales.ts'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { fire, getAllByRole, getByRole, queryByRole, mountComponent, settle } from './native.ts'

const ALPHA = 'sidebar-test-alpha' as never
const BETA = 'sidebar-test-beta' as never
const PLUGINS = 'plugins' as never
const SCHEDULES = 'schedules' as never
const t = makeTranslate({ ...commonEn, ...en })

interface ActionsOwner {
  readonly entries: readonly { id: string; label: string; pinned: boolean; active: boolean }[]
  readonly onOpen: (id: string) => void
  readonly onPinnedChange: (id: string, pinned: boolean) => void
  readonly onDismiss: () => void
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })))
  vi.stubGlobal('CSS', { escape: (value: string) => value })
})

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** One direct-mounted shell over controllable stores and slot renderers. */
async function bench(options: { collapsed?: boolean } = {}) {
  const panels = createSnapshotStore<readonly SidebarPanelMetadata[]>([])
  const entryPins = createSnapshotStore<readonly string[]>([])
  const entryActions = createSnapshotStore(false)
  const panelInfo = createSnapshotStore<{ activePanelId: string | null }>({ activePanelId: null })
  const selectPanel = vi.fn((id: string) => { panelInfo.set({ activePanelId: id }) })
  const trackEntryClick = vi.fn()
  const trailing = new Set<string>()
  let actionsOwner: ActionsOwner | undefined
  const props = {
    collapsed: options.collapsed ?? false,
    width: options.collapsed === true ? 56 : 300,
    drawer: false,
    startSession: vi.fn(), toggleSidebar: vi.fn(), selectPanel, trackEntryClick,
    setPinned: vi.fn((id: string, pinned: boolean) => {
      const current = entryPins.getSnapshot()
      if (pinned) {
        entryPins.set(current.filter(value => value !== id))
        return
      }
      entryPins.set(current.includes(id) ? current : [...current, id])
    }),
    sources: {
      panels, shortcuts: createSnapshotStore([]), entryPins, entryActions, panelInfo,
      canStartSession: createSnapshotStore(true),
    },
    t,
    renderSlot: (h: Html.H<never>, key: string, owner: object, opts?: { only?: string }): View.Content<never> | null => {
      if (key === 'sidebar.panellist') {
        const at = owner as { size: number; active: boolean }
        return h.span.attr('data-testid', `${opts?.only ?? ''}-icon`).attr('data-active', String(at.active)).children(
          h.svg.attrs({ width: String(at.size), height: String(at.size), viewBox: '0 0 16 16' }),
        ) as never
      }
      if (key === 'sidebar.panellist.trailing') {
        if (opts?.only === undefined || !trailing.has(opts.only)) return null
        const at = owner as { wide: boolean; active: boolean }
        return h.span.attr('data-testid', 'count').attr('data-wide', String(at.wide)).attr('data-active', String(at.active)).children(
          h.span.attr('aria-hidden', 'true').children(at.wide ? '6' : '•'),
          h.span.children('6 waiting'),
        ) as never
      }
      if (key === 'sidebar.panellist.actions') {
        actionsOwner = owner as ActionsOwner
        const at = actionsOwner
        return h.span.style({ display: 'contents' }).children(
          ...at.entries.flatMap(entry => [
            h.button.attr('type', 'button').attr('role', 'menuitem')
              .attr('aria-current', entry.active ? 'page' : undefined)
              .on('click', () => { at.onOpen(entry.id); return undefined }).children(`Open ${entry.label}`),
            h.button.attr('type', 'button').attr('role', 'menuitem')
              .on('click', () => { at.onPinnedChange(entry.id, !entry.pinned); return undefined })
              .children(`${entry.pinned ? 'Unpin' : 'Pin'} ${entry.label}`),
          ]),
          h.button.attr('type', 'button').attr('role', 'menuitem')
            .on('click', () => { at.onOpen('plugins'); return undefined }).children('Open Plugins'),
          h.button.attr('type', 'button').attr('role', 'menuitem')
            .on('click', () => { at.onDismiss(); return undefined }).children('Dismiss'),
        ) as never
      }
      return null
    },
    renderFactorySlot: () => null,
  }
  const mount = await mountComponent(SidebarRoot as never, props as never)
  return {
    container: mount.container,
    panels, entryPins, entryActions, panelInfo, selectPanel, trackEntryClick, trailing,
    actionsOwner: () => actionsOwner,
    dispose: () => mount.dispose(),
  }
}

const nav = (container: HTMLElement): HTMLElement => getByRole(container, 'navigation', 'Global panels')

/** Poll until an assertion passes. */
async function waitFor<T>(read: () => T, timeoutMs = 1500): Promise<T> {
  const started = Date.now()
  for (;;) {
    try { return read() } catch (error) {
      if (Date.now() - started > timeoutMs) throw error
      await settle()
    }
  }
}

describe('sidebar global panels', () => {
  it('renders the navigation, its ordered rows, and nothing when empty', async () => {
    const shell = await bench()
    expect(queryByRole(shell.container, 'navigation')).toBeNull()
    shell.panels.set([
      { id: BETA, order: 10, label: 'Beta panel' },
      { id: ALPHA, order: 20, label: 'Alpha panel' },
    ])
    await settle()
    const navigation = nav(shell.container)
    expect(getAllByRole(navigation, 'button').map(row => row.getAttribute('aria-label'))).toEqual(['Beta panel', 'Alpha panel'])
    shell.panels.set([])
    await settle()
    expect(queryByRole(shell.container, 'navigation')).toBeNull()
    await shell.dispose()
  })

  it.each([false, true])('renders icon rows with tooltips (collapsed=%s)', async (collapsed) => {
    const shell = await bench({ collapsed })
    shell.panels.set([{ id: ALPHA, order: 0, label: 'Alpha panel' }, { id: BETA, order: 10, label: 'Beta panel' }])
    await settle()
    const navigation = nav(shell.container)
    for (const [id, label] of [[ALPHA, 'Alpha panel'], [BETA, 'Beta panel']] as const) {
      const row = getByRole(navigation, 'button', label)
      expect(row.getAttribute('aria-current')).toBeNull()
      expect(row.textContent).toBe('')
      const icon = row.querySelector<HTMLElement>(`[data-testid="${id}-icon"]`)!
      expect(icon.getAttribute('data-active')).toBe('false')
      expect(icon.querySelector('svg')?.getAttribute('width')).toBe('18')
      row.focus()
      await settle()
      expect(document.activeElement).toBe(row)
      expect(getByRole(shell.container, 'tooltip').textContent).toBe(label)
      row.blur()
      await settle()
      expect(queryByRole(shell.container, 'tooltip')).toBeNull()
    }
    await shell.dispose()
  })

  it('selects a panel and keeps the selection active across repeated clicks', async () => {
    const shell = await bench()
    shell.panels.set([{ id: ALPHA, order: 0, label: 'Alpha panel' }, { id: BETA, order: 10, label: 'Beta panel' }])
    await settle()
    const navigation = nav(shell.container)
    const alpha = getByRole(navigation, 'button', 'Alpha panel')
    const beta = getByRole(navigation, 'button', 'Beta panel')
    fire.click(alpha)
    await settle()
    expect(shell.selectPanel).toHaveBeenLastCalledWith(ALPHA)
    expect(shell.panelInfo.getSnapshot()).toEqual({ activePanelId: ALPHA })
    expect(alpha.getAttribute('aria-current')).toBe('page')
    expect(beta.getAttribute('aria-current')).toBeNull()
    expect(alpha.querySelector<HTMLElement>(`[data-testid="${ALPHA}-icon"]`)!.getAttribute('data-active')).toBe('true')
    fire.click(alpha)
    await settle()
    expect(alpha.getAttribute('aria-current')).toBe('page')
    fire.click(beta)
    await settle()
    expect(shell.selectPanel).toHaveBeenLastCalledWith(BETA)
    expect(alpha.getAttribute('aria-current')).toBeNull()
    expect(beta.getAttribute('aria-current')).toBe('page')
    expect(alpha.querySelector<HTMLElement>(`[data-testid="${ALPHA}-icon"]`)!.getAttribute('data-active')).toBe('false')
    await shell.dispose()
  })

  it('does not select on DOM focus', async () => {
    const shell = await bench()
    shell.panels.set([{ id: ALPHA, order: 0, label: 'Alpha panel' }])
    await settle()
    const row = getByRole(shell.container, 'button', 'Alpha panel')
    row.focus()
    await settle()
    expect(document.activeElement).toBe(row)
    expect(shell.panelInfo.getSnapshot()).toEqual({ activePanelId: null })
    expect(shell.selectPanel).not.toHaveBeenCalled()
    await shell.dispose()
  })

  it('refreshes panel labels from the store', async () => {
    const shell = await bench()
    shell.panels.set([{ id: ALPHA, order: 0, label: 'Alpha panel' }])
    await settle()
    getByRole(shell.container, 'button', 'Alpha panel')
    shell.panels.set([{ id: ALPHA, order: 0, label: '甲面板' }])
    await settle()
    getByRole(shell.container, 'button', '甲面板')
    await shell.dispose()
  })

  it('shows More only while the actions list has entries and toggles its menu', async () => {
    const shell = await bench()
    shell.panels.set([{ id: ALPHA, order: 0, label: 'Alpha panel' }])
    await settle()
    expect(queryByRole(shell.container, 'button', 'More')).toBeNull()
    shell.entryActions.set(true)
    await settle()
    const more = getByRole(shell.container, 'button', 'More')
    expect(more.textContent).toBe('')
    expect(more.getAttribute('aria-haspopup')).toBe('menu')
    fire.click(more)
    await settle()
    expect(more.getAttribute('aria-expanded')).toBe('true')
    fire.click(more)
    await settle()
    expect(more.getAttribute('aria-expanded')).toBe('false')
    await shell.dispose()
  })

  it('pins, unpins, and opens panels through the More menu', async () => {
    const shell = await bench()
    shell.panels.set([
      { id: PLUGINS, order: 0, label: 'Plugins' },
      { id: BETA, order: 10, label: 'Beta panel' },
      { id: ALPHA, order: 20, label: 'Alpha panel' },
    ])
    shell.entryActions.set(true)
    await settle()
    const navigation = nav(shell.container)
    fire.click(getByRole(navigation, 'button', 'More'))
    await settle()
    const menu = getByRole(shell.container, 'menu')
    expect(getAllByRole(menu, 'menuitem').map(row => row.textContent))
      .toEqual(['Open Beta panel', 'Unpin Beta panel', 'Open Alpha panel', 'Unpin Alpha panel', 'Open Plugins', 'Dismiss'])
    expect(shell.actionsOwner()?.entries.map(entry => entry.id)).toEqual([BETA, ALPHA])

    fire.click(getByRole(menu, 'menuitem', 'Unpin Alpha panel'))
    await settle()
    expect(shell.entryPins.getSnapshot()).toEqual([ALPHA])
    expect(queryByRole(navigation, 'button', 'Alpha panel')).toBeNull()
    getByRole(menu, 'menuitem', 'Pin Alpha panel')

    fire.click(getByRole(menu, 'menuitem', 'Open Alpha panel'))
    await settle()
    expect(shell.selectPanel).toHaveBeenLastCalledWith(ALPHA)
    fire.click(getByRole(menu, 'menuitem', 'Pin Alpha panel'))
    await settle()
    const row = getByRole(navigation, 'button', 'Alpha panel')
    expect(row.getAttribute('aria-current')).toBe('page')
    fire.keyDown(document, { key: 'Escape' })
    await settle()
    await waitFor(() => { expect(queryByRole(shell.container, 'menu')).toBeNull() })
    expect(getByRole(navigation, 'button', 'More').getAttribute('aria-expanded')).toBe('false')
    await shell.dispose()
  })

  it('reports official panel rows and every More click', async () => {
    const shell = await bench()
    shell.panels.set([
      { id: PLUGINS, order: 0, label: 'Plugins' },
      { id: SCHEDULES, order: 5, label: 'Automation' },
      { id: ALPHA, order: 20, label: 'Alpha panel' },
    ])
    await settle()
    const navigation = nav(shell.container)
    for (const name of ['Plugins', 'Automation', 'Alpha panel']) fire.click(getByRole(navigation, 'button', name))
    await settle()
    expect(shell.trackEntryClick.mock.calls).toEqual([
      [{ menu_name: 'plugin', position: 'sidebar' }],
      [{ menu_name: 'cron', position: 'sidebar' }],
    ])
    expect(shell.selectPanel.mock.calls).toEqual([[PLUGINS], [SCHEDULES], [ALPHA]])
    expect(shell.trackEntryClick.mock.invocationCallOrder[0]).toBeLessThan(shell.selectPanel.mock.invocationCallOrder[0]!)

    shell.entryActions.set(true)
    await settle()
    const more = getByRole(navigation, 'button', 'More')
    const before = shell.trackEntryClick.mock.calls.length
    fire.click(more)
    await settle()
    fire.click(more)
    await settle()
    expect(shell.trackEntryClick.mock.calls.slice(before)).toEqual([
      [{ menu_name: 'more', position: 'sidebar' }],
      [{ menu_name: 'more', position: 'sidebar' }],
    ])
    await shell.dispose()
  })

  it('reports official panels opened from the More menu at the sidebar_more position', async () => {
    const shell = await bench()
    shell.panels.set([
      { id: SCHEDULES, order: 5, label: 'Automation' },
      { id: ALPHA, order: 20, label: 'Alpha panel' },
      { id: PLUGINS, order: 0, label: 'Plugins' },
    ])
    shell.entryActions.set(true)
    await settle()
    const navigation = nav(shell.container)
    fire.click(getByRole(navigation, 'button', 'More'))
    await settle()
    const menu = getByRole(shell.container, 'menu')
    fire.click(getByRole(menu, 'menuitem', 'Open Automation'))
    fire.click(getByRole(menu, 'menuitem', 'Open Alpha panel'))
    fire.click(getByRole(menu, 'menuitem', 'Open Plugins'))
    await settle()
    expect(shell.trackEntryClick.mock.calls).toEqual([
      [{ menu_name: 'more', position: 'sidebar' }],
      [{ menu_name: 'cron', position: 'sidebar_more' }],
      [{ menu_name: 'plugin', position: 'sidebar_more' }],
    ])
    expect(shell.selectPanel.mock.calls).toEqual([[SCHEDULES], [ALPHA], [PLUGINS]])
    await shell.dispose()
  })
})

describe('sidebar panel trailing content', () => {
  it('shows a panel registration in its own row only and follows the selection', async () => {
    const shell = await bench()
    shell.trailing.add(ALPHA)
    shell.panels.set([{ id: ALPHA, order: 0, label: 'Alpha panel' }, { id: BETA, order: 1, label: 'Beta panel' }])
    await settle()
    const alpha = getByRole(shell.container, 'button', 'Alpha panel')
    const beta = getByRole(shell.container, 'button', 'Beta panel')
    const count = alpha.querySelector<HTMLElement>('[data-testid="count"]')!
    expect(count.textContent).toBe('66 waiting')
    expect(count.dataset).toMatchObject({ wide: 'true', active: 'false' })
    expect(beta.querySelector('[data-testid="count"]')).toBeNull()
    expect(shell.container.querySelectorAll('[data-testid="count"]')).toHaveLength(1)
    fire.click(alpha)
    await settle()
    await waitFor(() => { expect(getByRole(shell.container, 'button', 'Alpha panel').querySelector<HTMLElement>('[data-testid="count"]')!.dataset.active).toBe('true') })
    await shell.dispose()
  })

  it('tells the collapsed rail it is not wide', async () => {
    const shell = await bench({ collapsed: true })
    shell.trailing.add(BETA)
    shell.panels.set([{ id: BETA, order: 0, label: 'Beta panel' }])
    await settle()
    await waitFor(() => { expect(getByRole(shell.container, 'button', 'Beta panel').querySelector<HTMLElement>('[data-testid="count"]')!.dataset.wide).toBe('false') })
    await shell.dispose()
  })

  it('removes the content when its registration goes away', async () => {
    const shell = await bench()
    shell.trailing.add(ALPHA)
    shell.panels.set([{ id: ALPHA, order: 0, label: 'Alpha panel' }])
    await settle()
    expect(shell.container.querySelector('[data-testid="count"]')).not.toBeNull()
    shell.trailing.delete(ALPHA)
    shell.panels.set([{ id: ALPHA, order: 1, label: 'Alpha panel' }])
    await settle()
    expect(shell.container.querySelector('[data-testid="count"]')).toBeNull()
    getByRole(shell.container, 'button', 'Alpha panel')
    await shell.dispose()
  })
})
