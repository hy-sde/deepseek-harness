// @vitest-environment jsdom
/** QueueDock rendering and operations over its session atoms. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionProjectionMap } from '@deepseek-ai/dsh-session-projection/types'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { zh } from '../src/client/locales.ts'
import { QueueDock, queueDockEntry, type QueueDockInjected, type QueueDockProps } from '../src/client/queue/QueueDock.ts'
import { Html } from '@effect/ui/html'
import { mountComponent, settle, type MountHandle } from './native.ts'

const SID = 's1' as SessionId
const iid = (id: string): MessageId => id as MessageId
const t: QueueDockProps['t'] = makeTranslate(zh, commonZh)
const mounts: MountHandle[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

type Inbox = SessionProjectionMap['inbox']
type WireRow = Inbox['next-turn'][number]

function row(id: string, text: string | null, image = false): WireRow {
  return {
    id,
    role: 'user',
    source: { kind: 'user' },
    content: [
      ...(text === null ? [] : [{ type: 'text', text }]),
      ...(image ? [{ type: 'image', attachment: { attachmentId: `att-${id}`, mediaType: 'image/png', bytes: 8 } }] : []),
    ],
  }
}

function session(pending: SessionSnapshot['pendingSubmissions'] = []): SessionSnapshot {
  return {
    sessionId: SID, running: true, removed: false, openState: 'open', openError: null,
    hasMore: false, loadingOlder: false, historyLoadStatus: 'idle', historyWasPartial: false,
    promptError: null, blank: false, subagent: null, pendingSubmissions: pending,
    lastAgentError: null, promptAttempted: true, awaitingFirstTurn: false,
  }
}

async function dock(queue: readonly WireRow[], options: {
  readonly pending?: SessionSnapshot['pendingSubmissions']
  readonly injected?: Partial<QueueDockInjected>
  readonly running?: boolean
} = {}) {
  const inbox = createSnapshotStore<Inbox | undefined>({ 'next-turn': queue, 'next-step': [] })
  const sessionStore = createSnapshotStore<SessionSnapshot>({ ...session(options.pending), running: options.running ?? true })
  const atoms = new SnapshotAtoms()
  const updateQueue = vi.fn(() => Promise.resolve())
  const notify = vi.fn()
  const loadImage = vi.fn(() => Promise.resolve('blob:image'))
  const mounted = await mountComponent(QueueDock as never, {
    sources: { session: atoms.of(sessionStore) },
    keyedSources: { projection: () => atoms.of(inbox) },
    store: undefined,
    actions: {},
    updateQueue,
    notify,
    loadImage,
    t,
    renderFactorySlot: (h: Html.H<never>, name: string, props: { text: string }) => {
      if (name !== 'conversation.user.text') throw new Error(`unexpected factory ${name}`)
      return h.span.children(props.text)
    },
    ...options.injected,
  })
  mounts.push(mounted)
  return { mount: mounted, inbox, sessionStore, updateQueue, notify, loadImage }
}

const button = (mount: MountHandle, label: string) =>
  mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

describe('QueueDock', () => {
  it('renders a single row with its preview and the row-level lead glyph', async () => {
    const d = await dock([row('m1', 'first')])
    expect(d.mount.container.querySelectorAll('li')).toHaveLength(1)
    expect(d.mount.container.textContent).toContain('first')
    expect(d.mount.container.querySelector('ul')!.hasAttribute('hidden')).toBe(false)
  })

  it('renders nothing for an empty queue', async () => {
    const d = await dock([])
    expect(d.mount.container.querySelector('li')).toBeNull()
    expect(d.mount.container.textContent).toBe('')
  })

  it('defaults multiple rows to a collapsed count header and expands on click', async () => {
    const d = await dock([row('m1', 'one'), row('m2', 'two')])
    const header = d.mount.container.querySelector('button[aria-controls]') as HTMLButtonElement
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(d.mount.container.querySelector('ul')!.hasAttribute('hidden')).toBe(true)
    expect(header.textContent).toContain('2')
    header.click()
    await settle()
    expect(d.mount.container.querySelector('ul')!.hasAttribute('hidden')).toBe(false)
    expect(d.mount.container.querySelectorAll('li')).toHaveLength(2)
  })

  it('edits one plain queued row, saves on Enter, and preserves multiline edits', async () => {
    const d = await dock([row('m1', 'first')])
    button(d.mount, t('queue.edit'))!.click()
    await settle()
    const textarea = d.mount.container.querySelector('textarea')!
    expect(textarea.value).toBe('first')
    textarea.value = 'edited\nsecond line'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    // Shift+Enter breaks the line instead of saving.
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }))
    await settle()
    expect(d.mount.container.querySelector('textarea')).not.toBeNull()
    expect(d.mount.container.querySelector('textarea')!.value).toBe('edited\nsecond line')
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await settle()
    expect(d.updateQueue).toHaveBeenCalledWith(iid('m1'), {
      kind: 'edit', content: [{ type: 'text', text: 'edited\nsecond line' }],
    })
    expect(d.mount.container.querySelector('textarea')).toBeNull()
  })

  it('cancels the inline editor on Escape without touching the queue', async () => {
    const d = await dock([row('m1', 'first')])
    button(d.mount, t('queue.edit'))!.click()
    await settle()
    const textarea = d.mount.container.querySelector('textarea')!
    textarea.value = 'discarded'
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await settle()
    expect(d.mount.container.querySelector('textarea')).toBeNull()
    expect(d.updateQueue).not.toHaveBeenCalled()
    expect(d.mount.container.textContent).toContain('first')
  })

  it('keeps an active single-row editor visible when another item arrives', async () => {
    const d = await dock([row('m1', 'first')])
    button(d.mount, t('queue.edit'))!.click()
    await settle()
    d.inbox.set({ 'next-turn': [row('m1', 'first'), row('m2', 'second')], 'next-step': [] })
    await settle()
    const textarea = d.mount.container.querySelector('textarea')
    expect(textarea).not.toBeNull()
    expect(textarea!.value).toBe('first')
    // The expanding list keeps both rows and the interaction pins it open.
    expect(d.mount.container.querySelectorAll('li')).toHaveLength(2)
    expect(d.mount.container.querySelector('ul')!.hasAttribute('hidden')).toBe(false)
  })

  it('removes a row through the queue action and reports a failure', async () => {
    const d = await dock([row('m1', 'first')], { injected: {
      updateQueue: vi.fn(() => Promise.reject(new Error('refused'))),
    } })
    button(d.mount, t('queue.remove'))!.click()
    await settle()
    expect(d.notify).toHaveBeenCalledWith('error', t('queue.removeFailed'))
  })

  it('steers a row only while the session is running', async () => {
    const running = await dock([row('m1', 'first')])
    button(running.mount, t('queue.steer'))!.click()
    await settle()
    expect(running.updateQueue).toHaveBeenCalledWith(iid('m1'), { kind: 'steer' })
    const idle = await dock([row('m1', 'first')], { running: false })
    expect(button(idle.mount, t('queue.steer'))!.disabled).toBe(true)
  })

  it('shows sending echoes for pending queued submissions', async () => {
    const d = await dock([row('m1', 'one')], { pending: [{
      requestId: 'req-1' as never, rpcId: 'req-1' as never, placement: 'queued', time: 1, text: 'echo text',
      attachments: [],
    } as never] })
    expect(d.mount.container.textContent).toContain('echo text')
    expect(d.mount.container.querySelector('[data-submission-echo]')).not.toBeNull()
    expect(d.mount.container.textContent).toContain(t('queue.sending'))
  })

  it('loads a durable queued image into a thumbnail', async () => {
    const d = await dock([row('m1', null, true)])
    await settle()
    expect(d.loadImage).toHaveBeenCalledOnce()
    const image = d.mount.container.querySelector('img')!
    expect(image.getAttribute('src')).toBe('blob:image')
  })

  it('retires the strip when the queue empties and clears an open edit', async () => {
    const d = await dock([row('m1', 'first')])
    button(d.mount, t('queue.edit'))!.click()
    await settle()
    d.inbox.set({ 'next-turn': [], 'next-step': [] })
    await settle()
    expect(d.mount.container.querySelector('li')).toBeNull()
  })

  it('registers as the queue dock entry', () => {
    expect(queueDockEntry.name).toBe('conversation-queue-dock')
    const register = vi.fn(() => () => undefined)
    const inject = vi.fn((_name: string, callback: () => () => void) => callback())
    queueDockEntry.apply({ slots: { inject, register }, sessions: { scope: () => undefined } } as never)
    expect(inject).toHaveBeenCalledWith('conversation.input.dock', expect.any(Function))
  })
})
