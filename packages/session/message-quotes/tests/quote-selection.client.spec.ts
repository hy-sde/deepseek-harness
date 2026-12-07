// @vitest-environment jsdom
/** Quote action behavior through the real native text-interaction slot. */
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { TextInteractionSurface } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { brandString } from '@deepseek-ai/dsh-brand'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QuoteSelectionAction } from '../src/client/QuoteSelection.ts'
import { en, ja, es, fr, de, ru, pt, NS, zh } from '../src/client/locales.ts'

const runtimes: SlotTestRuntime[] = []

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

async function bench() {
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  const { ctx } = runtime
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  locale.setLocale('en')
  ctx.effect(() => locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }))
  const inputActions = { insertQuote: vi.fn((_text: string) => true) }
  ctx.uiSession.provide({ props: ['inputActions'], resolve: () => ({ props: { inputActions } }) })
  await runtime.declare({
    'conversation.chat.text-interaction': { kind: 'keyed', scope: 'session' },
  })
  ctx.slots.register({ name: 'conversation.chat.text-interaction', key: 'quote', locale: NS }, QuoteSelectionAction)
  const sessionId = await runtime.sessions.add({ id: 'quote-selection' })
  const reference = runtime.sessions.retainFor(ctx, sessionId)
  await reference.ready
  const surface = (overrides: Partial<TextInteractionSurface> = {}): TextInteractionSurface => ({
    trigger: 'selection',
    dismiss: vi.fn(),
    readText: vi.fn((): string | null => 'Hello world'),
    clearSelection: vi.fn(),
    ...overrides,
  })
  const render = (owner: TextInteractionSurface) =>
    runtime.renderSlot('conversation.chat.text-interaction', owner, { entryKey: 'quote', session: reference })
  return { runtime, sessionId, inputActions, surface, render }
}

function button(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>('button')
}

describe('quote action consumer', () => {
  it('inserts DOM text and clears the browser selection only after success', async () => {
    const b = await bench()
    const owner = b.surface()
    const view = b.render(owner)
    const control = button(view.container)
    expect(control?.getAttribute('aria-label')).toBe('Quote text')
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    control?.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    b.inputActions.insertQuote.mockReturnValueOnce(false)
    control?.click()
    await b.runtime.flush()
    expect(owner.dismiss).not.toHaveBeenCalled()
    expect(owner.clearSelection).not.toHaveBeenCalled()
    button(view.container)?.click()
    await b.runtime.flush()
    expect(b.inputActions.insertQuote).toHaveBeenLastCalledWith('Hello world')
    expect(owner.clearSelection).toHaveBeenCalledOnce()
    expect(owner.dismiss).toHaveBeenCalledOnce()
  })

  it('closes an invalidated source without inserting stale text', async () => {
    const b = await bench()
    const owner = b.surface({ readText: vi.fn((): string | null => null) })
    const view = b.render(owner)
    button(view.container)?.click()
    await b.runtime.flush()
    expect(b.inputActions.insertQuote).not.toHaveBeenCalled()
    expect(owner.dismiss).toHaveBeenCalledOnce()
  })

  it('hides the action and dismisses the surface when its Session is no longer writable', async () => {
    const b = await bench()
    const owner = b.surface()
    const view = b.render(owner)
    expect(button(view.container)).not.toBeNull()
    await b.runtime.sessions.updateSessionSnapshot(b.sessionId, (draft) => { draft.removed = true })
    await b.runtime.flush()
    expect(button(view.container)).toBeNull()
    expect(owner.dismiss).toHaveBeenCalledOnce()
  })

  it('allows quoting in continuable subagents and rejects one-shot records', async () => {
    const b = await bench()
    const owner = b.surface()
    const view = b.render(owner)
    const child: NonNullable<SessionSnapshot['subagent']> = {
      address: {
        parentSessionId: brandString<SessionId>('parent'),
        childSessionId: b.sessionId,
        mode: 'continuable',
      },
    }
    await b.runtime.sessions.updateSessionSnapshot(b.sessionId, (draft) => { draft.subagent = child })
    await b.runtime.flush()
    expect(button(view.container)).not.toBeNull()
    await b.runtime.sessions.updateSessionSnapshot(b.sessionId, (draft) => {
      draft.subagent = { ...child, address: { ...child.address, mode: 'one-shot' } }
    })
    await b.runtime.flush()
    expect(button(view.container)).toBeNull()
  })

  it('dismisses once when its Session becomes unwritable without reopening it on recovery', async () => {
    const b = await bench()
    const owner = b.surface()
    const view = b.render(owner)
    expect(button(view.container)).not.toBeNull()
    await b.runtime.sessions.updateSessionSnapshot(b.sessionId, (draft) => { draft.removed = true })
    await b.runtime.flush()
    expect(button(view.container)).toBeNull()
    expect(owner.dismiss).toHaveBeenCalledOnce()
    await b.runtime.sessions.updateSessionSnapshot(b.sessionId, (draft) => { draft.removed = false })
    await b.runtime.flush()
    expect(owner.dismiss).toHaveBeenCalledOnce()
  })
})
