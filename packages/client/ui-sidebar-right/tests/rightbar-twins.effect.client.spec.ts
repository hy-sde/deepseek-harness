// @vitest-environment jsdom
/**
 * Behavior specs for the M6 Rightbar twins: the six Effect components in
 * `src/client/effect/` must produce the same DOM shapes as the React twins
 * — hidden/active session wrappers, panel chrome attributes and state
 * callbacks, the expand gate, the tab context-menu hand-off, and the guide
 * body's chain render plus shipped entry cells.
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import css from '../src/client/shell/SidebarRight.module.css'
import guideCss from '../src/client/tabs/guide/GuideBody.module.css'
import { ExpandButtonEffect } from '../src/client/effect/expand-button.component.ts'
import { GuideBodyEffect } from '../src/client/effect/guide-body.component.ts'
import { GuideTitleEffect } from '../src/client/effect/guide-title.component.ts'
import { RightbarRootEffect } from '../src/client/effect/rightbar-root.component.ts'
import { RightbarSeatEffect } from '../src/client/effect/rightbar-seat.component.ts'
import { TabMenuContentEffect } from '../src/client/effect/tab-menu-content.component.ts'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SidebarSessionViewSnapshot } from '../src/client/session-views.ts'

afterEach(cleanup)

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: { component: unknown; options: Record<string, never> } = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, sources: {}, keyedSources: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

async function mountEffect(container: HTMLElement, component: unknown, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(component, props))
  const mount = renderer.mount('ui-sidebar-right.effect.twins', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 20))
  document.body.replaceChildren()
})

const view = (sessionId: string, selected: boolean): SidebarSessionViewSnapshot => ({
  sessionId: sessionId as SessionId,
  reference: { sessionId } as SidebarSessionViewSnapshot['reference'],
  selected,
  retainTab: () => () => { },
})

const rootLabels = {
  expand: 'Open panel',
  expandAria: 'Open the right panel',
  exitFullscreen: 'Exit full width',
  toFullscreen: 'Take full width',
  collapse: 'Collapse panel',
  collapseAria: 'Collapse the right panel',
  more: 'More entries',
}

describe('RightbarRootEffect', () => {
  it('wraps each view in a session element and hides unselected ones', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const sessionProvider = vi.fn((_reference: unknown, content: unknown) => content)
    const renderSession = vi.fn(() => 'session-seat')
    const mount = await mountEffect(container, RightbarRootEffect, {
      views: [view('s1', true), view('s2', false)],
      visible: true,
      mountView: vi.fn(() => () => { }),
      sessionProvider,
      renderSession,
      width: 380,
      viewportWidth: 1440,
      canShow: true,
    })
    const root = container.firstElementChild as HTMLElement
    const sessions = [...root.querySelectorAll<HTMLElement>(`.${css.session}`)]
    expect(sessions).toHaveLength(2)
    const [first, second] = sessions as [HTMLElement, HTMLElement]
    expect(first.getAttribute('data-sidebar-right-session')).toBe('s1')
    expect(first.getAttribute('hidden')).toBeNull()
    expect(second.getAttribute('data-sidebar-right-session')).toBe('s2')
    expect(second.getAttribute('hidden')).toBe('hidden')
    expect(first.textContent).toBe('session-seat')
    expect(renderSession).toHaveBeenCalledWith(
      expect.objectContaining({ width: 380, viewportWidth: 1440, canShow: true, active: true }),
    )
    expect(mount).toBeDefined()
  })

  it('retains a mounted view and disposes it when the view leaves', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const disposer = vi.fn()
    const mountView = vi.fn(() => disposer)
    const mount = await mountEffect(container, RightbarRootEffect, {
      views: [view('s1', true)],
      visible: true,
      mountView,
      sessionProvider: (_reference: unknown, content: unknown) => content,
      renderSession: () => 'session-seat',
      width: 380,
      viewportWidth: 1440,
      canShow: true,
    })
    expect(mountView).toHaveBeenCalledTimes(1)
    mount.setProps({
      views: [],
      visible: true,
      mountView,
      sessionProvider: (_reference: unknown, content: unknown) => content,
      renderSession: () => 'session-seat',
      width: 380,
      viewportWidth: 1440,
      canShow: true,
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelectorAll(`.${css.session}`)).toHaveLength(0)
    expect(disposer).toHaveBeenCalledTimes(1)
  })
  it('forwards the retainTab face through the seat props', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const retainTab = () => () => { }
    await mountEffect(container, RightbarRootEffect, {
      views: [{ ...view('s1', true), retainTab }],
      visible: true,
      mountView: vi.fn(() => () => { }),
      sessionProvider: (_reference: unknown, content: unknown) => content,
      renderSession: (props: { readonly retainTab: unknown }) => {
        expect(props.retainTab).toBe(retainTab)
        return 'session-seat'
      },
      width: 380,
      viewportWidth: 1440,
      canShow: true,
    })
  })
})

describe('RightbarSeatEffect', () => {
  const seatProps = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    sessionId: 's1',
    width: 380,
    expanded: true,
    autoFullscreen: false,
    floatsCount: 0,
    fullscreen: false,
    active: true,
    setExpanded: vi.fn(),
    toggleExpanded: vi.fn(),
    toggleFullscreen: vi.fn(),
    syncPresentation: vi.fn(),
    renderDockLayout: () => 'dock-layout',
    labels: rootLabels,
    shortcuts: {},
    ...overrides,
  })

  it('renders the panel with chrome attributes and the dock seat', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const syncPresentation = vi.fn()
    await mountEffect(container, RightbarSeatEffect, seatProps({ syncPresentation }))
    const panel = container.querySelector(`.${css.panel}`) as HTMLElement
    expect(panel.getAttribute('data-sidebar-right-session')).toBe('s1')
    expect(panel.getAttribute('data-sidebar-right-panel')).toBe('push')
    expect(panel.getAttribute('data-sidebar-right-open')).toBe('')
    expect(panel.style.getPropertyValue('--dsh-sidebar-right-panel-width')).toBe('380px')
    expect(panel.querySelector(`.${css.panelBody}`)?.textContent).toBe('dock-layout')
    expect(syncPresentation).toHaveBeenCalledWith({ shown: true, track: true, fullscreen: false })
  })

  it('switches chrome to fullscreen mode from the props', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const toggleFullscreen = vi.fn()
    await mountEffect(container, RightbarSeatEffect, seatProps({ fullscreen: true, toggleFullscreen }))
    const panel = container.querySelector(`.${css.panel}`) as HTMLElement
    expect(panel.getAttribute('data-sidebar-right-panel')).toBe('fullscreen')
    expect(panel.style.getPropertyValue('--dsh-sidebar-right-panel-width')).toBe('calc(100vw + 1px)')
    const mode = panel.querySelector('[data-sidebar-right-mode]') as HTMLButtonElement
    expect(mode.getAttribute('aria-label')).toBe(rootLabels.exitFullscreen)
    mode.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(toggleFullscreen).toHaveBeenCalledTimes(1)
    const syncPresentation = container.querySelector(`.${css.panel}`)
    expect(syncPresentation).toBeDefined()
  })

  it('collapse button closes the panel through the toggle callback', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const toggleExpanded = vi.fn()
    await mountEffect(container, RightbarSeatEffect, seatProps({ toggleExpanded }))
    const toggle = container.querySelector('[data-sidebar-right-toggle]') as HTMLButtonElement
    expect(toggle.getAttribute('aria-label')).toBe(rootLabels.collapseAria)
    toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(toggleExpanded).toHaveBeenCalledTimes(1)
  })

  it('drops the frame track while auto fullscreen is on', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const syncPresentation = vi.fn()
    await mountEffect(container, RightbarSeatEffect, seatProps({ autoFullscreen: true, fullscreen: true, syncPresentation }))
    expect(syncPresentation).toHaveBeenCalledWith({ shown: true, track: false, fullscreen: true })
    const panel = container.querySelector(`.${css.panel}`) as HTMLElement
    expect(panel.getAttribute('data-sidebar-right-panel')).toBe('fullscreen')
  })

  it('marks a collapsed panel hidden when no float covers the frame', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, RightbarSeatEffect, seatProps({ expanded: false }))
    const panel = container.querySelector(`.${css.panel}`) as HTMLElement
    expect(panel.getAttribute('data-sidebar-right-open')).toBeNull()
    expect(panel.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('ExpandButtonEffect', () => {
  it('renders the expand button and opens the panel on click', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const setExpanded = vi.fn()
    await mountEffect(container, ExpandButtonEffect, {
      expanded: false,
      onMobile: false,
      setExpanded,
      labels: rootLabels,
      shortcut: { keys: ['Meta', 'J'], aria: 'Meta+J' },
    })
    const button = container.querySelector('[data-sidebar-right-expand]') as HTMLButtonElement
    expect(button.getAttribute('aria-label')).toBe(rootLabels.expandAria)
    expect(button.getAttribute('aria-keyshortcuts')).toBe('Meta+J')
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(setExpanded).toHaveBeenCalledWith(true)
  })

  it('disappears once the panel is expanded on desktop', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ExpandButtonEffect, {
      expanded: true,
      onMobile: false,
      setExpanded: vi.fn(),
      labels: rootLabels,
      shortcut: undefined,
    })
    expect(container.querySelector('[data-sidebar-right-expand]')).toBeNull()
  })
})

describe('TabMenuContentEffect', () => {
  it('hands the target tab to the menu-item renderer inside its session scope', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderItems = vi.fn(() => 'menu-items')
    await mountEffect(container, TabMenuContentEffect, {
      target: { kind: 'tab', value: { sessionId: 's1', tab: { id: 't1', kind: 'files' }, paneId: 'p1' } },
      views: [view('s1', true)],
      sessionProvider: (_reference: unknown, content: unknown) => content,
      renderItems,
      dismiss: vi.fn(),
    })
    expect(renderItems).toHaveBeenCalledWith(expect.objectContaining({ tab: { id: 't1', kind: 'files' } }))
    expect(container.firstElementChild?.textContent).toBe('menu-items')
  })

  it('renders nothing for a non-tab target or an unknown session', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, TabMenuContentEffect, {
      target: { kind: 'pane', value: { sessionId: 's1', paneId: 'p1' } },
      views: [view('s1', true)],
      sessionProvider: () => 'never',
      renderItems: () => 'never',
      dismiss: vi.fn(),
    })
    expect(container.firstElementChild?.textContent).toBe('')
  })
})

describe('GuideTitleEffect', () => {
  it('renders the compass glyph before the title text', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, GuideTitleEffect, { title: 'Start here', hookContext: undefined })
    const title = container.firstElementChild as HTMLElement
    expect(title.tagName).toBe('SPAN')
    expect(title.querySelector(`.${guideCss.titleIcon}`)).not.toBeNull()
    expect(title.textContent).toContain('Start here')
  })
})

describe('GuideBodyEffect', () => {
  const entries = [
    { id: 'guide', kind: 'guide', title: () => 'Getting started' },
    { id: 'files', kind: 'files', title: () => 'Files' },
  ]
  const bodyProps = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    entries,
    unpinned: ['files:files'],
    setPinned: vi.fn(),
    shortcuts: new Map([['guide:guide', { keys: ['Meta', 'G'], aria: 'Meta+G' }]]),
    open: vi.fn(),
    renderChain: vi.fn(() => 'chain'),
    renderEntry: undefined,
    labels: rootLabels,
    hookContext: undefined,
    ...overrides,
  })

  it('delegates to the chain renderer with the full entry set', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderChain = vi.fn(() => 'chain')
    await mountEffect(container, GuideBodyEffect, bodyProps({ renderChain }))
    expect(renderChain).toHaveBeenCalledWith(
      expect.objectContaining({ entries, onOpen: undefined, onPinnedChange: undefined, onDismiss: undefined }),
    )
    expect(container.querySelector(`.${guideCss.guide}`)).not.toBeNull()
  })

  it('ships unhidden entry cells with shortcut hints and opens them', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const open = vi.fn()
    await mountEffect(container, GuideBodyEffect, bodyProps({ open, unpinned: [] }))
    const cells = [...container.querySelectorAll('[data-sidebar-right-guide-entry]')]
    expect(cells.map(cell => cell.getAttribute('data-sidebar-right-guide-entry'))).toEqual(['guide', 'files'])
    const guideCell = cells[0] as HTMLElement
    expect(guideCell.querySelector(`.${guideCss.entryTitle}`)?.textContent).toBe('Getting started')
    const keys = guideCell.querySelector(`.${guideCss.shortcutKeys}`)?.textContent ?? ''
    expect(keys).toContain('Meta')
    expect(keys).toContain('G')
    guideCell.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(open).toHaveBeenCalledWith('guide')
  })

  it('hides unpinned entries from the shipped list while the fixed entry stays', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, GuideBodyEffect, bodyProps({ unpinned: ['guide:guide'] }))
    const cells = [...container.querySelectorAll('[data-sidebar-right-guide-entry]')]
    expect(cells.map(cell => cell.getAttribute('data-sidebar-right-guide-entry'))).toEqual(['files'])
  })

  it('offers the more menu only when removable entries exist and pins through the chain', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const open = vi.fn()
    const setPinned = vi.fn()
    const renderChain = vi.fn((request: {
      onOpen?: (entryId: string) => void
      onPinnedChange?: (id: string, pinned: boolean) => void
    }) => {
      request.onPinnedChange?.('guide:guide', true)
      request.onOpen?.('guide:guide')
      return 'chain'
    })
    await mountEffect(container, GuideBodyEffect, bodyProps({ open, renderChain, setPinned }))
    const more = container.querySelector('[aria-haspopup=\'menu\']') as HTMLElement
    expect(more).not.toBeNull()
    expect(more.getAttribute('aria-label')).toBe(rootLabels.more)
    more.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(setPinned).toHaveBeenCalledWith('guide:guide', true)
    expect(open).toHaveBeenCalledWith('guide')
    expect(renderChain).toHaveBeenCalledTimes(2)
  })
})
