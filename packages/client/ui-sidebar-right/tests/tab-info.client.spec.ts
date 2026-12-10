// @vitest-environment jsdom
/** Native tab-information projection over committed surface and navigation sources. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { getPane, type PaneId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { createSidebarRightStore } from '../src/client/stores.ts'
import { TabDomain, type TabOccurrence } from '../src/client/tab-domain.ts'
import { guideTabInfoSource, projectTabInfo, tabInfoSource, type TabContext } from '../src/client/tab-info.ts'
import type { SidebarRightTabActions, SidebarRightTabNavigation } from '../src/client/contract/slots.ts'

const SESSION = 's-info' as SessionId
const ADDRESS = 'dsh-resource://file/session/s-info/a.txt'
const domains: TabDomain[] = []

afterEach(() => {
  for (const domain of domains.splice(0)) domain.dispose()
  vi.restoreAllMocks()
})

function harness() {
  const instance = createSidebarRightStore(() => ({ kind: 'guide', title: 'Start' })).create()
  const domain = new TabDomain({ openResourceIn: vi.fn(), openTabIn: vi.fn(), closeIn: vi.fn() }, vi.fn())
  domains.push(domain)
  const surface = createSnapshotStore(undefined as import('../src/client/stores.ts').SurfaceState | undefined)
  const navigation = createSnapshotStore<SidebarRightTabNavigation | undefined>(undefined)
  const actions = { openResource: vi.fn(), openTab: vi.fn(), close: vi.fn(), bindCommands: vi.fn() } as unknown as SidebarRightTabActions
  const sync = (): void => {
    const committed = instance.getSnapshot().bySession[SESSION]?.layout
    if (committed === undefined) throw new Error('expected the layout to commit')
    domain.sync(SESSION, committed)
    surface.set(instance.getSnapshot().bySession[SESSION])
  }
  const open = (address = ADDRESS): TabId => {
    let opened: TabId | undefined
    instance.actions.openContent(SESSION, { kind: 'text', contentId: address, title: 'a' }, (tabId) => {
      opened = tabId
      domain.navigate(SESSION, tabId, { address, params: undefined })
    })
    if (opened === undefined) throw new Error('expected the tab to open')
    navigation.set(domain.occurrence(SESSION, { id: opened }).navigation.getSnapshot())
    sync()
    return opened
  }
  const context = (tabId: TabId, overrides: Partial<TabContext> = {}): TabContext => {
    const occurrence: TabOccurrence = domain.occurrence(SESSION, { id: tabId })
    return {
      tabId, title: false, fullscreen: false, active: true, signal: occurrence.signal,
      actions, shortcuts: [], surface, navigation, ...overrides,
    }
  }
  return { instance, domain, surface, navigation, actions, sync, open, context }
}

describe('projectTabInfo', () => {
  it('projects a committed tab and never before both sources resolve', () => {
    const h = harness()
    const tabId = h.open()
    expect(projectTabInfo(h.context(tabId))?.tab).toMatchObject({ id: tabId, contentId: ADDRESS, visible: true })
    expect(projectTabInfo(h.context(tabId))?.tab.navigation.revision).toBe(1)
    expect(projectTabInfo(h.context(tabId, { surface: createSnapshotStore(undefined) }))).toBeUndefined()
    expect(projectTabInfo(h.context(tabId, { navigation: createSnapshotStore(undefined) }))).toBeUndefined()
  })

  it('reports pane placement, expansion, and the refresh shortcut', () => {
    const h = harness()
    const tabId = h.open()
    const context = h.context(tabId)
    const layout = h.instance.getSnapshot().bySession[SESSION]!.layout
    const pane = getPane(layout, Object.keys(layout.nodes).find((id: string) => (layout.nodes as Readonly<Record<string, { readonly kind?: string }>>)[id]?.kind === 'pane') as PaneId)
    expect(projectTabInfo(context)?.panel).toEqual({ id: pane.id, isFloating: false })
    h.instance.actions.setExpanded(SESSION, false)
    h.sync()
    expect(projectTabInfo(context)?.sidebar.expanded).toBe(false)
    expect(projectTabInfo(context)?.tab.visible).toBe(false)
    const shortcut = { id: 'page.refresh' as never, label: 'Refresh', aliases: [], binding: null, modified: false, conflicts: [], issue: null, keys: ['R'], aria: 'R' }
    expect(projectTabInfo(h.context(tabId, { shortcuts: [shortcut] }))?.tab.refreshShortcut?.keys).toEqual(['R'])
  })

  it('hides a tab the seat does not show and shows a title seat of an expanded panel', () => {
    const h = harness()
    const tabId = h.open()
    expect(projectTabInfo(h.context(tabId, { active: false }))?.tab.visible).toBe(false)
    expect(projectTabInfo(h.context(tabId, { title: true, active: false }))?.tab.visible).toBe(false)
    expect(projectTabInfo(h.context(tabId, { title: true }))?.tab.visible).toBe(true)
  })
})

describe('tabInfoSource', () => {
  it('keeps one identity per context and follows both sources', () => {
    const h = harness()
    const tabId = h.open()
    const context = h.context(tabId)
    const source = tabInfoSource({ sessionId: SESSION }, context)
    expect(tabInfoSource({ sessionId: SESSION }, context)).toBe(source)
    const listener = vi.fn()
    const release = source.subscribe(listener)
    h.surface.set({ ...h.surface.getSnapshot()! })
    expect(listener).toHaveBeenCalled()
    release()
    const before = listener.mock.calls.length
    h.navigation.set({ address: ADDRESS, params: undefined, revision: 2 })
    expect(listener.mock.calls.length).toBe(before)
  })

  it('serves guide children the enclosing tab information', () => {
    const h = harness()
    const tabId = h.open()
    const info = projectTabInfo(h.context(tabId))
    const source = guideTabInfoSource(undefined, info)
    expect(source.getSnapshot()).toBe(info)
    expect(source.subscribe(() => {})).toBeTypeOf('function')
  })
})
