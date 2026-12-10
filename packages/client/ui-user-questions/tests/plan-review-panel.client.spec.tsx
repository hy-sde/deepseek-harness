// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { QuestionCardSnapshot } from '../src/client/contract/slots.ts'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import {
  createWaterfallRequest, PendingQuestion, planReviewOf, type QuestionComposerProps, type QuestionWait,
} from '../src/client/contract/slots.ts'
import { createQuestionDraftStore } from '../src/client/draft-store.ts'
import { QuestionComposer } from '../src/client/QuestionComposer.ts'
import { en, zh } from '../src/client/locales.ts'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'

afterEach(() => { document.body.replaceChildren() })

const SID = 's1' as SessionId

const seatOver = (dict: Record<string, string>, common: Record<string, string>): QuestionComposerProps['t'] =>
  (key => dict[key] ?? common[key] ?? key)

const PLAN = '# Ship the picker\n\n- read the store\n- render the rows\n'

/** The plan-mode request shape: one question, the plan as detail, approve named. */
const questions = (): QuestionWait['questions'] => [{
  id: 'plan-review',
  header: 'Plan review',
  question: 'Approve this plan and leave plan mode?',
  detail: PLAN,
  options: [
    { label: 'Approve', description: 'Leave plan mode; the plan is carried out from the next step.' },
    { label: 'Keep planning', description: 'Stay in plan mode; feedback goes back to the model.' },
  ],
  intent: { kind: 'plan-review', approve: 'Approve' },
}]

/** Pending waterfall fixture with observable Client response methods. */
function wait(items: QuestionWait['questions'] = questions()) {
  const carrier = new PendingQuestion(SID, items)
  const request = createWaterfallRequest(undefined, undefined, (channel) => { carrier.detachWaterfall(channel) })
  carrier.attachWaterfall(request.channel)
  const answer = vi.spyOn(carrier, 'answer')
  const cancel = vi.spyOn(carrier, 'dismiss')
  void request.result.catch(() => {})
  return { carrier, answer, cancel }
}

const decision = (label: string) => ({ answers: [{ id: 'plan-review', selected: [label] }] })

describe('planReviewOf', () => {
  it('narrows a plan-review request to its decision, options included', () => {
    expect(planReviewOf(questions())).toEqual({
      id: 'plan-review',
      question: 'Approve this plan and leave plan mode?',
      plan: PLAN,
      approve: { label: 'Approve', description: 'Leave plan mode; the plan is carried out from the next step.' },
      decline: { label: 'Keep planning', description: 'Stay in plan mode; feedback goes back to the model.' },
    })
  })

  it('retains the logged invocation so the review can reopen its exact plan', () => {
    const question = questions()[0]!
    const callId = 'plan-call' as ToolCallId
    const review = planReviewOf([{
      ...question,
      intent: { kind: 'plan-review', approve: 'Approve', callId },
    }])
    expect(review).toEqual({ ...planReviewOf([question]), callId })
  })

  it('leaves the decline absent when the asker offered approve alone', () => {
    const [question] = questions()
    const review = planReviewOf([{ ...question as object, options: [{ label: 'Approve' }] } as never])
    expect(review?.approve).toEqual({ label: 'Approve' })
    expect(review === undefined ? true : 'decline' in review).toBe(false)
  })

  it.each([
    ['a batch of more than one question', () => [...questions(), ...questions()]],
    ['no intent at all', () => [{ ...questions()[0] as object, intent: undefined }]],
    ['an intent without the plan as detail', () => [{ ...questions()[0] as object, detail: undefined }]],
    ['an intent whose approve names no option', () => [{
      ...questions()[0] as object, intent: { kind: 'plan-review', approve: 'Ship it' },
    }]],
    ['an intent with no options at all', () => [{ ...questions()[0] as object, options: undefined }]],
    // Two buttons cannot send a third label or a combination, and the generic
    // flow can: an intent never costs the user a reachable answer.
    ['a third option the card could not offer', () => [{
      ...questions()[0] as object,
      options: [{ label: 'Approve' }, { label: 'Keep planning' }, { label: 'Start over' }],
    }]],
    ['a multi-select decision', () => [{ ...questions()[0] as object, multiSelect: true }]],
  ])('declines %s, leaving the request to the generic flow', (_case, build) => {
    expect(planReviewOf(build() as never)).toBeUndefined()
  })

  it('declines an empty batch, which the generic flow reports as such', () => {
    expect(planReviewOf([])).toBeUndefined()
  })
})

describe('planReviewOf', () => {
  it('narrows a plan-review request to its decision, options included', () => {
    expect(planReviewOf(questions())).toEqual({
      id: 'plan-review',
      question: 'Approve this plan and leave plan mode?',
      plan: PLAN,
      approve: { label: 'Approve', description: 'Leave plan mode; the plan is carried out from the next step.' },
      decline: { label: 'Keep planning', description: 'Stay in plan mode; feedback goes back to the model.' },
    })
  })

  it('retains the logged invocation so the review can reopen its exact plan', () => {
    const question = questions()[0]!
    const callId = 'plan-call' as ToolCallId
    const review = planReviewOf([{
      ...question,
      intent: { kind: 'plan-review', approve: 'Approve', callId },
    }])
    expect(review).toEqual({ ...planReviewOf([question]), callId })
  })

  it('leaves the decline absent when the asker offered approve alone', () => {
    const [question] = questions()
    const review = planReviewOf([{ ...question as object, options: [{ label: 'Approve' }] } as never])
    expect(review?.approve).toEqual({ label: 'Approve' })
    expect(review === undefined ? true : 'decline' in review).toBe(false)
  })

  it.each([
    ['a batch of more than one question', () => [...questions(), ...questions()]],
    ['no intent at all', () => [{ ...questions()[0] as object, intent: undefined }]],
    ['an intent without the plan as detail', () => [{ ...questions()[0] as object, detail: undefined }]],
    ['an intent whose approve names no option', () => [{
      ...questions()[0] as object, intent: { kind: 'plan-review', approve: 'Ship it' },
    }]],
    ['an intent with no options at all', () => [{ ...questions()[0] as object, options: undefined }]],
    // Two buttons cannot send a third label or a combination, and the generic
    // flow can: an intent never costs the user a reachable answer.
    ['a third option the card could not offer', () => [{
      ...questions()[0] as object,
      options: [{ label: 'Approve' }, { label: 'Keep planning' }, { label: 'Start over' }],
    }]],
    ['a multi-select decision', () => [{ ...questions()[0] as object, multiSelect: true }]],
  ])('declines %s, leaving the request to the generic flow', (_case, build) => {
    expect(planReviewOf(build() as never)).toBeUndefined()
  })

  it('declines an empty batch, which the generic flow reports as such', () => {
    expect(planReviewOf([])).toBeUndefined()
  })
})

describe('PlanReviewPanel', () => {
  const card = createSnapshotStore<QuestionCardSnapshot | undefined>(undefined)
  const draftStore = createQuestionDraftStore().create(SID)

  async function mountComposer(matched: QuestionWait, renderSlot?: (h: unknown, key: string, owner: object) => unknown, t?: QuestionComposerProps['t']) {
    return mountComponent(QuestionComposer as never, {
      matched,
      store: draftStore,
      keyedSources: { questionCard: () => card },
      renderSlot: renderSlot ?? ((h: { span: { style(value: object): { children(): unknown } } }) => h.span.style({ display: 'contents' }).children()),
      t: t ?? seatOver(zh, commonZh),
    } as never)
  }

  function button(container: ParentNode, name: string): HTMLButtonElement | undefined {
    return [...container.querySelectorAll<HTMLButtonElement>('button')].find(candidate =>
      candidate.getAttribute('aria-label') === name || candidate.textContent === name)
  }

  function hasText(container: ParentNode, text: string): boolean {
    return [...container.querySelectorAll('*')].some(node => node.textContent === text)
  }

  it('passes distinct pending request identities to the preview action for unlogged reviews', async () => {
    const rendered = vi.fn<(key: string, owner: unknown) => void>()
    const renderSlot = (h: unknown, key: string, owner: object) => {
      rendered(key, owner)
      return (h as { span: { style(value: object): { children(): unknown } } }).span.style({ display: 'contents' }).children()
    }
    const first = wait()
    const second = wait()
    const mount = await mountComposer(first.carrier, renderSlot)
    expect(rendered).toHaveBeenLastCalledWith('conversation.plan-review.actions', {
      review: planReviewOf(first.carrier.questions), requestKey: first.carrier.key,
    })
    mount.setProps({
      matched: second.carrier,
      store: draftStore,
      keyedSources: { questionCard: () => card },
      renderSlot,
      t: seatOver(zh, commonZh),
    } as never)
    await settle()
    expect(rendered).toHaveBeenLastCalledWith('conversation.plan-review.actions', {
      review: planReviewOf(second.carrier.questions), requestKey: second.carrier.key,
    })
    expect(first.carrier.key).not.toBe(second.carrier.key)
    expect(first.answer).not.toHaveBeenCalled()
    expect(second.answer).not.toHaveBeenCalled()
    await mount.dispose()
  })

  it('shows the plan title and summary above two review actions', async () => {
    const { carrier } = wait()
    const mount = await mountComposer(carrier)
    expect(mount.container.querySelector('[data-plan-review-key]')?.getAttribute('data-plan-review-key')).toBe(carrier.key)
    expect(hasText(mount.container, zh['plan.header'])).toBe(true)
    expect(mount.container.querySelector('[data-plan-review-key] [data-state="warning"]')).not.toBeNull()
    expect(mount.container.querySelector('h3')?.textContent).toBe('Ship the picker')
    expect(hasText(mount.container, 'read the store')).toBe(true)
    expect(mount.container.querySelectorAll('button')).toHaveLength(2)
    expect(hasText(mount.container, 'render the rows')).toBe(false)
    expect(mount.container.querySelector('[data-plan-review-scroll]')).toBeNull()
    expect(mount.container.querySelector('[aria-label="Approve this plan and leave plan mode?"]')).toBeTruthy()
    expect(hasText(mount.container, '1 / 1')).toBe(false)
    expect(mount.container.querySelector('[role="radio"]')).toBeNull()
    expect(hasText(mount.container, zh['action.skip'])).toBe(false)
    expect(mount.container.querySelector('[role="textbox"]')).toBeNull()
    await mount.dispose()
  })

  it('extracts a plain summary and keeps a heading-only plan compact', async () => {
    const question = questions()[0]!
    const detail = '# **Release** plan\n\nReview the [changes](https://example.com) before **shipping**.\n\n## Steps\n- Build'
    const { carrier } = wait([{ ...question, detail }])
    const mount = await mountComposer(carrier)
    expect(mount.container.querySelector('h3')?.textContent).toBe('Release plan')
    expect(hasText(mount.container, 'Review the changes before shipping.')).toBe(true)
    expect(mount.container.querySelector('a')).toBeNull()
    const onlyTitle = wait([{ ...question, detail: '# Plan without a summary' }])
    mount.setProps({
      matched: onlyTitle.carrier, store: draftStore, keyedSources: { questionCard: () => card },
      renderSlot: () => null, t: seatOver(zh, commonZh),
    } as never)
    await settle()
    expect(mount.container.querySelector('h3')?.textContent).toBe('Plan without a summary')
    expect(mount.container.querySelector('[data-plan-review-key] p')).toBeNull()
    const paragraph = wait([{ ...question, detail: 'A single paragraph plan.' }])
    mount.setProps({
      matched: paragraph.carrier, store: draftStore, keyedSources: { questionCard: () => card },
      renderSlot: () => null, t: seatOver(zh, commonZh),
    } as never)
    await settle()
    const matches = [...mount.container.querySelectorAll('*')].filter(node => node.children.length === 0 && node.textContent === 'A single paragraph plan.')
    expect(matches).toHaveLength(1)
    await mount.dispose()
  })

  it('answers with the asker\'s approve label and keeps its description as the tooltip', async () => {
    const { carrier, answer } = wait()
    const response = Promise.withResolvers<undefined>()
    answer.mockReturnValue(response.promise)
    const mount = await mountComposer(carrier)
    const approve = button(mount.container, zh['plan.approve'])!
    expect(approve.getAttribute('title')).toBe('Leave plan mode; the plan is carried out from the next step.')
    approve.click()
    await settle()
    expect(answer).toHaveBeenCalledWith(decision('Approve'))
    expect(mount.container.querySelector('[data-plan-review-key] [data-state="ongoing"]')).not.toBeNull()
    expect(mount.container.querySelector('[data-plan-review-key] section')?.getAttribute('aria-busy')).toBe('true')
    expect(button(mount.container, zh['plan.approve'])!.hasAttribute('disabled')).toBe(true)
    expect(button(mount.container, zh['plan.discuss'])!.hasAttribute('disabled')).toBe(true)
    button(mount.container, zh['plan.approve'])!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
    expect(answer).toHaveBeenCalledTimes(1)
    response.resolve(undefined)
    await settle()
    await mount.dispose()
  })

  it('hides a continued plan decision after steering its reply', async () => {
    const carrier = new PendingQuestion(SID, questions(), 'continued-plan' as ToolCallId)
    const answer = vi.fn(async () => true)
    const hide = vi.fn()
    carrier.attachRpc({ answer })
    carrier.attachSeat({ hide })
    carrier.setState('continued')
    const mount = await mountComposer(carrier)
    button(mount.container, zh['plan.approve'])!.click()
    await vi.waitFor(() => { expect(hide).toHaveBeenCalledOnce() })
    expect(button(mount.container, zh['plan.approve'])!.hasAttribute('disabled')).toBe(false)
    expect(answer).toHaveBeenCalledOnce()
    await mount.dispose()
  })

  it('reports a sent plan reply when hiding its panel fails', async () => {
    const carrier = new PendingQuestion(SID, questions(), 'continued-plan-hide-error' as ToolCallId)
    const answer = vi.fn(async () => true)
    carrier.attachRpc({ answer })
    carrier.attachSeat({ hide: () => { throw new Error('hide failed') } })
    carrier.setState('continued')
    const mount = await mountComposer(carrier)
    button(mount.container, zh['plan.approve'])!.click()
    await vi.waitFor(() => { expect(hasText(mount.container, zh['status.sent'])).toBe(true) })
    expect(answer).toHaveBeenCalledOnce()
    await mount.dispose()
  })

  it('dismisses the request so the composer returns for a plain message', async () => {
    const { carrier, cancel, answer } = wait()
    const mount = await mountComposer(carrier)
    button(mount.container, zh['plan.discuss'])!.click()
    await vi.waitFor(() => { expect(cancel).toHaveBeenCalledWith() })
    expect(answer).not.toHaveBeenCalled()
    await mount.dispose()
  })

  it('omits the tooltip for an option carrying no description', async () => {
    const { carrier } = wait([{
      ...questions()[0] as object,
      options: [{ label: 'Approve' }, { label: 'Keep planning' }],
    }] as never)
    const mount = await mountComposer(carrier)
    expect(button(mount.container, zh['plan.approve'])!.hasAttribute('title')).toBe(false)
    await mount.dispose()
  })

  it('hides the decline action when the asker offered approve alone', async () => {
    const { carrier } = wait([{
      ...questions()[0] as object, options: [{ label: 'Approve' }],
    }] as never)
    const mount = await mountComposer(carrier)
    expect(button(mount.container, zh['plan.decline'])).toBeUndefined()
    expect(button(mount.container, zh['plan.approve'])).toBeTruthy()
    await mount.dispose()
  })

  it('re-arms the actions and says why when the decision does not land', async () => {
    const { carrier, answer } = wait()
    answer.mockRejectedValue(new Error('question response rejected: not-pending'))
    const mount = await mountComposer(carrier)
    button(mount.container, zh['plan.approve'])!.click()
    await vi.waitFor(() => { expect(hasText(mount.container, 'question response rejected: not-pending')).toBe(true) })
    const failure = [...mount.container.querySelectorAll('*')].find(node => node.textContent === 'question response rejected: not-pending')!
    expect(failure.closest('[role="status"]')).not.toBeNull()
    expect(button(mount.container, zh['plan.approve'])!.hasAttribute('disabled')).toBe(false)
    button(mount.container, zh['plan.approve'])!.click()
    await vi.waitFor(() => { expect(answer).toHaveBeenCalledTimes(2) })
    await mount.dispose()
  })

  it('reports a non-Error transport failure as its stringified value', async () => {
    const { carrier, cancel } = wait()
    cancel.mockRejectedValue('socket gone')
    const mount = await mountComposer(carrier)
    button(mount.container, zh['plan.discuss'])!.click()
    await vi.waitFor(() => { expect(hasText(mount.container, 'socket gone')).toBe(true) })
    await mount.dispose()
  })

  it('carries the same decision surface in English', async () => {
    const { carrier } = wait()
    const mount = await mountComposer(carrier, undefined, seatOver(en, commonEn))
    expect(hasText(mount.container, 'Plan review')).toBe(true)
    expect(button(mount.container, 'Approve')).toBeTruthy()
    expect(button(mount.container, 'Refuse')).toBeUndefined()
    expect(button(mount.container, 'Request changes')).toBeTruthy()
    await mount.dispose()
  })
})
