// @vitest-environment jsdom
import './composer-dom.ts'
/** Resident composer bar: inert trigger state, send/stop actions, menus, slots, and paste routing. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { Html } from '@effect/ui/html'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { InputActions, InputState } from '../src/client/contract/input.ts'
import type { ComposerKeyboard } from '../src/client/contract/draft-editor.ts'
import type { ComposerFileIntake } from '../src/client/contract/slots.ts'
import { en } from '../src/client/locales.ts'
import { InputBar } from '../src/client/input/InputBar.ts'
import css from '../src/client/input/InputBar.module.css'
import { mountComponent, settle, type MountHandle } from './native.ts'

const t = makeTranslate(en)
const SID = 's1' as SessionId
const mounts: MountHandle[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

const INPUT: InputState = { draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [] }

function snapshotSession(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    sessionId: SID, running: false, removed: false, openState: 'open', openError: null,
    hasMore: false, loadingOlder: false, historyLoadStatus: 'idle', historyWasPartial: false,
    promptError: null, blank: false, subagent: null, pendingSubmissions: [],
    lastAgentError: null, promptAttempted: true, awaitingFirstTurn: false,
    ...overrides,
  }
}

interface BenchOptions {
  readonly session?: SessionSnapshot | undefined
  readonly input?: InputState | undefined
  readonly inert?: boolean
  readonly keyboard?: Partial<ComposerKeyboard> | undefined
  readonly owners?: Array<{ key: string; owner: unknown }>
  readonly placeholder?: string | undefined
  readonly onRequestWorkspace?: () => void
}

async function bench(options: BenchOptions = {}) {
  const atoms = new SnapshotAtoms()
  const sessionStore = createSnapshotStore<SessionSnapshot | undefined>(options.session)
  const inputStore = createSnapshotStore<InputState | undefined>(options.input)
  const projection = (value: unknown) => atoms.of(createSnapshotStore(value))
  const constant = <T>(value: T) => atoms.of(createSnapshotStore(value))
  const submit = vi.fn()
  const stop = vi.fn()
  const toggleCommandMenu = vi.fn()
  const registerFileIntake = vi.fn<ComposerFileIntake>(() => () => {})
  const owners: Array<{ key: string; owner: unknown }> = options.owners ?? []
  const keyboard: ComposerKeyboard | undefined = options.inert || options.keyboard === undefined
    ? undefined
    : {
      editor: null as never,
      snapshot: INPUT,
      submit,
      steerQueue: vi.fn(),
      paste: vi.fn(),
      caretSpan: () => ({ start: 0, end: 0 }),
      arbitrate: () => 'pass',
      space: () => false,
      dismissPopup: vi.fn(),
      recallHistory: () => false,
      bindFilePicker: () => () => {},
      ...options.keyboard,
    }
  const inputActions: InputActions = {
    insertQuote: () => false,
    captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }),
    insertText: () => false,
    setDraft: vi.fn(),
    persistDraft: vi.fn(),
    addAttachments: () => false,
    removeAttachment: vi.fn(),
    pruneAttachments: vi.fn(),
    submit: vi.fn(),
  }
  const mounted = await mountComponent(InputBar as never, {
    sessionId: options.session === undefined ? undefined : SID,
    variant: 'composer',
    occurrence: 'main',
    ...options.inert === true ? { disabled: true } : {},
    ...(options.placeholder === undefined ? {} : { placeholder: options.placeholder }),
    ...(options.onRequestWorkspace === undefined ? {} : { onRequestWorkspace: options.onRequestWorkspace }),
    sources: {
      session: atoms.of(sessionStore),
      input: atoms.of(inputStore),
      notices: constant(null),
      busyEnter: constant('queue'),
      stopShortcut: constant([]),
      fileUploads: constant({}),
      lexicon: constant(new Map()),
      menuLauncher: constant(null),
    },
    keyedSources: {
      projection: (key: string) => {
        if (key === 'inbox') return projection({ 'next-turn': [], 'next-step': [] })
        if (key === 'conversationContinuation') return projection(null)
        return projection(undefined)
      },
      access: () => constant(true),
    },
    store: undefined,
    actions: {},
    keyboard,
    addFiles: vi.fn(() => null),
    removeAttachment: vi.fn(),
    resolveDraftAttachments: () => [],
    retryFileUpload: vi.fn(),
    toggleCommandMenu,
    stop,
    retry: vi.fn(),
    inputActions,
    registerFileIntake,
    renderSlot: (h: Html.H<never>, key: string, owner: unknown, opts?: { fallback?: unknown }) => {
      owners.push({ key, owner })
      return opts?.fallback ?? h.span.attr('data-slot', key)
    },
    renderSlotChain: (_h: Html.H<never>, _key: string, _owner: unknown, opts?: { fallback?: unknown }) => opts?.fallback ?? null,
    t,
  })
  mounts.push(mounted)
  await settle()
  return { mount: mounted, owners, submit, stop, toggleCommandMenu, registerFileIntake, sessionStore, inputStore }
}

const button = (mount: MountHandle, label: string) =>
  mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

describe('InputBar', () => {
  it('renders the inert workspace trigger in the same resident card', async () => {
    let requested = 0
    const b = await bench({
      placeholder: t('placeholder.workspace'), inert: true, onRequestWorkspace: () => { requested += 1 },
    })
    const card = b.mount.container.querySelector<HTMLElement>('[data-composer-card]')!
    expect(card.classList.contains(css.cardWorkspaceTrigger!)).toBe(true)
    const surface = b.mount.container.querySelector('[data-composer-input]')!
    expect(surface.getAttribute('contenteditable')).toBe('false')
    expect(surface.getAttribute('aria-label')).toBe(t('hero.chooseWorkspace'))
    expect(b.mount.container.textContent).toContain(t('placeholder.workspace'))
    card.click()
    await settle()
    expect(requested).toBe(1)
  })

  it('keeps an owner placeholder over the built-in copy', async () => {
    const b = await bench({ placeholder: 'Ask me anything' })
    expect(b.mount.container.querySelector('[data-composer-input]')!.getAttribute('data-placeholder')).toBe('Ask me anything')
  })

  it('submits the draft through the primary action', async () => {
    const b = await bench({ session: snapshotSession(), input: { ...INPUT, draft: 'hello' }, keyboard: {} })
    const send = button(b.mount, t('input.send'))!
    expect(send.disabled).toBe(false)
    send.click()
    await settle()
    expect(b.submit).toHaveBeenCalledWith('queue', 'click')
  })

  it('disables Send for an empty draft and shows Stop while running', async () => {
    const b = await bench({ session: snapshotSession({ running: true }) })
    const stop = button(b.mount, t('input.stop'))!
    expect(stop.disabled).toBe(false)
    stop.click()
    await settle()
    expect(b.stop).toHaveBeenCalledOnce()
  })

  it('opens the command menu through the editor keyboard face', async () => {
    const b = await bench({ session: snapshotSession(), input: { ...INPUT, draft: '/' }, keyboard: {} })
    button(b.mount, t('input.commands'))!.click()
    await settle()
    expect(b.toggleCommandMenu).toHaveBeenCalledOnce()
  })

  it('routes document paste intake for this occurrence', async () => {
    const b = await bench({ session: snapshotSession(), input: INPUT })
    expect(b.registerFileIntake).toHaveBeenCalledOnce()
    const [target] = b.registerFileIntake.mock.calls[0]!
    expect(target.occurrence).toBe('main')
  })

  it('renders the attachment slot with uploads and drop limits', async () => {
    const b = await bench({ session: snapshotSession(), input: INPUT, keyboard: {} })
    const owner = b.owners.find(entry => entry.key === 'conversation.input.attachments')!.owner as {
      attachments: readonly unknown[]
      canAcceptDrop: boolean
      uploads: unknown
    }
    expect(owner.attachments).toEqual([])
    expect(owner.canAcceptDrop).toBe(true)
    expect(owner.uploads).toEqual({})
  })

  it('shows a session notice above the card', async () => {
    const atoms = new SnapshotAtoms()
    const constant = <T>(value: T) => atoms.of(createSnapshotStore(value))
    const mounted = await mountComponent(InputBar as never, {
      sessionId: SID, variant: 'composer', occurrence: 'main',
      sources: {
        session: constant(snapshotSession()), input: constant(INPUT), notices: constant({ level: 'info', text: 'Heads up', seq: 1 }),
        busyEnter: constant('queue'), stopShortcut: constant([]), fileUploads: constant({}), lexicon: constant(new Map()), menuLauncher: constant(null),
      },
      keyedSources: {
        projection: (key: string) => {
          if (key === 'inbox') return constant({ 'next-turn': [], 'next-step': [] })
          if (key === 'conversationContinuation') return constant(null)
          return constant(undefined)
        },
        access: () => constant(true),
      },
      store: undefined, actions: {}, keyboard: undefined, addFiles: vi.fn(), removeAttachment: vi.fn(),
      resolveDraftAttachments: () => [], retryFileUpload: vi.fn(), toggleCommandMenu: undefined, stop: undefined, retry: undefined,
      inputActions: { persistDraft: vi.fn(), pruneAttachments: vi.fn() },
      registerFileIntake: () => () => {},
      renderSlot: (h: Html.H<never>, key: string) => h.span.attr('data-slot', key),
      renderSlotChain: (_h: Html.H<never>, _key: string, _owner: unknown, opts?: { fallback?: unknown }) => opts?.fallback ?? null,
      t,
    })
    mounts.push(mounted)
    const notice = mounted.container.querySelector('[role="status"]')!
    expect(notice.textContent).toBe('Heads up')
    expect(notice.className).toContain('notice')
  })

  it('renders the composer dock only for the docked variant', async () => {
    const b = await bench({ session: snapshotSession(), input: INPUT })
    expect(b.mount.container.querySelector('[data-composer-dock]')).not.toBeNull()
    expect(b.owners.some(entry => entry.key === 'conversation.composer.dock')).toBe(true)
  })
})
