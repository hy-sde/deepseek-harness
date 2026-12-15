// @vitest-environment jsdom
import './composer-dom.ts'
/** Composer intake and notice surfaces: attachment limits, file picker, prompt-error toast. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { Html } from '@effect/ui/html'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { InputState } from '../src/client/contract/input.ts'
import type { ComposerKeyboard } from '../src/client/contract/draft-editor.ts'
import { en } from '../src/client/locales.ts'
import { InputBar } from '../src/client/input/InputBar.ts'
import { mountComponent, settle, type MountHandle } from './native.ts'

const t = makeTranslate(en)
const SID = 's1' as SessionId
const INPUT: InputState = { draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [] }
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
    lastAgentError: null, promptAttempted: true, awaitingFirstTurn: false,
    ...overrides,
  }
}

async function bench(options: {
  readonly session?: SessionSnapshot
  readonly imageLimits?: unknown
  readonly addFiles?: (files: readonly File[], directories?: ReadonlySet<File>) => string | null
  readonly showToast?: unknown
} = {}) {
  const atoms = new SnapshotAtoms()
  const constant = <T>(value: T) => atoms.of(createSnapshotStore(value))
  const sessionStore = createSnapshotStore<SessionSnapshot>(options.session ?? session())
  const addFiles = options.addFiles ?? vi.fn(() => null)
  const keyboard: ComposerKeyboard = {
    editor: null as never, snapshot: INPUT, submit: vi.fn(), steerQueue: vi.fn(), paste: vi.fn(),
    caretSpan: () => ({ start: 0, end: 0 }), arbitrate: () => 'pass', space: () => false,
    dismissPopup: vi.fn(), recallHistory: () => false, bindFilePicker: () => () => {},
  }
  const mounted = await mountComponent(InputBar as never, {
    sessionId: SID, variant: 'composer', occurrence: 'main',
    sources: {
      session: atoms.of(sessionStore), input: constant(INPUT), notices: constant(null),
      busyEnter: constant('queue'), stopShortcut: constant([]), fileUploads: constant({}), lexicon: constant(new Map()), menuLauncher: constant(null),
    },
    keyedSources: {
      projection: (key: string) => {
        if (key === 'inbox') return constant({ 'next-turn': [], 'next-step': [] })
        if (key === 'imageLimits') return constant(options.imageLimits)
        if (key === 'conversationContinuation') return constant(null)
        return constant(undefined)
      },
      access: () => constant(true),
    },
    store: undefined, actions: {}, keyboard, addFiles, removeAttachment: vi.fn(),
    resolveDraftAttachments: () => [], retryFileUpload: vi.fn(), toggleCommandMenu: vi.fn(),
    stop: vi.fn(), retry: vi.fn(),
    inputActions: { persistDraft: vi.fn(), pruneAttachments: vi.fn() },
    registerFileIntake: () => () => {},
    renderSlot: (h: Html.H<never>, key: string) => h.span.attr('data-slot', key),
    renderSlotChain: (_h: Html.H<never>, _key: string, _owner: unknown, opts?: { fallback?: unknown }) => opts?.fallback ?? null,
    t,
  })
  mounts.push(mounted)
  return { mount: mounted, addFiles, sessionStore }
}

function pick(mount: MountHandle, ...files: File[]): void {
  const input = mount.container.querySelector<HTMLInputElement>('[data-composer-file-input]')!
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('composer intake scenarios', () => {
  it('picked files reach the owner intake once', async () => {
    const addFiles = vi.fn(() => null)
    const b = await bench({ addFiles })
    pick(b.mount, new File(['x'], 'a.txt', { type: 'text/plain' }))
    await settle()
    expect(addFiles).toHaveBeenCalledOnce()
  })

  it('refuses a batch that exceeds the image count limit without calling intake', async () => {
    const addFiles = vi.fn(() => null)
    const b = await bench({
      addFiles,
      imageLimits: { maxImagesPerMessage: 1, maxImageBytes: 1_000_000, maxMessageImageBytes: 2_000_000, mediaTypes: ['image/png'] },
    })
    pick(b.mount, new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.png', { type: 'image/png' }))
    await settle()
    expect(addFiles).not.toHaveBeenCalled()
    expect(b.mount.container.querySelector('[role="alert"]')!.textContent).toContain(t('image.tooMany', { count: 1 }))
  })

  it('runs the command menu from the tool row', async () => {
    const toggleCommandMenu = vi.fn()
    const atoms = new SnapshotAtoms()
    const constant = <T>(value: T) => atoms.of(createSnapshotStore(value))
    const mounted = await mountComponent(InputBar as never, {
      sessionId: SID, variant: 'composer', occurrence: 'main',
      sources: {
        session: constant(session()), input: constant(INPUT), notices: constant(null),
        busyEnter: constant('queue'), stopShortcut: constant([]), fileUploads: constant({}), lexicon: constant(new Map()), menuLauncher: constant('command'),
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
      keyboard: {
        editor: null as never, snapshot: INPUT, submit: vi.fn(), steerQueue: vi.fn(), paste: vi.fn(),
        caretSpan: () => ({ start: 0, end: 0 }), arbitrate: () => 'pass', space: () => false,
        dismissPopup: vi.fn(), recallHistory: () => false, bindFilePicker: () => () => {},
      },
      addFiles: vi.fn(() => null), removeAttachment: vi.fn(), resolveDraftAttachments: () => [], retryFileUpload: vi.fn(),
      toggleCommandMenu, stop: vi.fn(), retry: vi.fn(),
      inputActions: { persistDraft: vi.fn(), pruneAttachments: vi.fn() },
      registerFileIntake: () => () => {},
      renderSlot: (h: Html.H<never>, key: string) => h.span.attr('data-slot', key),
      renderSlotChain: (_h: Html.H<never>, _key: string, _owner: unknown, opts?: { fallback?: unknown }) => opts?.fallback ?? null,
      t,
    })
    mounts.push(mounted)
    const command = mounted.container.querySelector<HTMLButtonElement>(`button[aria-label="${t('input.commands')}"]`)!
    expect(command.getAttribute('aria-expanded')).toBe('true')
    command.click()
    await settle()
    expect(toggleCommandMenu).toHaveBeenCalled()
  })

  it('announces a prompt failure as a transient alert', async () => {
    const b = await bench({ session: session() })
    b.sessionStore.set(session({
      promptError: { op: 'send', error: { code: 'session/writer-held', message: 'Writer held' } as never },
    }))
    await settle()
    // The toast is anchored to the composer card and portals out of the mounted container.
    const alert = document.querySelector('[role="alert"]')!
    expect(alert.textContent).toContain(t('error.sessionInUse'))
  })
})
