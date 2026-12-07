// @vitest-environment jsdom
/** Native Workspace browser: grouping modes, expansion, selection, archive filter. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId, WorkspaceSnapshot, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import { allowAllAccess, makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { en } from '../src/client/locales.ts'
import { createWorkspaceViewStore } from '../src/client/stores.ts'
import { WorkspaceBrowser } from '../src/client/rows/WorkspaceBrowser.ts'

const t = makeTranslate(en, commonEn) as never
const sid = (id: string) => brandString<SessionId>(id)
const wid = (id: string) => brandString<WorkspaceId>(id)

beforeEach(() => { localStorage.clear(); Element.prototype.scrollIntoView = vi.fn() })
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks() })

const summary = (id: string, updatedAt: number, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  id: sid(id), displayTitle: id, running: false, blank: false, updatedAt, retainedBy: {}, ...extra,
})

const sessionState = (items: readonly SessionSummary[], main?: string): SessionListState => ({
  ids: items.map(item => item.id),
  byId: Object.fromEntries(items.map(item => [item.id, main === item.id
    ? { ...item, retainedBy: { mainView: 1 } }
    : item])),
  phase: 'ready', projectionsBySession: {},
})

const workspace = (id: string, sessionIds: string[], title = id): WorkspaceView => ({
  workspaceId: wid(id), path: `/projects/${id}`, title, sessionIds: sessionIds.map(sid),
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})

const workspaceState = (items: readonly WorkspaceView[], archived: readonly SessionId[] = [],
  pinned: readonly SessionId[] = []): WorkspaceSnapshot => ({
  items, archivedSessionIds: archived, pinnedSessionIds: pinned, state: 'idle', phase: 'ready', error: null,
})

function fixture(overrides: {
  sessions?: readonly SessionSummary[]
  workspaces?: readonly WorkspaceView[]
  archived?: readonly SessionId[]
  open?: (id: SessionId) => void
} = {}) {
  const instance = createWorkspaceViewStore().create()
  const request = createSnapshotStore(null)
  const controls = {
    search: vi.fn(), add: vi.fn(), closeAdd: vi.fn(), directoryBusy: vi.fn(),
    state: { getSnapshot: () => ({ request: null }), subscribe: () => () => {} },
  }
  const props = {
    ...allowAllAccess,
    t,
    store: instance,
    actions: instance.actions,
    renderSlot: () => null,
    renderFactorySlot: () => null,
    sources: {
      workspaces: Atom.make(workspaceState(overrides.workspaces ?? [workspace('alpha', ['one']), workspace('beta', ['two'])] , overrides.archived)),
      sessions: Atom.make(sessionState(overrides.sessions ?? [summary('one', 2), summary('two', 1)])),
      sessionStatus: Atom.make(new Map()),
      panelInfo: Atom.make({ activePanelId: null }),
      hostInfo: Atom.make({ home: undefined, isLoopback: true }),
      shortcuts: Atom.make([]),
      workspaceShortcuts: Atom.make(controls.state) as never,
      directoryFlow: Atom.make(true),
      workspaceActionRequest: Atom.make(null),
      contextMenuTarget: Atom.make(null),
    },
    keyedSources: {
      sessionAccess: () => Atom.make(true),
      workspaceAccess: () => Atom.make(true),
    },
    settleWorkspaceAction: () => { request.set(null) },
    requestSearch: controls.search,
    requestAddWorkspace: controls.add,
    closeAddWorkspace: controls.closeAdd,
    setDirectoryBusy: controls.directoryBusy,
    startSession: vi.fn(),
    open: overrides.open ?? vi.fn(),
    searchSessions: vi.fn(async () => ({ items: [], hasMore: false })),
    searchResultLimit: 20,
    requestSessionRename: vi.fn(),
    notifyArchivedNotOpenable: vi.fn(),
    renameWorkspace: vi.fn(async () => {}),
    deleteWorkspace: vi.fn(async () => {}),
    insertWorkspaceBefore: vi.fn(async () => {}),
    unarchiveSession: vi.fn(async () => {}),
    createWorkspace: vi.fn(async () => workspace('created', [])),
    wide: true,
    expandSidebar: vi.fn(),
    sectionScroller: { bindScrollerRef: vi.fn() },
  }
  return { props, instance, controls }
}

async function mountBrowser(overrides: Parameters<typeof fixture>[0] = {}) {
  const value = fixture(overrides)
  const mount = await mountComponent(WorkspaceBrowser as never, value.props as never)
  await settle()
  return { ...value, mount }
}

const row = (container: HTMLElement, id: string) => container.querySelector<HTMLElement>(`[data-row-key="session:${id}"]`)

describe('WorkspaceBrowser', () => {
  it('renders grouped Workspace headers with Sessions folded until expanded', async () => {
    const { mount } = await mountBrowser()
    expect(mount.container.querySelector('[data-row-key="workspace:alpha"]')).not.toBeNull()
    expect(mount.container.querySelector('[data-row-key="workspace:beta"]')).not.toBeNull()
    expect(row(mount.container, 'one')).toBeNull()
    mount.container.querySelector<HTMLElement>('[data-row-key="workspace:alpha"]')!.click()
    await settle()
    expect(row(mount.container, 'one')).not.toBeNull()
    expect(row(mount.container, 'two')).toBeNull()
    await mount.dispose()
  })

  it('opens a Session row', async () => {
    const open = vi.fn()
    const { mount } = await mountBrowser({ open })
    mount.container.querySelector<HTMLElement>('[data-row-key="workspace:alpha"]')!.click()
    await settle()
    row(mount.container, 'one')!.click()
    await settle()
    expect(open).toHaveBeenCalledWith(sid('one'))
    await mount.dispose()
  })

  it('switches to the flat list from the view store', async () => {
    const { mount, instance } = await mountBrowser()
    instance.actions.setGroupBy('flat')
    await settle()
    expect(mount.container.querySelector('[data-row-key="workspace:alpha"]')).toBeNull()
    expect(row(mount.container, 'one')).not.toBeNull()
    await mount.dispose()
  })

  it('collapses and expands a Workspace group from its header', async () => {
    const { mount } = await mountBrowser()
    mount.container.querySelector<HTMLElement>('[data-row-key="workspace:alpha"]')!.click()
    await settle()
    expect(row(mount.container, 'one')).not.toBeNull()
    mount.container.querySelector<HTMLElement>('[data-row-key="workspace:alpha"]')!.click()
    await settle()
    expect(row(mount.container, 'one')).toBeNull()
    await mount.dispose()
  })

  it('hides archived Sessions by default and reveals them through the filter action', async () => {
    const archived = [sid('one')]
    const { mount, instance } = await mountBrowser({ archived })
    mount.container.querySelector<HTMLElement>('[data-row-key="workspace:alpha"]')!.click()
    await settle()
    expect(row(mount.container, 'one')).toBeNull()
    instance.actions.setArchivedFilter('show')
    await settle()
    expect(row(mount.container, 'one')).not.toBeNull()
    await mount.dispose()
  })

  it('nests a Session without a Workspace under the ungrouped bucket', async () => {
    const { mount } = await mountBrowser({
      workspaces: [workspace('alpha', [])],
      sessions: [summary('loose', 1)],
    })
    expect(mount.container.textContent).toContain('Ungrouped')
    mount.container.querySelector<HTMLElement>('[data-row-key="workspace:"]')!.click()
    await settle()
    expect(row(mount.container, 'loose')).not.toBeNull()
    await mount.dispose()
  })

  it('shows the New Session action only when a Workspace allows creation', async () => {
    const { mount } = await mountBrowser({ workspaces: [workspace('alpha', [])], sessions: [] })
    const header = mount.container.querySelector('[data-row-key="workspace:alpha"]')!
    expect(header.querySelector('button[aria-label]')).not.toBeNull()
    await mount.dispose()
  })
})
