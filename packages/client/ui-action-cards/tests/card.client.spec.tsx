// @vitest-environment jsdom
/** The card frame, its registered bodies, the fold, and the turn-tail placement. */
import { afterEach, expect, it, vi } from 'vitest'
import type { Html } from '@effect/ui/html'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionCardId } from '@deepseek-ai/dsh-action-cards/types'
import { type SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import type { ActionCardDecision, ActionCardResult, ActionCardView } from '@deepseek-ai/dsh-action-cards/types'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { mountComponent, makeTranslate, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { ActionCard, ActionCardTail, FoldedText } from '../src/client/Card.ts'
import { en, zh } from '../src/client/locales.ts'
import type { ActionCardBodyProps, RegisteredBody } from '../src/client/registry.ts'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const cardId = brandString<ActionCardId>('card-1')
const proposal = { cardId, turn: 3, action: 'test_action', title: 'Counter', brief: 'Keep my task count visible.', details: { value: 'a' } }
const sessionId = brandString<SessionId>('session-1')

function props(bodies: ReadonlyMap<string, RegisteredBody> = new Map(), decision?: ActionCardDecision, chinese = false) {
  return { proposal, decision, sessionId,
    act: vi.fn(async (): Promise<ActionCardResult | undefined> => ({ status: 'settled' as const, decision: { cardId, action: 'test_action', phase: 'dismissed' as const } })),
    bind: vi.fn(() => (key: string) => `body:${key}`),
    sources: { bodies: createSnapshotStore(bodies) },
    t: makeTranslate(chinese ? zh : en) }
}

function cardRegion(container: HTMLElement, actionCard?: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(actionCard === undefined ? 'section[data-action-card]' : `section[data-action-card="${actionCard}"]`)
}

function buttonByText(container: ParentNode, text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === text)
}

it('places the card admitted in its turn once the turn has ended with an answer, and leaves other turns empty', async () => {
  const value = props()
  const view = createSnapshotStore<ActionCardView | undefined>(undefined)
  const turnData = vi.fn().mockReturnValue({ closing: {} })
  const ended = { type: 'turn/end', seq: SessionSeq(1), time: 0, data: { turn: 3, reason: { kind: 'max-tokens' } } } as const
  const turn = (end: typeof ended | undefined) => ({ turn: 3, start: undefined, end, status: end === undefined ? 'open' as const : 'closed' as const, steps: [],
    data: { get: turnData, source: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) } })
  const card = (id: string, turnNumber: number) => ({ ...proposal, cardId: brandString<ActionCardId>(id), turn: turnNumber })
  const mount = await mountComponent(ActionCardTail as never, {
    ...value, turn: turn(ended), keyedSources: { projection: () => view },
  } as never)
  expect(cardRegion(mount.container)).toBeNull()
  view.set({ decisions: {}, proposals: { earlier: card('earlier', 2) } })
  await settle()
  expect(cardRegion(mount.container)).toBeNull()
  view.set({ decisions: {}, proposals: { earlier: card('earlier', 2), b: card('b', 3), a: card('a', 3), c: card('c', 3) } })
  await settle()
  expect([...mount.container.querySelectorAll<HTMLElement>('section[data-action-card]')].map(entry => entry.getAttribute('data-action-card'))).toEqual(['a'])
  expect(cardRegion(mount.container, 'a')?.getAttribute('data-action')).toBe('test_action')
  expect(cardRegion(mount.container, 'a')?.getAttribute('aria-label')).toBe('Counter')
  expect(turnData).toHaveBeenCalledWith('turn-tail')
  mount.setProps({ ...value, turn: turn(undefined), keyedSources: { projection: () => view } } as never)
  await settle()
  expect(cardRegion(mount.container)).toBeNull()
  turnData.mockReturnValueOnce({ closing: null })
  mount.setProps({ ...value, turn: turn(ended), keyedSources: { projection: () => view } } as never)
  await settle()
  expect(cardRegion(mount.container)).toBeNull()
  view.set({ ...view.getSnapshot()!, decisions: { a: { cardId: brandString<ActionCardId>('a'), action: 'test_action', phase: 'dismissed' } } })
  await settle()
  expect(mount.container.querySelector('[role="status"]')?.textContent).toBe(en.dismissed)
  // A call id naming an inherited object member reads no decision.
  view.set({ decisions: {}, proposals: { toString: card('toString', 3) } })
  await settle()
  expect(cardRegion(mount.container)?.getAttribute('data-action-card')).toBe('toString')
  expect(buttonByText(mount.container, en.dismiss)).toBeTruthy()
  await mount.dispose()
})

it('renders a registered body with the frame summary, the fold, its own translator and an action bound to the card', async () => {
  const seen: ActionCardBodyProps<never>[] = []
  const body = (h: Html.H<never>, body: ActionCardBodyProps<never>) => {
    seen.push(body)
    return h.div.children(
      body.Summary(h, { props: body.summary }),
      h.button.attr('type', 'button').on('click', () => { void body.act('start', { value: 'x' }); return undefined })
        .children(body.t('start' as never)),
      body.Folded(h, { props: { text: 'Long details', expandLabel: 'more', collapseLabel: 'less' } }),
    )
  }
  const bodies = new Map<string, RegisteredBody>([['test_action', { locale: 'testCard', render: (h, frame, t) => body(h, { ...frame, t }) }]])
  const value = props(bodies, { cardId, action: 'test_action', phase: 'running' })
  const mount = await mountComponent(ActionCard as never, value as never)
  expect(value.bind).toHaveBeenCalledWith('testCard')
  const card = cardRegion(mount.container)
  expect(card?.getAttribute('aria-label')).toBe('Counter')
  expect(card?.textContent).toContain('Keep my task count visible.')
  expect(card?.textContent).toContain('Long details')
  expect(seen.at(-1)).toMatchObject({ proposal, decision: { phase: 'running' }, sessionId: 'session-1', Folded: FoldedText })
  mount.container.querySelector<HTMLButtonElement>('button[type="button"]')!.click()
  await settle()
  expect(value.act).toHaveBeenCalledWith(cardId, 'start', { value: 'x' })
  await mount.dispose()
})

it('hands a registered body the fallback, which offers only Not now for a card the body cannot read', async () => {
  const bodies = new Map<string, RegisteredBody>([['test_action', { locale: 'testCard', render: (h, frame) => frame.Fallback(h, { props: frame.fallback }) }]])
  const value = props(bodies)
  const mount = await mountComponent(ActionCard as never, value as never)
  expect(cardRegion(mount.container)?.textContent).toContain('Keep my task count visible.')
  const dismiss = buttonByText(mount.container, en.dismiss)!
  dismiss.click()
  await settle()
  expect(value.act).toHaveBeenCalledWith(cardId, 'dismiss', undefined)
  await vi.waitFor(() => { expect(dismiss.hasAttribute('disabled')).toBe(false) })
  await mount.dispose()
})

it('offers only Not now for a card whose kind registered no body, and reports refusals and lost replies', async () => {
  const value = props(new Map(), undefined, true)
  const pending = Promise.withResolvers<ActionCardResult | undefined>()
  value.act = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('disconnected')).mockResolvedValueOnce({ status: 'unconfirmed', reason: 'closing' })
    .mockResolvedValueOnce({ status: 'accepted' })
  const mount = await mountComponent(ActionCard as never, value as never)
  expect(cardRegion(mount.container)?.textContent).toContain('Keep my task count visible.')
  const dismiss = buttonByText(mount.container, zh.dismiss)!
  dismiss.click()
  await settle()
  expect(dismiss.hasAttribute('disabled')).toBe(true)
  expect(value.act).toHaveBeenCalledWith(cardId, 'dismiss', undefined)
  pending.resolve({ status: 'refused', reason: 'unknown' })
  await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')?.textContent).toBe(zh.unavailable) })
  for (const message of [zh.transport, zh.transport, zh.unavailable]) {
    buttonByText(mount.container, zh.dismiss)!.click()
    await settle()
    await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')?.textContent).toBe(message) })
  }
  buttonByText(mount.container, zh.dismiss)!.click()
  await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')).toBeNull() })
  await mount.dispose()
})

it('dismisses a card through the fallback Not now when the Host records the dismissal without the card kind', async () => {
  const value = props()
  const mount = await mountComponent(ActionCard as never, value as never)
  const dismiss = buttonByText(mount.container, en.dismiss)!
  dismiss.click()
  await settle()
  expect(value.act).toHaveBeenCalledWith(cardId, 'dismiss', undefined)
  await vi.waitFor(() => { expect(dismiss.hasAttribute('disabled')).toBe(false) })
  expect(mount.container.querySelector('[role="alert"]')).toBeNull()
  await mount.dispose()
})

it.each([['dismissed', en.dismissed], ['finished', undefined]] as const)(
  'shows the fallback status of a %s card without actions', async (phase, text) => {
    const mount = await mountComponent(ActionCard as never, props(new Map(), { cardId, action: 'test_action', phase }) as never)
    expect(mount.container.querySelector('[role="status"]')?.textContent).toBe(text)
    expect(buttonByText(mount.container, en.dismiss)).toBeUndefined()
    await mount.dispose()
  })

it('only offers expansion for omitted text and preserves the full brief without layout measurement', async () => {
  vi.stubGlobal('ResizeObserver', undefined)
  const short = 'Keep my task count visible.\n\nPersist across conversations.\nVerify removal.'
  const mount = await mountComponent(FoldedText as never, { text: short, expandLabel: zh.expandBrief, collapseLabel: zh.collapseBrief })
  expect(buttonByText(mount.container, zh.expandBrief)).toBeUndefined()
  expect(mount.container.querySelector('p')?.textContent).toBe(short)
  // 129 wide graphemes (258 units) plus one narrow emoji fill the 260-unit budget; the next grapheme folds.
  const prefix = '计'.repeat(129) + '👩🏽‍💻'
  const long = prefix + '\n\n保留完整方案，点击创建后交给 Creator。'
  mount.setProps({ text: long, expandLabel: zh.expandBrief, collapseLabel: zh.collapseBrief })
  await settle()
  const expand = buttonByText(mount.container, zh.expandBrief)!
  const paragraph = document.getElementById(expand.getAttribute('aria-controls')!)!
  expect(paragraph.textContent).toBe(prefix + '…')
  expect(expand.getAttribute('aria-expanded')).toBe('false')
  expand.click()
  await settle()
  expect(buttonByText(mount.container, zh.collapseBrief)?.getAttribute('aria-expanded')).toBe('true')
  expect(paragraph.textContent).toBe(long)
  buttonByText(mount.container, zh.collapseBrief)!.click()
  await settle()
  expect(paragraph.textContent).toBe(prefix + '…')
  mount.setProps({ text: prefix, expandLabel: zh.expandBrief, collapseLabel: zh.collapseBrief })
  await settle()
  expect(buttonByText(mount.container, zh.expandBrief)).toBeUndefined()
  expect(paragraph.textContent).toBe(prefix)
  await mount.dispose()
})
