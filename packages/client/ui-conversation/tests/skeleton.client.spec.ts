// @vitest-environment jsdom
/** Conversation skeleton: resident frame, phase derivation, header chrome, and Session body seats. */
import './composer-dom.ts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionListState, SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { EMPTY_CONVERSATION_SNAPSHOT, type ConversationSnapshot } from '../src/client/contract/snapshot.ts'
import { createConversationStore } from '../src/client/stores.ts'
import { en } from '../src/client/locales.ts'
import { ConversationHeader } from '../src/client/skeleton/ConversationHeader.ts'
import { ConversationMainPanel } from '../src/client/skeleton/ConversationMainPanel.ts'
import { ConversationSession, ConversationSessionHeader } from '../src/client/skeleton/ConversationSession.ts'
import css from '../src/client/skeleton/ConversationRoot.module.css'
import { Html } from '@effect/ui/html'
import { mountComponent, settle, type MountHandle } from './native.ts'

const t = makeTranslate(en)
const SID = 's1' as SessionId
const mounts: MountHandle[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

function session(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    sessionId: SID, running: false, removed: false, openState: 'open', openError: null,
    hasMore: false, loadingOlder: false, historyLoadStatus: 'idle', historyWasPartial: false,
    promptError: null, blank: false, subagent: null, pendingSubmissions: [],
    lastAgentError: null, promptAttempted: false, awaitingFirstTurn: false,
    ...overrides,
  }
}

function sessions(byId: Record<string, { displayTitle: string; origin?: 'main' | 'subagent'; parentId?: SessionId; cwd?: string }> = {}): SessionListState {
  const ids = Object.keys(byId) as SessionId[]
  return {
    ids,
    byId: Object.fromEntries(Object.entries(byId).map(([id, summary]) => [id, {
      id, ...summary, origin: summary.origin ?? 'main', running: false,
    }])) as never,
    phase: 'ready',
    projectionsBySession: {},
  }
}

const renderSlot = (h: Html.H<never>, key: string, _owner?: unknown, opts?: { fallback?: unknown }) =>
  opts?.fallback ?? h.span.attr('data-slot', key)
const renderFactorySlot = (h: Html.H<never>, name: string) => h.span.attr('data-factory', name)
const contextMenuPart = () => (builder: unknown) => builder

async function mount(component: unknown, props: Record<string, unknown>) {
  const mounted = await mountComponent(component as never, props)
  mounts.push(mounted)
  return mounted
}

describe('Conversation skeleton', () => {
  it('derives settling, hero, and active phases in the resident main panel', async () => {
    const conversation = createSnapshotStore<ConversationSnapshot>(EMPTY_CONVERSATION_SNAPSHOT)
    const sessionStore = createSnapshotStore<SessionSnapshot | undefined>(undefined)
    const list = createSnapshotStore(sessions())
    const factory = vi.fn((h: Html.H<never>) => h.span.attr('data-content', ''))
    const root = await mount(ConversationMainPanel, {
      sessionId: SID,
      sources: { session: sessionStore, conversation, sessions: list },
      renderSlot,
      renderFactorySlot: factory,
      openWorkspace: vi.fn(),
      store: undefined,
      actions: {},
    })
    expect(root.container.querySelector(`.${css.root}`)!.getAttribute('data-phase')).toBe('active')
    // Settling needs a blank Session still loading: an unloaded id cannot be told from a blank one.
    sessionStore.set(session({ openState: 'loading', blank: true }))
    await settle()
    expect(root.container.querySelector(`.${css.root}`)!.getAttribute('data-phase')).toBe('settling')
    sessionStore.set(session())
    sessionStore.set(session({ blank: true }))
    await settle()
    expect(root.container.querySelector(`.${css.root}`)!.getAttribute('data-phase')).toBe('hero')
  })

  it('renders the header leading seat and the blank/active variants', async () => {
    const sessionStore = createSnapshotStore<SessionSnapshot | undefined>(undefined)
    const conversationStore = createSnapshotStore<ConversationSnapshot>(EMPTY_CONVERSATION_SNAPSHOT)
    const header = await mount(ConversationHeader, {
      sessionId: undefined,
      sources: { session: sessionStore, conversation: conversationStore,
        sessions: createSnapshotStore(sessions()) },
      renderSlot,
      renderFactorySlot,
      t,
    })
    const element = header.container.querySelector('header')!
    expect(element.classList.contains(css.headerBlank!)).toBe(true)
    expect(element.querySelector('[data-conversation-header-leading]')).not.toBeNull()
    expect(element.querySelector(`.${css.titleRow}`)).not.toBeNull()
    sessionStore.set(session())
    await settle()
    expect(header.container.querySelector('header')!.classList.contains(css.headerBlank!)).toBe(false)
  })

  it('renders the Session header breadcrumbs, tabs, and active tab', async () => {
    const store = createConversationStore()
    store.create('test')
    const instance = store.create('test2')
    instance.actions.setView('trail')
    const pinned = createSnapshotStore<readonly string[]>([])
    const actions = createSnapshotStore(false)
    const tabs = createSnapshotStore([
      { id: 'chat', label: 'Chat' },
      { id: 'trail', label: 'Trail' },
    ])
    const sessionStore = createSnapshotStore(session())
    const list = createSnapshotStore(sessions({ [SID]: { displayTitle: 'Parent session' } }))
    const header = await mount(ConversationSessionHeader, {
      sessionId: SID,
      hideChrome: false,
      store: instance.store,
      actions: instance.actions,
      sources: {
        session: sessionStore,
        sessions: list,
        conversationViews: tabs,
        entryPins: pinned,
        entryActions: actions,
      },
      keyedSources: {},
      renderSlot,
      renderFactorySlot,
      contextMenuPart,
      t,
      setPinned: vi.fn(),
      open: vi.fn(),
      selectView: instance.actions.setView,
    })
    expect(header.container.querySelector(`.${css.crumbCurrent}`)!.textContent).toBe('Parent session')
    const rendered = [...header.container.querySelectorAll('[data-conversation-tabs] [role="tab"]')]
    expect(rendered.map(node => node.textContent)).toEqual(['Chat', 'Trail'])
    expect(rendered[1]!.getAttribute('aria-selected')).toBe('true')
    ;(rendered[0] as HTMLElement).click()
    await settle()
    expect(header.container.querySelectorAll('[role="tab"]')[0]!.getAttribute('aria-selected')).toBe('true')
  })

  it('measures the full View row and folds tabs only after its width arrives', async () => {
    class RowObserver {
      static readonly observed: RowObserver[] = []
      target: Element | null = null
      constructor(private readonly callback: ResizeObserverCallback) { RowObserver.observed.push(this) }
      observe(target: Element): void { this.target = target }
      unobserve(): void {}
      disconnect(): void {}
      emit(width: number): void {
        this.callback([{
          target: this.target,
          borderBoxSize: [{ inlineSize: width, blockSize: 0 }],
        } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver)
      }
    }
    vi.stubGlobal('ResizeObserver', RowObserver)
    const instance = createConversationStore().create('wide')
    instance.actions.setView('trajectory')
    const header = await mount(ConversationSessionHeader, {
      sessionId: SID,
      hideChrome: false,
      store: instance.store,
      actions: instance.actions,
      sources: {
        session: createSnapshotStore(session()),
        sessions: createSnapshotStore(sessions({ [SID]: { displayTitle: 'Parent session' } })),
        conversationViews: createSnapshotStore([
          { id: 'chat', label: 'Chat' },
          { id: 'trajectory', label: 'Trajectory' },
        ]),
        entryPins: createSnapshotStore<readonly string[]>([]),
        entryActions: createSnapshotStore(true),
      },
      keyedSources: {},
      renderSlot,
      renderFactorySlot,
      contextMenuPart,
      t,
      setPinned: vi.fn(),
      open: vi.fn(),
      selectView: instance.actions.setView,
    })
    const tabs = (): (string | null)[] => [...header.container.querySelectorAll('[data-conversation-tabs] [role="tab"]')]
      .map(node => node.textContent)
    // The first paint is already complete when every preferred View fits.
    expect(tabs()).toEqual(['Chat', 'Trajectory'])
    const row = RowObserver.observed.find(observer => observer.target?.classList.contains(css.tabs!))
    expect(row).toBeDefined()
    expect(RowObserver.observed.some(observer => observer.target?.classList.contains(css.viewTabs!))).toBe(false)
    row!.emit(800)
    await settle()
    expect(tabs()).toEqual(['Chat', 'Trajectory'])
    row!.emit(100)
    await settle()
    expect(tabs()).toEqual(['Chat'])
  })

  it('suppresses chrome in the blank Session header', async () => {
    const instance = createConversationStore().create('blank')
    const header = await mount(ConversationSessionHeader, {
      sessionId: SID,
      hideChrome: true,
      store: instance.store,
      actions: instance.actions,
      sources: {
        session: createSnapshotStore(session()),
        sessions: createSnapshotStore(sessions()),
        conversationViews: createSnapshotStore([]),
        entryPins: createSnapshotStore<readonly string[]>([]),
        entryActions: createSnapshotStore(false),
      },
      keyedSources: {},
      renderSlot,
      renderFactorySlot,
      contextMenuPart,
      t,
      setPinned: vi.fn(),
      open: vi.fn(),
      selectView: vi.fn(),
    })
    expect(header.container.querySelector(`.${css.titleCluster}`)).toBeNull()
    expect(header.container.querySelector('[data-conversation-tabs]')).toBeNull()
    expect(header.container.querySelector('[data-conversation-header-corner]')).not.toBeNull()
  })

  it('renders no view area for a blank Session and renders the selected View otherwise', async () => {
    const instance = createConversationStore().create('session')
    const sessionStore = createSnapshotStore(session({ blank: true }))
    const conversationStore = createSnapshotStore<ConversationSnapshot>(EMPTY_CONVERSATION_SNAPSHOT)
    const viewSlots: Array<string | undefined> = []
    const props = {
      sessionId: SID,
      sources: {
        session: sessionStore,
        conversation: conversationStore,
        conversationViews: createSnapshotStore([{ id: 'chat', label: 'Chat' }]),
        inspectCall: createSnapshotStore(undefined),
      },
      keyedSources: {},
      store: instance.store,
      actions: instance.actions,
      inputActions: { persistDraft: vi.fn() },
      bindDraftPersistence: vi.fn(() => () => {}),
      openView: vi.fn(),
      renderSlot: (h: Html.H<never>, _key: string, _owner: unknown, opts?: { only?: string; fallback?: unknown }) => {
        viewSlots.push(opts?.only)
        return opts?.fallback ?? h.span.attr('data-view', opts?.only ?? '')
      },
      renderFactorySlot,
    }
    const blank = await mount(ConversationSession, props)
    expect(blank.container.querySelector(`.${css.viewArea}`)).toBeNull()
    expect(props.bindDraftPersistence).toHaveBeenCalledOnce()
    sessionStore.set(session())
    await settle()
    expect(blank.container.querySelector(`.${css.viewArea}`)).not.toBeNull()
    expect(viewSlots).toContain('chat')
  })
})
