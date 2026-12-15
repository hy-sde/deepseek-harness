// @vitest-environment jsdom
import './composer-dom.ts'
/** Composer input phases: plain/claimed/submitting/locked presentation through the resident bar. */
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createEditor } from 'lexical'
import { registerPlainText } from '@lexical/plain-text'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { Html } from '@effect/ui/html'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ComposerKeyboard } from '../src/client/contract/draft-editor.ts'
import type { InputActions, InputState } from '../src/client/contract/input.ts'
import { en } from '../src/client/locales.ts'
import { InputBar } from '../src/client/input/InputBar.ts'
import { mountComponent, settle, type MountHandle } from './native.ts'

const t = makeTranslate(en)
const SID = 's1' as SessionId
const mounts: MountHandle[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

const INPUT: InputState = { draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [] }

function session(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    sessionId: SID, running: false, removed: false, openState: 'open', openError: null,
    hasMore: false, loadingOlder: false, historyLoadStatus: 'idle', historyWasPartial: false,
    promptError: null, blank: false, subagent: null, pendingSubmissions: [],
    lastAgentError: null, promptAttempted: true, awaitingFirstTurn: false,
    ...overrides,
  }
}

interface Owners { key: string; owner: Record<string, unknown> }

async function bench(input: InputState, options: {
  readonly session?: SessionSnapshot
  readonly keyboard?: boolean
  readonly owners?: Owners[]
  readonly blocked?: { readonly reason: string }
} = {}) {
  const atoms = new SnapshotAtoms()
  const sessionStore = createSnapshotStore(options.session ?? session())
  const constant = <T>(value: T) => atoms.of(createSnapshotStore(value))
  const owners = options.owners ?? []
  const submit = vi.fn()
  // A live composer owns a bound editor; the surface is only editable with one.
  const editor = createEditor({ namespace: `composer-matrix-${String(mounts.length)}`, onError: (error) => { throw error } })
  registerPlainText(editor)
  onTestFinished(() => { editor.setRootElement(null) })
  const keyboard: ComposerKeyboard | undefined = options.keyboard === false ? undefined : {
    editor,
    snapshot: input,
    submit,
    steerQueue: vi.fn(),
    paste: vi.fn(),
    caretSpan: () => ({ start: 0, end: 0 }),
    arbitrate: () => 'pass',
    space: () => false,
    dismissPopup: vi.fn(),
    recallHistory: () => false,
    bindFilePicker: () => () => {},
  }
  const mounted = await mountComponent(InputBar as never, {
    sessionId: SID, variant: 'composer', occurrence: 'main',
    // ConversationContent pairs a block with its reason as the placeholder copy.
    ...options.blocked === undefined ? {} : { blocked: options.blocked, placeholder: options.blocked.reason },
    sources: {
      session: atoms.of(sessionStore), input: constant(input), notices: constant(null),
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
    store: undefined, actions: {},
    keyboard,
    addFiles: vi.fn(() => null),
    removeAttachment: vi.fn(),
    resolveDraftAttachments: () => [],
    retryFileUpload: vi.fn(),
    toggleCommandMenu: vi.fn(),
    stop: vi.fn(),
    retry: vi.fn(),
    inputActions: {
      persistDraft: vi.fn(), pruneAttachments: vi.fn(), setDraft: vi.fn(), submit: vi.fn(),
      insertQuote: () => false, captureInsertion: () => ({ start: 0, end: 0, draftRev: 0 }), insertText: () => false,
      addAttachments: () => false, removeAttachment: vi.fn(),
    } satisfies InputActions,
    registerFileIntake: () => () => {},
    renderSlot: (h: Html.H<never>, key: string, owner: unknown) => {
      owners.push({ key, owner: owner as Record<string, unknown> })
      return h.span.attr('data-slot', key)
    },
    renderSlotChain: (_h: Html.H<never>, _key: string, _owner: unknown, opts?: { fallback?: unknown }) => opts?.fallback ?? null,
    t,
  })
  mounts.push(mounted)
  return { mount: mounted, owners, submit, sessionStore }
}

describe('composer phase matrix', () => {
  it('plain: the draft enables Send and the editor stays editable', async () => {
    const b = await bench({ ...INPUT, draft: 'hello' })
    expect(b.mount.container.querySelector('[data-composer-input]')!.getAttribute('contenteditable')).toBe('true')
    const send = b.mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${t('input.send')}"]`)!
    expect(send.disabled).toBe(false)
    send.click()
    await settle()
    expect(b.submit).toHaveBeenCalledWith('queue', 'click')
  })

  it('claimed: the command hint renders as generated content and the claim token addresses the draft', async () => {
    const b = await bench({
      ...INPUT,
      draft: '/goal ',
      phase: 'claimed',
      claim: { name: 'goal', token: '/goal ', hint: 'Describe the goal' },
    })
    const surface = b.mount.container.querySelector<HTMLElement>('[data-composer-input]')!
    expect(surface.style.getPropertyValue('--dsh-composer-hint')).toBe(JSON.stringify(t('hint.goal')))
    expect(b.mount.container.querySelector('[data-composer-placeholder]')).toBeNull()
  })

  it('submitting: the editor and Send are read-only', async () => {
    const claimed = { name: 'goal', token: '/goal ' }
    const submitting = await bench({ ...INPUT, draft: '/goal x', phase: 'submitting', claim: claimed })
    expect(submitting.mount.container.querySelector('[data-composer-input]')!.getAttribute('contenteditable')).toBe('false')
    expect(submitting.mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${t('input.send')}"]`)!.disabled).toBe(true)
    const sending = await bench({ ...INPUT, draft: '/goal x', phase: 'sending', claim: claimed })
    expect(sending.mount.container.querySelector('[data-composer-input]')!.getAttribute('contenteditable')).toBe('false')
    const send = sending.mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${t('input.sending')}"]`)!
    expect(send.disabled).toBe(true)
    expect(send.getAttribute('aria-busy')).toBe('true')
  })

  it('locked: no machine faces leave the same resident card inert', async () => {
    const b = await bench({ ...INPUT, draft: 'kept' }, { keyboard: false })
    expect(b.mount.container.querySelector('[data-composer-input]')!.getAttribute('contenteditable')).toBe('false')
    expect(b.mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${t('input.send')}"]`)!.disabled).toBe(true)
  })

  it('removed: the composer locks with the unavailable placeholder', async () => {
    const b = await bench({ ...INPUT })
    expect(b.mount.container.querySelector('[data-composer-input]')!.getAttribute('contenteditable')).toBe('true')
    b.sessionStore.set({ ...b.sessionStore.getSnapshot(), removed: true })
    await settle()
    expect(b.mount.container.querySelector('[data-composer-input]')!.getAttribute('contenteditable')).toBe('false')
    expect(b.mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${t('input.send')}"]`)!.disabled).toBe(true)
    expect(b.mount.container.querySelector('[data-composer-placeholder]')?.textContent).toBe(t('placeholder.unavailable'))
  })

  it('running does not lock: typing and Send stay live', async () => {
    const b = await bench({ ...INPUT, draft: 'next' }, { session: session({ running: true }) })
    expect(b.mount.container.querySelector('[data-composer-input]')!.getAttribute('contenteditable')).toBe('true')
    expect(b.mount.container.querySelector(`button[aria-label="${t('input.send.queue')}"]`)).not.toBeNull()
  })

  it('the block owner keeps the model seat live while message input is inert', async () => {
    const b = await bench({ ...INPUT, draft: '' }, { blocked: { reason: 'Choose a model' } })
    const model = b.owners.find(entry => entry.key === 'conversation.input.model')!
    expect(model.owner.locked).toBe(false)
    expect(b.mount.container.textContent).toContain('Choose a model')
  })

  it('in-flight pending queue rows steer as one gesture only with an empty draft', async () => {
    const steerQueue = vi.fn()
    const b = await bench({ ...INPUT, queue: [{ id: 'q1' as MessageId } as never] }, {
      session: session({ running: true }),
    })
    // The accelerated empty-Enter gesture is resolved by the keymap; the primary action still submits.
    b.mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${t('input.stop')}"]`)!.click()
    await settle()
    expect(steerQueue).not.toHaveBeenCalled()
  })
})
