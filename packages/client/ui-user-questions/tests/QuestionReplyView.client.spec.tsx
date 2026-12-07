// @vitest-environment jsdom
/** Settled question batches: paired copy, clipboard confirmation, and the Chat node wrapper. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { ja, zh } from '../src/client/locales.ts'
import { QuestionReplyBubble, QuestionReplyView } from '../src/client/QuestionReplyView.ts'
import type { QuestionReplyData } from '../src/client/question-reply.ts'

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (originalClipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard')
  else Object.defineProperty(navigator, 'clipboard', originalClipboard)
})

const t = makeTranslate(zh)
const data = {
  callId: 'call-reply',
  outcome: 'answered',
  questions: [{
    id: 'goal', question: 'What should we build?', header: 'What should we build?',
  }],
  answers: [{ id: 'goal', selected: ['A dashboard'] }],
  text: '{"questions":[],"answers":[]}',
  time: 1,
} satisfies QuestionReplyData

/** Mount the bubble body through the same view function the node wrapper calls. */
const BubbleFrame = Html.component({
  name: 'QuestionReplyBubbleFrame',
  props: componentProps<{ data: QuestionReplyData; t: typeof t }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => QuestionReplyBubble(h, h.props.data, h.props.t),
})

async function mountBubble(reply: QuestionReplyData, translate = t) {
  return mountComponent(BubbleFrame as never, { data: reply, t: translate } as never)
}

function countText(container: ParentNode, text: string): number {
  return [...container.querySelectorAll('*')].filter(node => node.textContent === text && node.children.length === 0).length
}

function hasText(container: ParentNode, text: string): boolean {
  return [...container.querySelectorAll('*')].some(node => node.textContent === text)
}

function button(container: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(candidate => candidate.getAttribute('aria-label') === name)
}

async function flushCopy(): Promise<void> {
  await settle()
  await Promise.resolve()
  await Promise.resolve()
}

describe('QuestionReplyView', () => {
  it('names answered batches in Japanese', async () => {
    const mount = await mountBubble(data, makeTranslate(ja))
    expect(mount.container.querySelector('[role="group"][aria-label="質問と回答"]')).toBeTruthy()
    await mount.dispose()
  })

  it('shows paired questions and answers immediately without auxiliary option content', async () => {
    const mount = await mountBubble(data)
    expect(countText(mount.container, 'What should we build?')).toBe(1)
    expect(countText(mount.container, 'A dashboard')).toBe(1)
    expect(hasText(mount.container, 'Choose the first milestone.')).toBe(false)
    expect(hasText(mount.container, 'A focused web surface.')).toBe(false)
    expect(hasText(mount.container, 'A CLI')).toBe(false)
    expect(mount.container.querySelector('[aria-label*="展开问题详情"]')).toBeNull()
    expect(button(mount.container, 'copy')).toBeTruthy()
    expect(/\d{2}:\d{2}/.test(mount.container.textContent ?? '')).toBe(true)
    await mount.dispose()
  })

  it('copies the question with its answer, then confirms the write', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const mount = await mountBubble(data)

    button(mount.container, 'copy')!.click()
    await settle()
    expect(writeText).toHaveBeenCalledWith('What should we build?\n回答：A dashboard')
    await vi.waitFor(() => { expect(button(mount.container, 'copied')).toBeTruthy() })
    button(mount.container, 'copied')!.click()
    expect(writeText).toHaveBeenCalledTimes(1)
    await mount.dispose()
  })

  it('renders through the conversation.chat.node slot with the same bubble', async () => {
    const mount = await mountComponent(QuestionReplyView as never, {
      node: {
        key: 'reply:1', id: 'msg-1', kind: 'question-reply', target: 'chat', anchorSeq: 7,
        location: { kind: 'session' }, visibility: 'visible', data,
      },
      t,
    } as never)
    const group = mount.container.querySelector('[role="group"][aria-label="问题与回答"]')
    expect(group?.getAttribute('data-question-reply')).toBe('call-reply')
    await mount.dispose()
  })

  it('shows a distinct header, marks an unanswered question skipped, and falls back to the raw text', async () => {
    const distinct = await mountBubble({
      ...data,
      questions: [
        { id: 'goal', question: 'What should we build?', header: 'Goal' },
        { id: 'notes', question: 'Any notes?' },
      ],
      answers: [{ id: 'goal', selected: [], custom: '  ' }],
    })
    expect(hasText(distinct.container, 'Goal')).toBe(true)
    expect(hasText(distinct.container, 'None')).toBe(false)
    expect(countText(distinct.container, '已跳过')).toBe(2)
    await distinct.dispose()

    const raw = await mountBubble({ ...data, questions: [], answers: [], text: 'raw reply text' })
    expect(hasText(raw.container, 'raw reply text')).toBe(true)
    await raw.dispose()
  })

  it('keeps the copy affordance quiet when the clipboard refuses, ignores a click while confirmed, and resets after a second', async () => {
    vi.useFakeTimers()
    try {
      const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
      const mount = await mountBubble(data)

      button(mount.container, 'copy')!.click()
      await flushCopy()
      expect(button(mount.container, 'copy')).toBeTruthy()

      button(mount.container, 'copy')!.click()
      await flushCopy()
      button(mount.container, 'copied')!.click()
      expect(writeText).toHaveBeenCalledTimes(2)

      await vi.advanceTimersByTimeAsync(1000)
      expect(button(mount.container, 'copy')).toBeTruthy()
      await mount.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('ignores repeated pending copies and does not schedule feedback after unmount', async () => {
    vi.useFakeTimers()
    try {
      let finish!: () => void
      const writeText = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
      const mount = await mountBubble(data)
      button(mount.container, 'copy')!.click()
      await settle()
      button(mount.container, 'copy')!.click()
      await settle()
      expect(writeText).toHaveBeenCalledTimes(1)
      await mount.dispose()
      finish()
      await Promise.resolve()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('clears the confirmation timer when the bubble unmounts', async () => {
    vi.useFakeTimers()
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) },
      })
      const mount = await mountBubble(data)
      button(mount.container, 'copy')!.click()
      await flushCopy()
      expect(button(mount.container, 'copied')).toBeTruthy()
      await mount.dispose()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('copies the complete visible question and answer', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const mount = await mountBubble(data)
    button(mount.container, 'copy')!.click()
    await settle()
    expect(writeText).toHaveBeenCalledWith('What should we build?\n回答：A dashboard')
    await mount.dispose()
  })
})
