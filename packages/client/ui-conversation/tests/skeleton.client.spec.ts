// @vitest-environment jsdom
/** Conversation skeleton: resident frame, phase derivation, header chrome, and Session body seats. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SessionListState, SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { EMPTY_CONVERSATION_SNAPSHOT, type ConversationSnapshot } from '../src/client/contract/snapshot.ts'
import { createConversationStore } from '../src/client/stores.ts'
import { en } from '../src/client/locales.ts'
import { ConversationHeader } from '../src/client/skeleton/ConversationHeader.ts'
import { ConversationMainPanel } from '../src/client/skeleton/ConversationMainPanel.ts'
import { ConversationSession, ConversationSessionHeader } from '../src/client/skeleton/ConversationSession.ts'
import css from '../src/client/skeleton/ConversationRoot.module.css'
import { mountNative, settle, type NativeMount } from './native-harness.ts'

const t = makeTranslate(en)
const SID = 's1' as SessionId
const mounts: NativeMount[] = []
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
  const ids = Object.keys(byId)
  return {
    ids,
    byId: Object.fromEntries(Object.entries(byId).map(([id, summary]) => [id, {
      id, ...summary, origin: summary.origin ?? 'main', running: false,
    }])) as never,
    phase: 'ready',
    projectionsBySession: {},
  } as SessionListState
}

const renderSlot = (h: never, key: string, _owner?: unknown, opts?: { fallback?: unknown }) =>
  opts?.fallback ?? h.span.attr('data-slot', key)
const renderFactorySlot = (h: never, name: string) => h.span.attr('data-factory', name)
const contextMenuPart = () => (builder: unknown) => builder

async function mount(component: unknown, props: Record<string, unknown>) {
  const mounted = await mountNative(component, props)
  mounts.push(mounted)
  return mounted
}

describe('Conversation skeleton', () => {
  it('derives settling, hero, and active phases in the resident main panel', async () => {
    const atoms = new SnapshotAtoms()
    const conversation = createSnapshotStore<ConversationSnapshot>(EMPTY_CONVERSATION_SNAPSHOT)
    const sessionStore = createSnapshotStore<SessionSnapshot | undefined>(undefined)
    const list = createSnapshotStore(sessions())
    const factory = vi.fn((h: never) => h.span.attr('data-content', ''))
    const root = await mount(ConversationMainPanel, {
      sessionId: SID,
      sources: { session: atoms.of(sessionStore), conversation: atoms.of(conversation), sessions: atoms.of(list) },
      renderSlot,
      renderFactorySlot: factory,
      openWorkspace: vi.fn(),
      store: undefined,
      actions: {},
    })
    expect(root.container.querySelector(`.${css.root}`)!.getAttribute('data-phase')).toBe('hero')
    sessionStore.set(session({ openState: 'loading' }))
    await settle()
    expect(root.container.querySelector(`.${css.root}`)!.getAttribute('data-phase')).toBe('settling')
    sessionStore.set(session())
    conversation.set({ ...EMPTY_CONVERSATION_SNAPSHOT, views: [{ id: 'chat', label: 'Chat' }] } as ConversationSnapshot)
    await settle()
    sessionStore.set(session({ blank: true }))
    await settle()
    expect(root.container.querySelector(`.${css.root}`)!.getAttribute('data-phase')).toBe('hero')
  })

  it('renders the header leading seat and the blank/active variants', async () => {
    const atoms = new SnapshotAtoms()
    const sessionStore = createSnapshotStore<SessionSnapshot | undefined>(undefined)
    const conversationStore = createSnapshotStore<ConversationSnapshot>(EMPTY_CONVERSATION_SNAPSHOT)
    const header = await mount(ConversationHeader, {
      sessionId: undefined,
      sources: { session: atoms.of(sessionStore), conversation: atoms.of(conversationStore),
        sessions: atoms.of(createSnapshotStore(sessions())) },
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
    const atoms = new SnapshotAtoms()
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
        session: atoms.of(sessionStore),
        sessions: atoms.of(list),
        conversationViews: atoms.of(tabs),
        entryPins: atoms.of(pinned),
        entryActions: atoms.of(actions),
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

  it('suppresses chrome in the blank Session header', async () => {
    const instance = createConversationStore().create('blank')
    const atoms = new SnapshotAtoms()
    const header = await mount(ConversationSessionHeader, {
      sessionId: SID,
      hideChrome: true,
      store: instance.store,
      actions: instance.actions,
      sources: {
        session: atoms.of(createSnapshotStore(session())),
        sessions: atoms.of(createSnapshotStore(sessions())),
        conversationViews: atoms.of(createSnapshotStore([])),
        entryPins: atoms.of(createSnapshotStore<readonly string[]>([])),
        entryActions: atoms.of(createSnapshotStore(false)),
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
    const atoms = new SnapshotAtoms()
    const sessionStore = createSnapshotStore(session({ blank: true }))
    const conversationStore = createSnapshotStore<ConversationSnapshot>(EMPTY_CONVERSATION_SNAPSHOT)
    const viewSlots: Array<string | undefined> = []
    const props = {
      sessionId: SID,
      sources: {
        session: atoms.of(sessionStore),
        conversation: atoms.of(conversationStore),
        conversationViews: atoms.of(createSnapshotStore([{ id: 'chat', label: 'Chat' }])),
        inspectCall: atoms.of(createSnapshotStore(undefined)),
      },
      keyedSources: {},
      store: instance.store,
      actions: instance.actions,
      inputActions: { persistDraft: vi.fn() },
      bindDraftPersistence: vi.fn(() => () => {}),
      openView: vi.fn(),
      renderSlot: (h: never, _key: string, _owner: unknown, opts?: { only?: string; fallback?: unknown }) => {
        viewSlots.push(opts?.only)
        return opts?.fallback ?? h.span.attr('data-view', opts?.only ?? '')
      },
      renderFactorySlot,
    }
    const blank = await mount(ConversationSession, props)
    expect(blank.container.querySelector(`.${css.viewArea}`)).toBeNull()
    expect(props.bindDraftPersistence).toHaveBeenCalledOnce()
    sessionStore.set(session())
    conversationStore.set({ ...EMPTY_CONVERSATION_SNAPSHOT, views: [{ id: 'chat', label: 'Chat' }] } as ConversationSnapshot)
    await settle()
    expect(blank.container.querySelector(`.${css.viewArea}`)).not.toBeNull()
    expect(viewSlots).toContain('chat')
  })
})
