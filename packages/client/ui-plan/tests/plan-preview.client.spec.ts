// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { ConversationNodeAssembler, type TurnLocation } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionLiveEventEntry } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ChatNode, ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import { ChatSnapshotBuilder, chatViewDefinition } from '../../ui-chat/src/client/conversation-nodes/chat-snapshot-builder.ts'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { en, zh } from '../src/client/locales.ts'
import { PlanCards, PlanReviewOpen } from '../src/client/PlanCard.ts'
import { PlanPreview, PlanTitle } from '../src/client/PlanPreview.ts'
import { planAddress, parsePlanAddress, submittedPlan } from '../src/client/plan.ts'
import { reviewPreviewAddress, isReviewPreviewAddress } from '../src/client/review-preview.ts'
import { planDefinition } from '../src/client/plan-definition.ts'
import { createPlanReviewStore } from '../src/client/review-store.ts'

/** A mounted component, released after each test. */
interface Mount {
  readonly container: HTMLElement
  dispose(): Promise<void>
}

const mounts: Mount[] = []

afterEach(async () => {
  for (const view of mounts.splice(0).reverse()) await view.dispose()
  document.body.replaceChildren()
})

/** Mount one native component with its data props and track it for release. */
async function mount(component: unknown, props: object): Promise<Awaited<ReturnType<typeof mountComponent>>> {
  const view = await mountComponent(component as never, props as never)
  mounts.push(view)
  return view
}

const markdown = '# Keep this plan\n\n## Goal\n\n- Review\n- Implement'

/**
 * Hand a chat collection to the mount as a bare observable. The test runtime
 * binds a keyed source by duck type and takes any source carrying a `read`
 * member for an atom, which the builder's turn collections do; this adapter
 * keeps the source's identity and drops that member.
 */
const bareSources = new WeakMap<object, object>()
function bare(source: { getSnapshot(): unknown; subscribe(listener: () => void): () => void }): object {
  const seen = bareSources.get(source)
  if (seen !== undefined) return seen
  const wrapped = { getSnapshot: (): unknown => source.getSnapshot(), subscribe: (listener: () => void) => source.subscribe(listener) }
  bareSources.set(source, wrapped)
  return wrapped
}

const call = { type: 'tool/call', seq: 12, data: { turn: 1, name: 'exit_plan_mode', callId: 'call:1', arguments: JSON.stringify({ plan: markdown }) } }
const plan = submittedPlan(call)!
const target = { session: { kind: 'session' as const, sessionId: 'session / 中文' as SessionId }, callId: plan.callId }
const t = makeTranslate(en, commonEn)

/** Plan cards over one fixed collection, resolved through the injected Turn keyed source. */
function cardsProps(plans: readonly (typeof plan)[], extra: object = {}) {
  return { turn: { turn: 1 }, t, openPlan: vi.fn(),
    keyedSources: { plans: () => createSnapshotStore<readonly (typeof plan)[]>(plans) },
    ...extra,
  }
}

/** The review opener's props share: one pending review over its Session store. */
function reviewProps(
  review: { plan: string; callId?: typeof plan.callId },
  openReview: (review: never, requestKey: string) => void,
  store: ReturnType<ReturnType<typeof createPlanReviewStore>['create']>,
  onScreen: () => SessionId | undefined = () => target.session.sessionId,
) {
  return { review, requestKey: 'question:1', t, openReview, actions: store.actions, store,
    sources: { sidebarMounted: createSnapshotStore<SessionId | undefined>(onScreen()) },
  }
}

/** Preview props over a tab-info store and one resource snapshot per address. */
function previewProps(
  tabInfo: () => { tab: { title: string; navigation: { address: string; params?: unknown } } } | undefined,
  resource: (address: string) => object | undefined = () => undefined,
  dictionary = en,
) {
  return { t: makeTranslate(dictionary, commonEn),
    sources: { tabInfo: createSnapshotStore(tabInfo()) },
    keyedSources: { resource: (address: string) => resource(address) },
  }
}

const status = (container: ParentNode) => container.querySelector('[role="status"]')
const headings = (container: ParentNode) => [...container.querySelectorAll('h1, h2, h3')]
const buttons = (container: ParentNode) => [...container.querySelectorAll('button')]

describe('submitted plan identity', () => {
  it('reads native, running PTC, and settled PTC calls', () => {
    expect(plan).toEqual({ callId: 'call:1', title: 'Keep this plan', markdown })
    for (const type of ['tool/ptc-dispatch-start', 'tool/ptc-dispatch']) {
      expect(submittedPlan({ type, data: { name: 'exit_plan_mode', subCallId: 'call:1', arguments: { plan: markdown } } })).toEqual(plan)
    }
  })
  it.each([
    { type: 'user/message', data: call.data },
    { type: 'tool/call', data: null },
    { type: 'tool/call', data: [] },
    { type: 'tool/call', data: { ...call.data, name: 'read' } },
    { type: 'tool/call', data: { ...call.data, callId: '' } },
    { type: 'tool/call', data: { ...call.data, arguments: {} } },
    { type: 'tool/call', data: { ...call.data, arguments: '{' } },
    { type: 'tool/call', data: { ...call.data, arguments: 'null' } },
    { type: 'tool/call', data: { ...call.data, arguments: '{"plan":42}' } },
    { type: 'tool/call', data: { ...call.data, arguments: '{"plan":"no title"}' } },
  ])('leaves malformed or unrelated input to its existing renderer: %j', (event) => {
    expect(submittedPlan(event)).toBeUndefined()
  })
  it('round-trips opaque identifiers and refuses malformed addresses', () => {
    expect(parsePlanAddress(planAddress(target))).toEqual(target)
    for (const mode of ['one-shot', 'continuable'] as const) {
      const child = { session: { kind: 'subagent' as const, parentSessionId: target.session.sessionId, childSessionId: 'child / 中文' as SessionId, mode }, callId: plan.callId }
      expect(parsePlanAddress(planAddress(child))).toEqual(child)
    }
    for (const address of ['file:///plan.md', 'dsh-resource://plan/s/c/extra', 'dsh-resource://plan/s/%XX', 'dsh-resource://plan/s/c?text=x',
      'dsh-resource://plan//c', 'dsh-resource://plan/subagent/p/c/invalid/call', 'dsh-resource://plan/subagent/p/c/one-shot']) {
      expect(parsePlanAddress(address)).toBeUndefined()
    }
  })
  it('keeps a settled PTC update correlated with its existing card', () => {
    expect(planDefinition.match(call as never)).toEqual({ id: plan.callId, role: 'start' })
    const event = { type: 'tool/ptc-dispatch', data: { name: 'exit_plan_mode', subCallId: plan.callId, arguments: { plan: markdown } } }
    expect(planDefinition.match(event as never)).toEqual({ id: plan.callId, role: 'update' })
    const context = { key: 'plan', id: plan.callId, state: plan, start: { event: { seq: 12 }, location: { kind: 'unresolved' } } }
    expect(planDefinition.buildViewNode!(context as never)).toMatchObject({ visibility: 'hidden', anchorSeq: 12, data: plan })
    expect(planDefinition.buildViewNode!({ ...context, state: undefined, start: undefined, matches: [] } as never)).toBeNull()
  })
  it('retains the submitted version and recovers a cropped PTC start from settlement', () => {
    expect(planDefinition.match({ type: 'user/message', data: {} } as never)).toBeNull()
    const state = planDefinition.start({} as never, { event: call } as never, {} as never)
    expect(state).toEqual(plan)
    expect(planDefinition.update({ state } as never, {} as never)).toBe(state)
    const settled = { event: { type: 'tool/ptc-dispatch', seq: 21, data: { name: 'exit_plan_mode', subCallId: plan.callId, arguments: { plan: markdown } } }, location: { kind: 'unresolved' } }
    expect(planDefinition.buildViewNode!({ key: 'plan', id: plan.callId, matches: [settled] } as never)).toMatchObject({ anchorSeq: 21, data: plan })
  })
})

it('projects native and PTC submissions into their resolved turns without duplicate cards', async () => {
  const assembler = new ConversationNodeAssembler(
    { entries: () => [planDefinition], fallbackEntry: () => undefined },
    { entries: () => [chatViewDefinition] },
  )
  const events = [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'step/start', data: { turn: 1, step: 1 } },
    call,
    { type: 'tool/call', data: { turn: 1, step: 1, callId: 'root', name: 'run_code', arguments: '{}' } },
    { type: 'tool/ptc-dispatch-start', data: {
      rootCallId: 'root', parentCallId: 'root', subCallId: 'ptc', name: 'exit_plan_mode', arguments: { plan: markdown },
    } },
    { type: 'tool/ptc-dispatch', data: {
      rootCallId: 'root', parentCallId: 'root', subCallId: 'ptc', name: 'exit_plan_mode', arguments: { plan: markdown },
      isError: false, content: [],
    } },
    { type: 'turn/end', data: { turn: 1 } },
    { type: 'turn/start', data: { turn: 2 } },
    { ...call, data: { ...call.data, turn: 2, callId: 'next-turn' } },
    { type: 'turn/end', data: { turn: 2 } },
  ]
  const entries = events.map((event, index) => ({
    type: 'event', event: { ...event, seq: index + 1, time: index },
  })) as SessionLiveEventEntry[]
  assembler.replaceWindow(entries, false)
  assembler.activateTarget('chat')
  const snapshot = assembler.snapshot('chat') as ChatSnapshot
  expect(snapshot.order).toEqual([])
  expect(snapshot.nodes.values()).toHaveLength(3)
  const props = { turn: { turn: 1 }, t, openPlan: vi.fn(),
    keyedSources: { plans: (turn: string) => bare(snapshot.nodes.turnDataSource(Number(turn), 'submitted-plan')) },
  }
  const view = await mount(PlanCards, props)
  expect(view.container.querySelectorAll('[data-plan-card]')).toHaveLength(2)
  view.setProps({ ...props, turn: { turn: 2 } })
  await settle()
  expect(view.container.querySelector('[data-plan-card]')?.getAttribute('data-plan-card')).toBe('next-turn')
  assembler.replaceWindow(entries.filter((_, index) => index !== 4), true)
  expect((assembler.snapshot('chat') as ChatSnapshot).nodes.values()).toHaveLength(3)
})

it('updates plan cards only for their Turn’s plan data and preserves invocation order across paging', async () => {
  const builder = new ChatSnapshotBuilder()
  const timeline = builder.empty.timeline
  const store = builder.empty.nodes
  const source = store.turnDataSource(1, 'submitted-plan')
  const turn = (id: number): TurnLocation => ({
    turn: id, start: undefined, end: undefined, status: 'unknown', steps: [],
    data: { get: () => undefined, source: () => createSnapshotStore(undefined) },
  })
  const node = (id: string, seq: number, owner = 1): ChatNode<'submitted-plan'> => ({
    key: id, id, kind: 'submitted-plan', target: 'chat', anchorSeq: seq,
    location: { kind: 'turn', turn: turn(owner) }, visibility: 'hidden',
    data: { ...plan, callId: id as typeof plan.callId, title: id },
  })
  const first = node('First plan', 10)
  const second = node('Second plan', 20)
  builder.replace({ nodes: [second, first, node('Other Turn', 30, 2)], timeline })
  builder.publish()
  expect(store.turnDataSource(1, 'submitted-plan')).toBe(source)
  expect(source.getSnapshot()).toEqual([first.data, second.data])
  const changed = vi.fn()
  const unsubscribe = source.subscribe(changed)
  const openPlan = vi.fn()
  const props = {
    turn: turn(1), t, openPlan,
    keyedSources: { plans: () => bare(store.turnDataSource(1, 'submitted-plan')) },
  }
  const view = await mount(PlanCards, props)
  try {
    const original = source.getSnapshot()
    builder.apply({ upserts: [
      node('Another Turn’s plan', 40, 2),
      { ...first, location: { kind: 'turn', turn: turn(1) } },
      { ...node('unrelated', 50), kind: 'unrelated-test-kind' },
    ], timeline })
    builder.publish()
    await settle()
    expect(changed).not.toHaveBeenCalled()
    expect(source.getSnapshot()).toBe(original)
    expect(buttons(view.container)).toHaveLength(2)

    const earlier = node('Earlier plan', 5)
    builder.apply({ upserts: [earlier], timeline })
    builder.publish()
    await settle()
    expect(changed).toHaveBeenCalledOnce()
    expect(source.getSnapshot()).toEqual([earlier.data, first.data, second.data])
    expect(buttons(view.container).map(button => button.getAttribute('data-plan-card')))
      .toEqual(['Earlier plan', 'First plan', 'Second plan'])
    fireEvent.click(buttons(view.container)[0]!)
    await settle()
    expect(openPlan).toHaveBeenCalledWith(earlier.data.callId)

    builder.apply({ upserts: [{ ...first, location: { kind: 'turn', turn: turn(2) } }], timeline })
    builder.publish()
    await settle()
    expect(source.getSnapshot()).toEqual([earlier.data, second.data])

    builder.replace({ nodes: [], timeline })
    builder.publish()
    await settle()
    expect(source.getSnapshot()).toEqual([])
    expect(view.container.querySelector('[data-plan-artifacts]')).toBeNull()
  } finally {
    unsubscribe()
  }
})

describe('plan entry points and document', () => {
  it('opens the exact persistent card in either locale', async () => {
    for (const dictionary of [en, zh]) {
      const openPlan = vi.fn()
      const view = await mount(PlanCards, { ...cardsProps([plan], { openPlan }), t: makeTranslate(dictionary, commonEn), seq: 30 })
      expect(openPlan).not.toHaveBeenCalled()
      expect(view.container.textContent).toContain(dictionary['preview.action'])
      expect(view.container.textContent).not.toContain('Implement')
      fireEvent.click(buttons(view.container)[0]!)
      await settle()
      expect(openPlan).toHaveBeenCalledWith(plan.callId)
      expect(view.container.textContent).toContain(plan.title)
      await view.dispose()
    }
  })

  it('renders the supplied invocation order and removes cards when the collection empties', async () => {
    const revised = { ...plan, callId: 'call:2' as typeof plan.callId, title: 'Second plan' }
    const plans = [plan, revised, { ...revised, callId: 'call:3' as typeof plan.callId }]
    const openPlan = vi.fn()
    const view = await mount(PlanCards, cardsProps(plans, { openPlan }))
    expect(buttons(view.container).map(button => button.textContent)).toEqual([
      expect.stringContaining(plan.title), expect.stringContaining(revised.title), expect.stringContaining(revised.title),
    ])
    fireEvent.click(buttons(view.container)[1]!)
    await settle()
    expect(openPlan).toHaveBeenCalledWith('call:2')
    view.setProps(cardsProps([], { openPlan, t }))
    await settle()
    expect(view.container.querySelector('[data-plan-artifacts]')).toBeNull()
  })

  it.each([true, false])('opens once, preserves manual closure, and reopens a review (logged: %s)', async (logged) => {
    const openReview = vi.fn()
    const store = createPlanReviewStore().create()
    const review = { plan: markdown, ...(logged ? { callId: plan.callId } : {}) }
    const props = reviewProps(review, openReview, store)
    const first = await mount(PlanReviewOpen, props)
    expect(openReview).toHaveBeenCalledExactlyOnceWith(review, 'question:1')
    first.setProps(props)
    await settle()
    expect(openReview).toHaveBeenCalledTimes(1)
    await first.dispose()
    // The store remembers the identity, so a remount opens nothing.
    const second = await mount(PlanReviewOpen, props)
    expect(openReview).toHaveBeenCalledTimes(1)
    fireEvent.click(buttons(second.container)[0]!)
    await settle()
    expect(openReview).toHaveBeenCalledTimes(2)
    // A distinct pending request opens on its own mount.
    const revised = { plan: '# Revised', ...(logged ? { callId: 'call:2' } : {}) }
    const third = await mount(PlanReviewOpen, { ...props, review: revised, requestKey: 'question:2' })
    expect(openReview).toHaveBeenLastCalledWith(revised, 'question:2')
    expect(openReview).toHaveBeenCalledTimes(3)
    await third.dispose()
    await second.dispose()
    const other = createPlanReviewStore().create()
    await mount(PlanReviewOpen, { ...props, actions: other.actions, store: other })
    expect(openReview).toHaveBeenCalledTimes(4)
  })

  it('waits for a Session on screen before opening automatically, then opens once', async () => {
    // A retained Sidebar can hold the review while no Session is on screen.
    const openReview = vi.fn()
    const store = createPlanReviewStore().create()
    const mounted = createSnapshotStore<SessionId | undefined>(undefined)
    const review = { plan: markdown, callId: plan.callId }
    const props = { ...reviewProps(review, openReview, store, () => undefined),
      sources: { sidebarMounted: mounted },
    }
    const view = await mount(PlanReviewOpen, props)
    expect(openReview).not.toHaveBeenCalled()
    expect(store.getSnapshot().opened).toEqual({})
    // The manual opener stays available without a Session on screen; the service decides what to do.
    fireEvent.click(buttons(view.container)[0]!)
    await settle()
    expect(openReview).toHaveBeenCalledTimes(1)
    mounted.set(target.session.sessionId)
    await settle()
    expect(openReview).toHaveBeenCalledTimes(2)
    expect(store.getSnapshot().opened).toEqual({ [`call:${plan.callId}`]: true })
    mounted.set(undefined)
    await settle()
    mounted.set(target.session.sessionId)
    await settle()
    expect(openReview).toHaveBeenCalledTimes(2)
  })

  it('renders temporary Markdown and reports expired navigation after reload', async () => {
    const address = reviewPreviewAddress(target.session.sessionId, 'window:question:1')
    expect(isReviewPreviewAddress(address)).toBe(true)
    expect(isReviewPreviewAddress(planAddress(target))).toBe(false)
    const props = previewProps(() => ({ tab: { title: 'Plan', navigation: { address, params: { planReview: { title: plan.title, markdown } } } } }))
    const view = await mount(PlanPreview, props)
    expect(headings(view.container).map(heading => heading.textContent)).toContain(plan.title)
    expect(view.container.textContent).toContain('Implement')
    const title = await mount(PlanTitle, props)
    expect(title.container.textContent).toContain(plan.title)
    view.setProps(previewProps(() => ({ tab: { title: 'Plan', navigation: { address } } })))
    await settle()
    expect(status(view.container)?.textContent).toBe(en['preview.expired'])
    title.setProps(previewProps(() => ({ tab: { title: 'Plan', navigation: { address } } })))
    await settle()
    expect(title.container.textContent).toContain('Plan')
    view.setProps(previewProps(() => ({ tab: { title: 'Plan', navigation: { address, params: { line: 2 } } } })))
    await settle()
    expect(status(view.container)?.textContent).toBe(en['preview.expired'])
  })

  it('shows restored Markdown and its heading as the tab title', async () => {
    const resource = createSnapshotStore<object>({ status: 'live', value: plan })
    const props = previewProps(() => ({ tab: { title: 'Plan', navigation: { address: planAddress(target) } } }), () => resource)
    const view = await mount(PlanPreview, props)
    expect(headings(view.container).map(heading => heading.textContent)).toContain(plan.title)
    expect(view.container.querySelectorAll('li')).toHaveLength(2)
    await view.dispose()
    const title = await mount(PlanTitle, props)
    expect(title.container.textContent).toContain(plan.title)
  })

  it('keeps a tab label while history loads', async () => {
    const props = previewProps(() => ({ tab: { title: 'Plan', navigation: { address: planAddress(target) } } }),
      () => createSnapshotStore<object>({ status: 'loading' }))
    const title = await mount(PlanTitle, props)
    expect(title.container.textContent).toContain('Plan')
  })

  it.each([en, zh])('localizes plan failures and unavailable providers', async (dictionary) => {
    const address = planAddress(target)
    const tabInfo = () => ({ tab: { title: 'Plan', navigation: { address } } })
    const view = await mount(PlanPreview, previewProps(tabInfo, () => createSnapshotStore<object>({ status: 'loading' }), dictionary))
    expect(status(view.container)?.textContent).toBe(dictionary['preview.loading'])
    view.setProps(previewProps(tabInfo, () => undefined, dictionary))
    await settle()
    expect(status(view.container)?.textContent).toBe(dictionary['preview.unavailable'])
    for (const [code, message] of [
      ['plan/invalid-address', dictionary['preview.invalidAddress']],
      ['plan/not-found', dictionary['preview.notFound']],
      ['plan/read-failed', 'connection lost'],
      ['session/not-found', 'connection lost'],
    ] as const) {
      const failure = { status: 'failed', failure: { code, message: 'connection lost' } }
      view.setProps(previewProps(tabInfo, () => createSnapshotStore<object>(failure), dictionary))
      await settle()
      expect(status(view.container)?.textContent).toBe(dictionary['preview.failed'] + message)
    }
  })
})
