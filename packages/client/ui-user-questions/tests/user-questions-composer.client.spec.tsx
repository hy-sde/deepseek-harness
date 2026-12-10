// @vitest-environment jsdom
/**
 * The generic question card as the native renderer draws it: drafts, paging,
 * copy expansion, timed waits, the read-only review of a settled call, and the
 * Session draft store all reach the DOM through one mounted component.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AskUserQuestionAnswerItem } from '@deepseek-ai/dsh-user-questions/types'
import {
  createWaterfallRequest, PendingQuestion, type QuestionComposerProps, type QuestionWait,
} from '../src/client/contract/slots.ts'
import { createQuestionDraftStore } from '../src/client/draft-store.ts'
import { QuestionComposer, parseRecommendedLabel } from '../src/client/QuestionComposer.ts'
import { en, zh } from '../src/client/locales.ts'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'

const SID = 's1' as SessionId

const seatOver = (dict: Record<string, string>, common: Record<string, string>): QuestionComposerProps['t'] =>
  ((key: string, params?: Record<string, unknown>) => {
    const template = dict[key] ?? common[key] ?? key
    return params === undefined
      ? template
      : template.replace(/\{(\w+)\}/g, (match, name: string) =>
        name in params ? String(params[name]) : match)
  }) as QuestionComposerProps['t']

const mounts: ComponentMount[] = []
let draftInstance: ReturnType<ReturnType<typeof createQuestionDraftStore>['create']>

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

beforeEach(() => {
  localStorage.clear()
  draftInstance = createQuestionDraftStore().create(SID)
})

/* ---- native queries over the mounted card ---- */

/** The accessible name a native view states: its `aria-label`, else its text. */
function nameOf(element: Element): string {
  return element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''
}

function matchesName(element: Element, name: string | RegExp | undefined): boolean {
  if (name === undefined) return true
  const accessible = nameOf(element)
  return typeof name === 'string' ? accessible === name : name.test(accessible)
}

/** Every element with this role, optionally narrowed by accessible name. */
function roles(root: ParentNode, role: string, name?: string | RegExp): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(`[role="${role}"]`)].filter(element => matchesName(element, name))
}

/** The one element with this role and name, or undefined while the view draws none. */
const role = (root: ParentNode, kind: string, name?: string | RegExp): HTMLElement | undefined =>
  roles(root, kind, name)[0]

function required(element: HTMLElement | null | undefined, what: string): HTMLElement {
  if (element === null || element === undefined) throw new Error(`the view draws no ${what}`)
  return element
}

/** The leaf element carrying exactly this text. */
function text(root: ParentNode, value: string): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>('*')].find(element =>
    element.children.length === 0 && element.textContent === value)
}

/** A button whose label or copy is this name. */
function button(root: ParentNode, name: string): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>('button')].find(element => matchesName(element, name))
}

const field = (root: ParentNode, placeholder: string): HTMLTextAreaElement =>
  required(root.querySelector<HTMLTextAreaElement>(`textarea[placeholder="${placeholder}"]`), `field "${placeholder}"`) as HTMLTextAreaElement

/** The mounted card's question region, named by its heading. */
const region = (root: ParentNode, question: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>('section')].find(section =>
    text(root, question) !== undefined && section.getAttribute('aria-labelledby') === text(root, question)?.id)

/* ---- rendering interactions ---- */

/** Drain the renderer through the several passes a command needs to mount and render. */
async function flush(): Promise<void> {
  await settle()
  await settle()
  await settle()
}

/** Whether the card carries this copy, alone or inside a longer label. */
function contains(root: ParentNode, value: string): boolean {
  return [...root.querySelectorAll<HTMLElement>('*')].some(element => element.textContent?.includes(value) === true)
}

function type(element: HTMLTextAreaElement, value: string): void {
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

function press(element: Element, init: KeyboardEventInit = {}): boolean {
  return element.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }))
}

/** Mount one request through the production props the composer reads. */
async function mount(
  matched: PendingQuestion,
  t: QuestionComposerProps['t'] = seatOver(zh, commonZh),
  over: Partial<Record<string, unknown>> = {},
): Promise<ComponentMount> {
  const props = {
    matched,
    store: new SnapshotAtoms().of(draftInstance),
    actions: draftInstance.actions,
    keyedSources: { questionCard: () => matched },
    renderSlot: () => null,
    t,
    ...over,
  }
  const view = await mountComponent(QuestionComposer as never, props as never)
  mounts.push(view)
  return view
}

const QUESTIONS: PendingQuestion['questions'] = [
  {
    id: 'profile', header: '偏好', question: '选择候选人类型',
    detail: '按当前空缺岗位的优先级选择。',
    options: [
      { label: '工程落地型 (Recommended)', description: '优先工程交付。' },
      { label: '研究潜力型', description: '优先研究能力。' },
    ],
  },
  {
    id: 'detail', question: '补充你的要求',
  },
  {
    id: 'signals', question: '选择重要信号（可多选）', multiSelect: true,
    options: [{ label: '系统设计' }, { label: '代码质量' }, { label: '产品判断' }],
  },
]

/** Pending waterfall fixture with observable Client response methods. */
function wait(questions: PendingQuestion['questions'] = QUESTIONS, deadline?: number) {
  const carrier = new PendingQuestion(SID, questions)
  const request = createWaterfallRequest(deadline, undefined, (channel) => { carrier.detachWaterfall(channel) })
  carrier.attachWaterfall(request.channel)
  const answer = vi.spyOn(carrier, 'answer')
  const dismiss = vi.spyOn(carrier, 'dismiss')
  void request.result.catch(() => {})
  return { carrier, answer, dismiss }
}

const answerBatch = (answers: object[]) => ({ answers })

describe('QuestionComposer', () => {
  it('a blocking request shows no wait status before or after the first edit, exactly as before timed questions', async () => {
    // The blocking card never carried a countdown, so there is nothing for a
    // held or frozen label to describe; the header keeps only the question and its two controls.
    const { carrier } = wait()
    const view = await mount(carrier)
    const status = () => view.container.querySelector('[class*="waitStatus"]')

    expect(status()).toBeNull()
    expect(text(view.container, '会一直等你回答')).toBeUndefined()
    required(role(view.container, 'radio', '工程落地型'), 'option radio').click()
    await settle()
    // The surface holds focus and the answer is edited: either way the wait is
    // suspended, which is what the blocking card shows by drawing no status.
    expect(carrier.snapshot().waitState).not.toBe('counting')
    expect(carrier.snapshot().countdown).toBeUndefined()
    expect(status()).toBeNull()
    expect(text(view.container, '会一直等你回答')).toBeUndefined()
    expect(button(view.container, '慢慢回答')).toBeUndefined()
    expect(button(view.container, '放弃整组问题')).toBeTruthy()
  })

  it('keeps a recommended default selected without pausing a timed wait', async () => {
    const { carrier } = wait(QUESTIONS, Date.now() + 30_000)
    try {
      const view = await mount(carrier)
      expect(required(role(view.container, 'radio', '工程落地型'), 'recommended radio').getAttribute('aria-checked')).toBe('true')
      expect(carrier.snapshot().countdown?.running).toBe(true)

      required(button(view.container, '下一题'), 'next control').click()
      await settle()
      await view.dispose()
      mounts.splice(mounts.indexOf(view), 1)
      const remounted = await mount(carrier)
      expect(carrier.snapshot().countdown?.running).toBe(true)
      expect(text(remounted.container, '2 / 3')).toBeTruthy()
    } finally {
      carrier.timeout()
    }
  })

  it('starts every recommended choice of a multi-select question selected', async () => {
    const { carrier, answer } = wait([{
      id: 'checks', question: 'Which checks?', multiSelect: true,
      options: [{ label: 'Unit (Recommended)' }, { label: 'Lint' }, { label: 'Types（推荐）' }],
    }])
    const view = await mount(carrier)
    expect(required(role(view.container, 'checkbox', 'Unit'), 'Unit checkbox').getAttribute('aria-checked')).toBe('true')
    expect(required(role(view.container, 'checkbox', 'Lint'), 'Lint checkbox').getAttribute('aria-checked')).toBe('false')
    expect(required(role(view.container, 'checkbox', 'Types'), 'Types checkbox').getAttribute('aria-checked')).toBe('true')

    press(required(role(view.container, 'checkbox', 'Lint'), 'Lint checkbox'), { key: 'Enter' })
    await settle()
    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'checks', selected: ['Unit (Recommended)', 'Types（推荐）'] },
    ]))
  })

  it('keeps several recommended multi-select defaults without pausing a timed wait', async () => {
    const { carrier } = wait([
      {
        id: 'checks', question: 'Which checks?', multiSelect: true,
        options: [{ label: 'Unit (Recommended)' }, { label: 'Lint' }, { label: 'Types (Recommended)' }],
      },
      { id: 'note', question: 'Anything else?' },
    ], Date.now() + 30_000)
    try {
      const view = await mount(carrier)
      required(button(view.container, '下一题'), 'next control').click()
      await settle()
      await view.dispose()
      mounts.splice(mounts.indexOf(view), 1)
      const remounted = await mount(carrier)
      expect(carrier.snapshot().countdown?.running).toBe(true)
      required(button(remounted.container, '上一题'), 'previous control').click()
      await settle()
      expect(required(role(remounted.container, 'checkbox', 'Unit'), 'Unit checkbox').getAttribute('aria-checked')).toBe('true')
      expect(required(role(remounted.container, 'checkbox', 'Types'), 'Types checkbox').getAttribute('aria-checked')).toBe('true')
    } finally {
      carrier.timeout()
    }
  })

  it('starts only a recommended first choice of a single-select question selected', async () => {
    const { carrier } = wait([
      { id: 'first', question: 'First?', options: [{ label: 'A (Recommended)' }, { label: 'B (Recommended)' }] },
      { id: 'later', question: 'Later?', options: [{ label: 'C' }, { label: 'D (Recommended)' }] },
    ])
    const view = await mount(carrier)
    expect(required(role(view.container, 'radio', 'A'), 'A radio').getAttribute('aria-checked')).toBe('true')
    expect(required(role(view.container, 'radio', 'B'), 'B radio').getAttribute('aria-checked')).toBe('false')

    required(button(view.container, '下一题'), 'next control').click()
    await settle()
    expect(required(role(view.container, 'radio', 'C'), 'C radio').getAttribute('aria-checked')).toBe('false')
    expect(required(role(view.container, 'radio', 'D'), 'D radio').getAttribute('aria-checked')).toBe('false')
  })

  it('treats Enter on an unselected option as submit, without selecting it', async () => {
    const { carrier, answer } = wait([{
      id: 'mode', question: 'Which mode?', options: [{ label: 'Alpha' }, { label: 'Beta' }],
    }])
    const view = await mount(carrier)
    const option = required(role(view.container, 'radio', 'Alpha'), 'Alpha radio')
    press(option, { key: 'Enter' })
    await settle()
    expect(option.getAttribute('aria-checked')).toBe('false')
    expect(required(view.container.querySelector('[role="status"]'), 'status line').textContent).toBe('请先完成这道问题。')
    expect(answer).not.toHaveBeenCalled()
  })

  it('collects single, custom, and multi-select answers before one batch submit', async () => {
    const { carrier, answer } = wait()
    const view = await mount(carrier)

    expect(text(view.container, '偏好')).toBeTruthy()
    expect(text(view.container, '1 / 3')).toBeTruthy()
    expect(text(view.container, '推荐')).toBeTruthy()
    expect(text(view.container, '工程落地型')).toBeTruthy()
    const chosen = required(role(view.container, 'radio', '工程落地型'), 'recommended radio')
    expect(chosen.getAttribute('aria-checked')).toBe('true')
    const detail = required(text(view.container, '按当前空缺岗位的优先级选择。'), 'question detail')
    const scrollRegion = detail.closest('[data-question-scroll]')
    expect(scrollRegion).toBeTruthy()
    expect(scrollRegion?.contains(required(text(view.container, '选择候选人类型'), 'question heading'))).toBe(true)
    expect(scrollRegion?.contains(chosen)).toBe(true)
    expect(scrollRegion?.contains(required(button(view.container, '下一题'), 'next control'))).toBe(false)
    chosen.click()
    await settle()

    expect(text(view.container, '2 / 3')).toBeTruthy()
    // detail is per-question: the second question carries none.
    expect(text(view.container, '按当前空缺岗位的优先级选择。')).toBeUndefined()
    expect(button(view.container, '填写答案')).toBeUndefined()
    const custom = field(view.container, '输入你的答案')
    type(custom, '要能独立排查线上问题')
    await settle()
    press(custom, { key: 'Enter' })
    await settle()

    expect(text(view.container, '3 / 3')).toBeTruthy()
    // The model's question text renders verbatim — no marker filtering.
    expect(text(view.container, '选择重要信号（可多选）')).toBeTruthy()
    required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').click()
    await settle()
    required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').click()
    await settle()
    required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').click()
    await settle()
    required(role(view.container, 'checkbox', '代码质量'), 'code-quality checkbox').click()
    await settle()
    const multiCustom = field(view.container, '输入你的答案')
    type(multiCustom, '沟通能力')
    await settle()
    required(role(view.container, 'checkbox', '产品判断'), 'product-judgment checkbox').click()
    await settle()
    expect(required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').getAttribute('aria-checked')).toBe('true')
    expect(required(role(view.container, 'checkbox', '代码质量'), 'code-quality checkbox').getAttribute('aria-checked')).toBe('true')
    expect(field(view.container, '输入你的答案').value).toBe('沟通能力')
    // Hold the answer in flight so the submitting state stays observable.
    const pending = Promise.withResolvers<undefined>()
    answer.mockReturnValue(pending.promise)
    press(field(view.container, '输入你的答案'), { key: 'Enter' })
    await flush()

    // The domain face encoded the whole batch into one carrier envelope.
    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'profile', selected: ['工程落地型 (Recommended)'] },
      { id: 'detail', selected: [], custom: '要能独立排查线上问题' },
      { id: 'signals', selected: ['系统设计', '代码质量', '产品判断'], custom: '沟通能力' },
    ]))
    expect(required(button(view.container, '正在提交…'), 'submitting control').hasAttribute('disabled')).toBe(true)
    pending.resolve(undefined)
  })

  it('expands long copy in place without choosing an option', async () => {
    const description = 'Remove the experimental client from every shipped template and require an explicit profile install.'
    const { carrier } = wait([{
      id: 'release', question: 'How should the release graph change?',
      options: [
        { label: 'Explicit install', description },
        { label: 'Optional bundle' },
        { label: 'Empty description', description: '' },
        { label: 'Whitespace description', description: '   ' },
      ],
    }])
    const view = await mount(carrier)

    // CSS shows each toggle only while its copy overflows; every candidate is rendered.
    const heading = required(text(view.container, 'How should the release graph change?'), 'question heading')
    const [questionToggle, descriptionToggle, ...rest] = [...view.container.querySelectorAll<HTMLElement>('button')]
      .filter(element => nameOf(element) === '展开')
    expect(rest).toHaveLength(0)
    if (questionToggle === undefined || descriptionToggle === undefined) throw new Error('Both copy toggles must render')
    expect(questionToggle.getAttribute('aria-describedby')).toBe(heading.id)
    expect(questionToggle.getAttribute('aria-controls')).toBe(heading.id)
    const option = required(role(view.container, 'radio', 'Explicit install'), 'option radio')
    const copy = required(text(view.container, description), 'option description')
    expect(option.getAttribute('aria-describedby')).toBe(copy.id)
    expect(descriptionToggle.getAttribute('aria-controls')).toBe(copy.id)
    expect(descriptionToggle.getAttribute('aria-describedby')).toBe(copy.id)
    expect(descriptionToggle.getAttribute('aria-expanded')).toBe('false')

    descriptionToggle.click()
    await settle()
    expect(descriptionToggle.getAttribute('aria-expanded')).toBe('true')
    expect(descriptionToggle.getAttribute('aria-label')).toBe('收起')
    expect(copy.closest('[data-option-row]')?.hasAttribute('data-expanded')).toBe(true)
    expect(text(view.container, description)).toBe(copy)
    expect(option.getAttribute('aria-checked')).toBe('false')
    expect(questionToggle.getAttribute('aria-expanded')).toBe('false')

    questionToggle.click()
    await settle()
    expect(questionToggle.getAttribute('aria-expanded')).toBe('true')
    expect(questionToggle.getAttribute('aria-label')).toBe('收起')
    expect(heading.parentElement?.hasAttribute('data-expanded')).toBe(true)
    questionToggle.click()
    await settle()
    descriptionToggle.click()
    await settle()
    expect(heading.parentElement?.hasAttribute('data-expanded')).toBe(false)
    expect(copy.closest('[data-option-row]')?.hasAttribute('data-expanded')).toBe(false)
    const openers = [...view.container.querySelectorAll<HTMLElement>('button')].filter(element => nameOf(element) === '展开')
    expect(openers).toEqual([questionToggle, descriptionToggle])
  })

  it('keeps one scrolling surface while the paged question and its copy change', async () => {
    const firstDescription = 'First question detail that was expanded.'
    const secondDescription = 'Second question detail that was expanded next.'
    const { carrier } = wait([
      {
        id: 'first', question: 'First question?',
        options: [{ label: 'Continue', description: firstDescription }],
      },
      {
        id: 'second', question: 'Second question?',
        options: [{ label: 'Continue', description: secondDescription }],
      },
    ])
    const view = await mount(carrier)

    expect(region(view.container, 'First question?')).toBeTruthy()
    const firstScroll = required(text(view.container, 'First question?'), 'question heading').closest('[data-question-scroll]') as HTMLElement
    for (const toggle of [...view.container.querySelectorAll<HTMLElement>('button')].filter(element => nameOf(element) === '展开')) {
      toggle.click()
      await settle()
    }
    expect([...view.container.querySelectorAll<HTMLElement>('button')]
      .filter(element => nameOf(element) === '收起')
      .map(toggle => toggle.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
    const firstDescriptionId = required(text(view.container, firstDescription), 'first description').id
    required(role(view.container, 'radio', 'Continue'), 'Continue radio').click()
    await settle()

    const secondScroll = required(text(view.container, 'Second question?'), 'question heading').closest('[data-question-scroll]') as HTMLElement
    expect(region(view.container, 'First question?')).toBeUndefined()
    expect(region(view.container, 'Second question?')).toBeTruthy()
    // The card pages inside one surface rather than remounting it.
    expect(secondScroll).toBe(firstScroll)
    // The first question's copy leaves the card with it.
    expect(text(view.container, firstDescription)).toBeUndefined()
    const descriptionToggle = [...view.container.querySelectorAll<HTMLElement>('button')]
      .filter(element => nameOf(element) === '收起')[1]
    const controls = required(descriptionToggle, 'description toggle').getAttribute('aria-controls')
    expect(controls).not.toBe(firstDescriptionId)
    expect(document.getElementById(controls ?? '')?.textContent).toBe(secondDescription)
  })

  it('follows the shared question position another Session surface moves', async () => {
    const { carrier } = wait([
      { id: 'first', question: 'First question?', options: [{ label: 'Continue', description: 'First detail.' }] },
      { id: 'second', question: 'Second question?', options: [{ label: 'Continue', description: 'Second detail.' }] },
    ])
    const view = await mount(carrier)
    const [, descriptionToggle] = [...view.container.querySelectorAll<HTMLElement>('button')].filter(element => nameOf(element) === '展开')
    required(descriptionToggle, 'description toggle').click()
    await settle()
    expect(button(view.container, '收起')).toBeTruthy()

    // Another surface of the same Session moves the shared question position.
    const blank = { selected: [], custom: '', skipped: false }
    draftInstance.actions.replace(carrier.key, { index: 1, drafts: [blank, blank] })
    await settle()

    expect(region(view.container, 'First question?')).toBeUndefined()
    expect(region(view.container, 'Second question?')).toBeTruthy()
  })

  it('renders plan detail through the shared assistant Markdown primitive', async () => {
    const { carrier } = wait([{
      id: 'plan',
      question: '批准这个计划吗？',
      detail: '# 实施计划\n\n- **先验证**现状\n- 修改 `QuestionComposer`',
      options: [{ label: '批准' }],
    }])
    const view = await mount(carrier)

    expect(text(view.container, '实施计划')).toBeTruthy()
    expect(view.container.querySelector('strong')?.textContent).toBe('先验证')
    expect(view.container.querySelector('code')?.textContent).toBe('QuestionComposer')
    expect(view.container.querySelectorAll('li')).toHaveLength(2)
  })

  it('skips individual questions without discarding earlier answers', async () => {
    const { carrier, answer } = wait()
    const view = await mount(carrier)

    expect(required(role(view.container, 'radio', '工程落地型'), 'recommended radio').getAttribute('aria-checked')).toBe('true')
    expect(required(button(view.container, '下一题'), 'next control').hasAttribute('disabled')).toBe(false)
    required(role(view.container, 'radio', '研究潜力型'), 'second radio').click()
    await settle()
    expect(text(view.container, '2 / 3')).toBeTruthy()
    required(button(view.container, '跳过'), 'skip control').click()
    await settle()
    expect(text(view.container, '3 / 3')).toBeTruthy()
    required(button(view.container, '跳过'), 'skip control').click()
    await settle()

    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'profile', selected: ['研究潜力型'] },
      { id: 'detail', selected: [] },
      { id: 'signals', selected: [] },
    ]))
  })

  it('keeps IME Enter inside the custom input until composition finishes', async () => {
    const { carrier, answer } = wait()
    const view = await mount(carrier)

    required(role(view.container, 'radio', '研究潜力型'), 'second radio').click()
    await settle()
    const custom = field(view.container, '输入你的答案')
    type(custom, '中文输入')
    await settle()

    press(custom, { key: 'Enter', isComposing: true })
    await settle()
    expect(text(view.container, '2 / 3')).toBeTruthy()
    expect(answer).not.toHaveBeenCalled()

    press(custom, { key: 'Enter', keyCode: 229 })
    await settle()
    expect(text(view.container, '2 / 3')).toBeTruthy()
    expect(answer).not.toHaveBeenCalled()

    press(custom, { key: 'Enter' })
    await settle()
    expect(text(view.container, '3 / 3')).toBeTruthy()
  })

  it('shows the inline custom input, reports missing answers, and supports pager navigation', async () => {
    const { carrier, answer } = wait()
    const view = await mount(carrier)

    expect(field(view.container, '输入你的答案')).toBeTruthy()
    required(role(view.container, 'radio', '工程落地型'), 'recommended radio').click()
    await settle()
    const emptyCustom = field(view.container, '输入你的答案')
    press(emptyCustom, { key: 'Enter', shiftKey: true })
    await settle()
    expect(text(view.container, '2 / 3')).toBeTruthy()
    press(emptyCustom, { key: 'Enter' })
    await settle()
    expect(text(view.container, '请选择一个选项或填写自定义答案。')).toBeTruthy()

    required(button(view.container, '下一题'), 'next control').click()
    await settle()
    required(role(view.container, 'checkbox', '产品判断'), 'product-judgment checkbox').click()
    await settle()
    required(button(view.container, '提交'), 'submit control').click()
    await settle()
    expect(text(view.container, '请先完成这道问题。')).toBeTruthy()
    expect(text(view.container, '2 / 3')).toBeTruthy()
    required(button(view.container, '上一题'), 'previous control').click()
    await settle()
    expect(text(view.container, '1 / 3')).toBeTruthy()
    expect(answer).not.toHaveBeenCalled()
  })

  it('answers over multiple lines: both fields grow with the draft and keep Shift+Enter a newline', async () => {
    const { carrier, answer } = wait()
    const view = await mount(carrier)

    // Both question shapes answer into a textarea, so the engine soft-wraps a
    // long answer and Shift+Enter breaks the line natively.
    const inline = field(view.container, '输入你的答案')
    expect(inline.tagName).toBe('TEXTAREA')

    const multiline = '第一行\n第二行'
    type(inline, multiline)
    await settle()
    // The hidden height ruler carries the draft plus the trailing newline the
    // textarea's own last line needs, so the box is as tall as the answer.
    expect(inline.previousElementSibling?.textContent).toBe(`${multiline}\n`)
    // Shift+Enter belongs to the field, never to the flow.
    press(inline, { key: 'Enter', shiftKey: true })
    await settle()
    expect(text(view.container, '1 / 3')).toBeTruthy()

    press(field(view.container, '输入你的答案'), { key: 'Enter' })
    await settle()
    const optionless = field(view.container, '输入你的答案')
    expect(optionless.tagName).toBe('TEXTAREA')
    type(optionless, multiline)
    await settle()
    expect(field(view.container, '输入你的答案').previousElementSibling?.textContent).toBe(`${multiline}\n`)
    press(field(view.container, '输入你的答案'), { key: 'Enter', shiftKey: true })
    await settle()
    expect(text(view.container, '2 / 3')).toBeTruthy()

    press(field(view.container, '输入你的答案'), { key: 'Enter' })
    await settle()
    required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').click()
    await settle()
    required(button(view.container, '提交'), 'submit control').click()
    await settle()
    // Line breaks reach the model verbatim: nothing along the way flattens them.
    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'profile', selected: [], custom: multiline },
      { id: 'detail', selected: [], custom: multiline },
      { id: 'signals', selected: ['系统设计'] },
    ]))
  })

  it('surfaces cancellation failures and re-arms the controls', async () => {
    const { carrier, dismiss } = wait()
    dismiss
      .mockRejectedValueOnce(new Error('第一次取消失败'))
      .mockRejectedValueOnce(new Error('第二次取消失败'))
    const view = await mount(carrier)

    required(button(view.container, '放弃整组问题'), 'cancel control').click()
    await vi.waitFor(async () => {
      await settle()
      expect(text(view.container, '第一次取消失败')).toBeTruthy()
    })
    expect(required(button(view.container, '跳过'), 'skip control').hasAttribute('disabled')).toBe(false)

    required(button(view.container, '放弃整组问题'), 'cancel control').click()
    await vi.waitFor(async () => {
      await settle()
      expect(text(view.container, '第二次取消失败')).toBeTruthy()
    })
  })

  it('surfaces answer rejection and resets local drafts for a different request', async () => {
    const first = wait()
    const view = await mount(first.carrier)

    required(role(view.container, 'radio', '研究潜力型'), 'second radio').click()
    await settle()
    expect(text(view.container, '2 / 3')).toBeTruthy()
    const second = wait()
    second.answer
      .mockRejectedValueOnce(new Error('网络中断'))
      .mockRejectedValueOnce('字符串错误')
    view.setProps({
      matched: second.carrier,
      store: new SnapshotAtoms().of(draftInstance),
      actions: draftInstance.actions,
      keyedSources: { questionCard: () => second.carrier },
      renderSlot: () => null,
      t: seatOver(zh, commonZh),
    } as never)
    await settle()
    expect(required(role(view.container, 'radio', '研究潜力型'), 'second radio').getAttribute('aria-checked')).toBe('false')

    required(role(view.container, 'radio', '工程落地型'), 'recommended radio').click()
    await settle()
    const custom = field(view.container, '输入你的答案')
    type(custom, 'x')
    await settle()
    press(field(view.container, '输入你的答案'), { key: 'Enter' })
    await settle()
    required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').click()
    await settle()
    required(button(view.container, '提交'), 'submit control').click()
    await settle()
    expect(second.answer).toHaveBeenNthCalledWith(1, answerBatch([
      { id: 'profile', selected: ['工程落地型 (Recommended)'] },
      { id: 'detail', selected: [], custom: 'x' },
      { id: 'signals', selected: ['系统设计'] },
    ]))
    await vi.waitFor(async () => {
      await settle()
      expect(text(view.container, '网络中断')).toBeTruthy()
    })
    expect(required(button(view.container, '提交'), 'submit control').hasAttribute('disabled')).toBe(false)

    required(button(view.container, '提交'), 'submit control').click()
    await vi.waitFor(async () => {
      await settle()
      expect(text(view.container, '字符串错误')).toBeTruthy()
    })
  })

  it('renders chrome copy through the English dictionary', async () => {
    const { carrier } = wait([{ id: 'detail', question: '补充你的要求' }])
    const view = await mount(carrier, seatOver(en, commonEn))
    expect(button(view.container, 'Dismiss all questions')).toBeTruthy()
    expect(button(view.container, 'Skip')).toBeTruthy()
    expect(field(view.container, 'Type your answer')).toBeTruthy()
  })

  it('restores the current page and drafts after the strict Session entry remounts', async () => {
    const pending = wait()
    const view = await mount(pending.carrier)
    required(role(view.container, 'radio', '研究潜力型'), 'second radio').click()
    await settle()
    const custom = field(view.container, '输入你的答案')
    type(custom, '保留这段草稿')
    await settle()
    expect(text(view.container, '2 / 3')).toBeTruthy()

    await view.dispose()
    mounts.splice(mounts.indexOf(view), 1)
    const remounted = await mount(pending.carrier)

    expect(text(remounted.container, '2 / 3')).toBeTruthy()
    expect(field(remounted.container, '输入你的答案').value).toBe('保留这段草稿')
    required(button(remounted.container, '上一题'), 'previous control').click()
    await settle()
    expect(required(role(remounted.container, 'radio', '研究潜力型'), 'second radio').getAttribute('aria-checked')).toBe('true')
  })
})

describe('PendingQuestion domain face', () => {
  it('exposes its Client render identity and scoped request values', () => {
    const question = new PendingQuestion(SID, QUESTIONS)
    expect(question.key).toMatch(/^question:[0-9a-f]{32}:\d+$/)
    expect(new PendingQuestion(SID, QUESTIONS).key).not.toBe(question.key)
    expect(question.sessionId).toBe(SID)
    expect(question.questions).toBe(QUESTIONS)
  })

  it('does not restore an old unnamed request draft into a new card', async () => {
    draftInstance.actions.replace('question:1', {
      index: 7,
      drafts: [{ selected: ['stale'], custom: '', skipped: false }],
    })
    const question = new PendingQuestion(SID, QUESTIONS)
    const view = await mount(question)

    expect(question.key).not.toBe('question:1')
    expect(text(view.container, '1 / 3')).toBeTruthy()
    expect(text(view.container, 'stale')).toBeUndefined()
  })

  it('ignores persisted progress that no longer matches the question batch', async () => {
    const carrier = new PendingQuestion(SID, QUESTIONS, brandString<ToolCallId>('stale-progress'))
    draftInstance.actions.replace(carrier.key, { index: 7, drafts: [] })

    const view = await mount(carrier)

    expect(text(view.container, QUESTIONS[0]!.question)).toBeTruthy()
    expect(text(view.container, `1 / ${String(QUESTIONS.length)}`)).toBeTruthy()
  })

  it('collapses the card to the header strip and expands it back', async () => {
    const { carrier } = wait()
    const view = await mount(carrier)
    // Expanded: the option list is visible.
    expect(role(view.container, 'radiogroup')).toBeTruthy()
    // Collapse: options leave the tree; the title and minimize toggle stay.
    required(button(view.container, zh['nav.minimize'] as string), 'minimize toggle').click()
    await settle()
    expect(role(view.container, 'radiogroup')).toBeUndefined()
    expect(text(view.container, '选择候选人类型')).toBeTruthy()
    // Expand: the options return (the toggle label flips while collapsed).
    required(button(view.container, zh['nav.maximize'] as string), 'maximize toggle').click()
    await settle()
    expect(role(view.container, 'radiogroup')).toBeTruthy()
    // Expanded again: the toggle reports expanded and the option list is back.
    expect(required(button(view.container, zh['nav.minimize'] as string), 'minimize toggle').getAttribute('aria-expanded')).toBe('true')
  })

  it('keeps the collapse toggle out of the cancel path and preserves drafts across collapse', async () => {
    const { carrier, answer } = wait()
    const view = await mount(carrier)
    required(role(view.container, 'radio', '工程落地型'), 'recommended radio').click()
    await settle()
    // Single-select auto-advances to the second question; collapse and expand
    // must not lose either the picked option or the current position.
    required(button(view.container, zh['nav.minimize'] as string), 'minimize toggle').click()
    await settle()
    required(button(view.container, zh['nav.maximize'] as string), 'maximize toggle').click()
    await settle()
    const custom = field(view.container, '输入你的答案')
    type(custom, '要能独立排查线上问题')
    await settle()
    // Re-expanding brings the answer field back into the card with its draft,
    // and the native card focuses that field again.
    expect(field(view.container, '输入你的答案').value).toBe('要能独立排查线上问题')
    expect(document.activeElement).toBe(field(view.container, '输入你的答案'))
    required(button(view.container, '下一题'), 'next control').click()
    await settle()
    required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').click()
    await settle()
    required(button(view.container, '提交'), 'submit control').click()
    await settle()
    expect(answer).toHaveBeenCalledWith(answerBatch([
      { id: 'profile', selected: ['工程落地型 (Recommended)'] },
      { id: 'detail', custom: '要能独立排查线上问题', selected: [] },
      { id: 'signals', selected: ['系统设计'] },
    ]))
  })
})

describe('parseRecommendedLabel', () => {
  it('recognizes English and Chinese suffixes without changing ordinary labels', () => {
    expect(parseRecommendedLabel('Fast (Recommended)')).toEqual({ label: 'Fast', recommended: true })
    expect(parseRecommendedLabel('稳妥（推荐）')).toEqual({ label: '稳妥', recommended: true })
    expect(parseRecommendedLabel('稳妥 (推荐)')).toEqual({ label: '稳妥', recommended: true })
    expect(parseRecommendedLabel('Plain')).toEqual({ label: 'Plain', recommended: false })
  })
})

const TIMED: PendingQuestion['questions'] = [{
  id: 'scope', question: '选择范围', options: [{ label: '仅工具' }, { label: '全部' }],
}]

/** A timed card as the Remote Event listener builds it: waterfall channel with a Client-decided deadline. */
function timedCard(deadline: number, callId = brandString<ToolCallId>('ask-timed')) {
  const carrier = new PendingQuestion(SID, TIMED, callId)
  const request = createWaterfallRequest(deadline, undefined, (channel) => { carrier.detachWaterfall(channel) })
  carrier.attachWaterfall(request.channel)
  void request.result.catch(() => {})
  return { carrier, request }
}

describe('timed card', () => {
  it.each([true, false])('does not autofocus before claiming and respects manual focus until readiness: %s', async (stillFocused) => {
    vi.useFakeTimers()
    const carrier = new PendingQuestion(SID, [{ id: 'free', question: '补充说明' }], brandString<ToolCallId>('claiming'))
    const request = createWaterfallRequest(Date.now() + 2_000, undefined,
      (channel) => { carrier.detachWaterfall(channel) })
    try {
      const view = await mount(carrier)
      const input = field(view.container, '输入你的答案')
      expect(document.activeElement).not.toBe(input)

      input.focus()
      if (!stillFocused) input.blur()
      carrier.attachWaterfall(request.channel)
      await settle()
      expect(carrier.snapshot().countdown).toEqual({ remainingMs: 2_000, running: !stillFocused })
      if (stillFocused) {
        await vi.advanceTimersByTimeAsync(5_000)
        await settle()
        expect(carrier.snapshot().channel).toBe('waterfall')
        input.blur()
        await settle()
        expect(carrier.snapshot().countdown).toEqual({ remainingMs: 2_000, running: true })
      }
    } finally {
      request.channel.resolve({ answers: [{ id: 'free', selected: [] }] })
      await request.result
      carrier.close()
      vi.useRealTimers()
    }
  })

  it('pauses a pristine countdown while the answer surface has focus and resumes its remainder on blur', async () => {
    vi.useFakeTimers()
    try {
      const { carrier, request } = timedCard(Date.now() + 2_000)
      let settled = false
      void request.result.then(() => { settled = true }, () => { settled = true })
      const view = await mount(carrier)
      const option = required(role(view.container, 'radio', '仅工具'), 'first option')

      option.focus()
      await settle()
      expect(carrier.snapshot()).toMatchObject({ waitState: 'focused', countdown: { running: false } })
      expect(contains(view.container, '已暂停')).toBe(true)
      await vi.advanceTimersByTimeAsync(5_000)
      await settle()
      expect(settled).toBe(false)

      option.blur()
      await settle()
      expect(carrier.snapshot()).toMatchObject({ waitState: 'counting' })
      await vi.advanceTimersByTimeAsync(2_100)
      await settle()
      expect(settled).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the first edited draft indefinite and restores that choice after remount', async () => {
    vi.useFakeTimers()
    try {
      const first = timedCard(Date.now() + 1_000)
      let firstSettled = false
      void first.request.result.then(() => { firstSettled = true }, () => { firstSettled = true })
      const view = await mount(first.carrier)

      required(role(view.container, 'radio', '仅工具'), 'first option').click()
      await settle()
      expect(first.carrier.snapshot().waitState).not.toBe('counting')
      expect(first.carrier.snapshot().countdown).toEqual({ running: false, remainingMs: expect.any(Number) })
      await vi.advanceTimersByTimeAsync(5_000)
      await settle()
      expect(firstSettled).toBe(false)

      await view.dispose()
      mounts.splice(mounts.indexOf(view), 1)
      const restored = timedCard(Date.now() + 1_000)
      let restoredSettled = false
      void restored.request.result.then(() => { restoredSettled = true }, () => { restoredSettled = true })
      const remounted = await mount(restored.carrier)
      await settle()
      expect(restored.carrier.snapshot().waitState).not.toBe('counting')
      expect(text(remounted.container, '会一直等你回答')).toBeTruthy()
      await vi.advanceTimersByTimeAsync(5_000)
      await settle()
      expect(restoredSettled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('counts down locally, settles the waterfall with ASK_TIMED_OUT at zero, and waits for the projection', async () => {
    vi.useFakeTimers()
    try {
      const { carrier, request } = timedCard(Date.now() + 1_500)
      const rejection = expect(request.result).rejects.toMatchObject({ name: 'UserQuestionError', code: 'ASK_TIMED_OUT' })
      const view = await mount(carrier)
      expect(contains(view.container, '秒后继续工作')).toBe(true)
      expect(button(view.container, '慢慢回答')).toBeTruthy()
      await vi.advanceTimersByTimeAsync(2_100)
      await settle()

      await rejection
      expect(carrier.snapshot()).toEqual({
        state: 'open', waitState: 'counting', countdown: undefined,
        channel: 'none', closed: false,
      })
      expect(contains(view.container, '秒后继续工作')).toBe(false)
      expect(required(button(view.container, '提交'), 'submit control').hasAttribute('disabled')).toBe(true)

      const answer = vi.fn(async () => true)
      carrier.attachRpc({ answer })
      carrier.setState('continued')
      await settle()
      expect(text(view.container, '已继续工作，仍可回答')).toBeTruthy()
      required(role(view.container, 'radio', '仅工具'), 'first option').click()
      await settle()
      expect(required(button(view.container, '提交'), 'submit control').hasAttribute('disabled')).toBe(false)
      required(button(view.container, '提交'), 'submit control').click()
      await settle()
      expect(answer).toHaveBeenCalledWith({ answers: [{ id: 'scope', selected: ['仅工具'] }] })
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets the user cancel this countdown and keep the request blocking', async () => {
    vi.useFakeTimers()
    try {
      const { carrier, request } = timedCard(Date.now() + 1_000)
      let settled = false
      void request.result.then(() => { settled = true }, () => { settled = true })
      const view = await mount(carrier)

      required(button(view.container, '慢慢回答'), 'take-time control').click()
      await settle()

      expect(contains(view.container, '秒后继续工作')).toBe(false)
      expect(button(view.container, '慢慢回答')).toBeUndefined()
      await vi.advanceTimersByTimeAsync(5_000)
      await settle()
      expect(settled).toBe(false)
      expect(carrier.snapshot()).toMatchObject({ channel: 'waterfall', waitState: 'waiting' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('re-arms the controls with a resubmit hint when a sent answer is dropped', async () => {
    const { carrier, request } = timedCard(Date.now() + 60_000)
    const pending = Promise.withResolvers<undefined>()
    const view = await mount(carrier)
    required(role(view.container, 'radio', '仅工具'), 'first option').click()
    await settle()
    // Hold the answer in flight so the busy state is observable.
    const answer = vi.spyOn(carrier, 'answer').mockReturnValue(pending.promise)
    required(button(view.container, '提交'), 'submit control').click()
    await flush()

    expect(required(button(view.container, '正在提交…'), 'submitting control').hasAttribute('disabled')).toBe(true)
    pending.resolve(undefined)
    await settle()
    expect(answer).toHaveBeenCalledOnce()
    expect(draftInstance.getSnapshot().progressByRequest[carrier.key]).toBeDefined()

    // The gateway drops an outcome another Client settled first: the waterfall
    // and the stub that held the answer in flight both leave, and the card keeps
    // only the RPC path it resubmits on.
    request.channel.delegate()
    answer.mockRestore()
    carrier.setState('continued')
    await settle()

    expect(contains(view.container, '回答未送达，工作已继续，请再提交一次。')).toBe(true)
    expect(required(role(view.container, 'radio', '仅工具'), 'first option').getAttribute('aria-checked')).toBe('true')
    const rpc = vi.fn(async () => true)
    carrier.attachRpc({ answer: rpc })
    // The resubmit control only reaches the RPC once the card's RPC channel has rendered.
    await settle()
    required(button(view.container, '提交'), 'submit control').click()
    await vi.waitFor(async () => {
      await settle()
      expect(rpc).toHaveBeenCalledWith({ answers: [{ id: 'scope', selected: ['仅工具'] }] })
    })
  })

  it('steers an RPC reply, hides the panel, and rejects a duplicate before discard', async () => {
    const carrier = new PendingQuestion(SID, TIMED, brandString<ToolCallId>('ask-retry'))
    const answer = vi.fn(async () => true)
    const hide = vi.fn()
    answer.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('a reply is already queued for this question'))
    carrier.attachRpc({ answer })
    carrier.attachSeat({ hide })
    carrier.setState('continued')
    const view = await mount(carrier)

    required(role(view.container, 'radio', '仅工具'), 'first option').click()
    await settle()
    required(button(view.container, '提交'), 'submit control').click()
    await vi.waitFor(async () => {
      await settle()
      expect(hide).toHaveBeenCalledOnce()
    })
    expect(required(button(view.container, '提交'), 'submit control').hasAttribute('disabled')).toBe(false)
    expect(text(view.container, zh['status.sent'] as string)).toBeUndefined()

    required(button(view.container, '提交'), 'submit control').click()
    await vi.waitFor(async () => {
      await settle()
      expect(text(view.container, 'a reply is already queued for this question')).toBeTruthy()
    })
    expect(answer).toHaveBeenCalledTimes(2)
    required(button(view.container, '提交'), 'submit control').click()
    await vi.waitFor(async () => {
      await settle()
      expect(answer).toHaveBeenCalledTimes(3)
    })
    await vi.waitFor(async () => {
      await settle()
      expect(required(button(view.container, '提交'), 'submit control').hasAttribute('disabled')).toBe(false)
    })
  })

  it('unlocks an older reply when the rendered channel lags its continued state', async () => {
    const carrier = new PendingQuestion(SID, TIMED, brandString<ToolCallId>('ask-stale-channel'))
    const hide = vi.fn()
    carrier.attachRpc({ answer: vi.fn(async () => true) })
    carrier.attachSeat({ hide })
    carrier.setState('continued')
    const rendered = { ...carrier.snapshot(), state: 'open' as const, channel: 'waterfall' as const }
    const view = await mount(carrier, seatOver(zh, commonZh), {
      keyedSources: { questionCard: () => ({ getSnapshot: () => rendered, subscribe: () => () => {} }) },
    })

    required(role(view.container, 'radio', '仅工具'), 'first option').click()
    await settle()
    required(button(view.container, '提交'), 'submit control').click()

    await vi.waitFor(async () => {
      await settle()
      expect(hide).toHaveBeenCalledOnce()
    })
    expect(required(button(view.container, '提交'), 'submit control').hasAttribute('disabled')).toBe(false)
  })

  it('closing a continued panel only withdraws it from the seat and sends nothing', async () => {
    const carrier = new PendingQuestion(SID, TIMED, brandString<ToolCallId>('ask-continued'))
    const answer = vi.fn(async () => true)
    const hide = vi.fn()
    carrier.attachRpc({ answer })
    carrier.attachSeat({ hide })
    carrier.setState('continued')
    const view = await mount(carrier)

    expect(text(view.container, '已继续工作，仍可回答')).toBeTruthy()
    expect(contains(view.container, '秒后继续工作')).toBe(false)
    // The close button names the reopen path, not a dismissal of the question.
    expect(button(view.container, '放弃整组问题')).toBeUndefined()
    required(view.container.querySelector<HTMLElement>('[aria-label="收起问题面板，可从工具调用重新打开"]'), 'close control').click()

    await vi.waitFor(async () => {
      await settle()
      expect(hide).toHaveBeenCalledOnce()
    })
    expect(answer).not.toHaveBeenCalled()
    expect(carrier.snapshot()).toMatchObject({ state: 'continued', channel: 'rpc', closed: false })
  })

  it('closing a card-keyed panel with no channel left still just withdraws it', async () => {
    const carrier = new PendingQuestion(SID, TIMED, brandString<ToolCallId>('ask-gap'))
    const hide = vi.fn()
    carrier.attachSeat({ hide })
    const view = await mount(carrier)

    required(view.container.querySelector<HTMLElement>('[aria-label="收起问题面板，可从工具调用重新打开"]'), 'close control').click()
    await settle()

    expect(hide).toHaveBeenCalledOnce()
    expect(text(view.container, '当前无法提交，请稍候再试。')).toBeUndefined()
  })

  it('reports an unavailable channel instead of cancelling into the gap', async () => {
    // A request the Host never named: closing it is the cancellation, so with
    // no channel to carry the rejection there is nothing to do but say so.
    const carrier = new PendingQuestion(SID, TIMED)
    const view = await mount(carrier)

    required(button(view.container, '放弃整组问题'), 'cancel control').click()
    await settle()

    expect(text(view.container, '当前无法提交，请稍候再试。')).toBeTruthy()
  })

  it('prunes drafts no card owns on mount and clears its own draft when the card closes', async () => {
    draftInstance.actions.replace('question:stale', { index: 0, drafts: [{ selected: [], custom: 'old', skipped: false }] })
    const { carrier } = timedCard(Date.now() + 60_000)
    const view = await mount(carrier)

    expect(draftInstance.getSnapshot().progressByRequest['question:stale']).toBeUndefined()
    required(role(view.container, 'radio', '全部'), 'second option').click()
    await settle()
    expect(draftInstance.getSnapshot().progressByRequest[carrier.key]?.drafts[0]?.selected).toEqual(['全部'])

    carrier.close()
    await settle()

    expect(draftInstance.getSnapshot().progressByRequest[carrier.key]).toBeUndefined()
  })
})

const REVIEWED_CALL = 'ask-answered'
/** One settled call's answers in record order, which is not the question order. */
const RECORDED: readonly AskUserQuestionAnswerItem[] = [
  { id: 'signals', selected: [] },
  { id: 'profile', selected: ['工程落地型 (Recommended)'] },
  { id: 'detail', selected: [], custom: '要能独立排查线上问题' },
]
/** A record whose multi-select answer used the custom row beside a checked option. */
const RECORDED_CUSTOM: readonly AskUserQuestionAnswerItem[] = [
  { id: 'profile', selected: ['研究潜力型'] },
  { id: 'detail', selected: [], custom: '要能独立排查线上问题' },
  { id: 'signals', selected: ['系统设计'], custom: '沟通能力' },
]

/** A read-only card as the panel provider builds it from a settled call's transcript record. */
function reviewCard(review: readonly AskUserQuestionAnswerItem[] = RECORDED) {
  const carrier = new PendingQuestion(SID, QUESTIONS, brandString<ToolCallId>(REVIEWED_CALL), undefined, review)
  const hide = vi.fn()
  carrier.attachSeat({ hide })
  return { carrier, hide }
}

describe('review card', () => {
  it('walks a settled call record with every answer surface frozen', async () => {
    const { carrier } = reviewCard()
    const view = await mount(carrier)

    expect(text(view.container, zh['review.status'] as string)).toBeTruthy()
    // The recorded selection is paired by question id, not by record order.
    const chosen = required(role(view.container, 'radio', '工程落地型'), 'chosen option')
    expect(chosen.getAttribute('aria-checked')).toBe('true')
    expect(chosen.hasAttribute('disabled')).toBe(true)
    // Long copy stays readable on a frozen card.
    expect([...view.container.querySelectorAll<HTMLElement>('button')]
      .filter(element => nameOf(element) === '展开')
      .map(toggle => toggle.hasAttribute('disabled'))).toEqual([false, false, false])
    // Nothing is left to send, and the unused free-text field would read as
    // somewhere to type.
    expect(button(view.container, '跳过')).toBeUndefined()
    expect(button(view.container, '提交')).toBeUndefined()
    expect(view.container.querySelector('textarea')).toBeNull()

    required(button(view.container, '下一题'), 'next control').click()
    await settle()

    expect(text(view.container, '2 / 3')).toBeTruthy()
    const optionless = field(view.container, '输入你的答案')
    expect(optionless.value).toBe('要能独立排查线上问题')
    expect(optionless.hasAttribute('disabled')).toBe(true)
    expect(document.activeElement).not.toBe(optionless)

    required(button(view.container, '下一题'), 'next control').click()
    await settle()

    expect(text(view.container, '3 / 3')).toBeTruthy()
    expect(text(view.container, zh['review.skipped'] as string)).toBeTruthy()
    expect(required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').getAttribute('aria-checked')).toBe('false')
    expect(view.container.querySelector('textarea')).toBeNull()
  })

  it('shows recorded multi-select answers without restoring recommended defaults', async () => {
    const questions: PendingQuestion['questions'] = [
      {
        id: 'checks', question: 'Which checks?', multiSelect: true,
        options: [{ label: 'Unit (Recommended)' }, { label: 'Lint' }, { label: 'Types (Recommended)' }],
      },
      {
        id: 'unrecorded', question: 'Which targets?', multiSelect: true,
        options: [{ label: 'Web (Recommended)' }, { label: 'Desktop' }],
      },
    ]
    const carrier = new PendingQuestion(SID, questions, brandString<ToolCallId>(REVIEWED_CALL), undefined, [{ id: 'checks', selected: ['Lint'] }])
    carrier.attachSeat({ hide: vi.fn() })
    const view = await mount(carrier)

    expect(required(role(view.container, 'checkbox', 'Unit'), 'Unit checkbox').getAttribute('aria-checked')).toBe('false')
    expect(required(role(view.container, 'checkbox', 'Lint'), 'Lint checkbox').getAttribute('aria-checked')).toBe('true')
    expect(required(role(view.container, 'checkbox', 'Types'), 'Types checkbox').getAttribute('aria-checked')).toBe('false')
    required(button(view.container, '下一题'), 'next control').click()
    await settle()
    expect(required(role(view.container, 'checkbox', 'Web'), 'Web checkbox').getAttribute('aria-checked')).toBe('false')
  })

  it('reads the record back instead of a draft the live card left under the same key', async () => {
    draftInstance.actions.replace(PendingQuestion.keyOf(SID, REVIEWED_CALL), {
      index: 2,
      drafts: [
        { selected: [], custom: '没提交的草稿', skipped: false },
        { selected: [], custom: '', skipped: false },
        { selected: ['代码质量'], custom: '', skipped: false },
      ],
    })
    const { carrier } = reviewCard(RECORDED_CUSTOM)
    const view = await mount(carrier)

    // The page the live card was on is restored; its half-typed answers are not.
    expect(text(view.container, '3 / 3')).toBeTruthy()
    expect(required(role(view.container, 'checkbox', '系统设计'), 'system-design checkbox').getAttribute('aria-checked')).toBe('true')
    expect(required(role(view.container, 'checkbox', '代码质量'), 'code-quality checkbox').getAttribute('aria-checked')).toBe('false')
    const custom = field(view.container, '输入你的答案')
    expect(custom.value).toBe('沟通能力')
    expect(custom.hasAttribute('disabled')).toBe(true)

    required(button(view.container, '上一题'), 'previous control').click()
    await settle()
    required(button(view.container, '上一题'), 'previous control').click()
    await settle()

    expect(required(role(view.container, 'radio', '研究潜力型'), 'second radio').getAttribute('aria-checked')).toBe('true')
    expect(view.container.querySelector('textarea[value="没提交的草稿"]')).toBeNull()
  })

  it('closing a read-only panel withdraws it and sends nothing', async () => {
    const { carrier, hide } = reviewCard()
    const view = await mount(carrier)

    // The card is keyed by its tool call, so closing names the reopen path.
    expect(button(view.container, zh['nav.cancel'] as string)).toBeUndefined()
    required(button(view.container, zh['nav.close'] as string), 'close control').click()
    await settle()

    expect(hide).toHaveBeenCalledOnce()
    expect(carrier.snapshot()).toEqual({
      state: 'open', waitState: 'editing', countdown: undefined,
      channel: 'none', closed: false,
    })
  })

  it('renders the read-only copy through the English dictionary', async () => {
    const { carrier } = reviewCard()
    const view = await mount(carrier, seatOver(en, commonEn))

    expect(text(view.container, en['review.status'] as string)).toBeTruthy()
    required(button(view.container, en['nav.next'] as string), 'next control').click()
    await settle()
    required(button(view.container, en['nav.next'] as string), 'next control').click()
    await settle()
    expect(text(view.container, en['review.skipped'] as string)).toBeTruthy()
  })
})

it('retains custom-answer focus across Enter navigation between option questions', async () => {
  const { carrier } = wait([
    { id: 'one', question: 'First?', options: [{ label: 'One', description: 'First description' }] },
    { id: 'two', question: 'Second?', options: [{ label: 'Two' }] },
  ])
  const view = await mount(carrier)
  const choice = required(role(view.container, 'radio', 'One'), 'first option')
  const described = choice.getAttribute('aria-describedby')
  expect(described).toBeTruthy()
  expect(document.getElementById(described as string)?.textContent).toBe('First description')
  const first = field(view.container, '输入你的答案')
  first.focus()
  type(first, 'first answer')
  await settle()
  press(field(view.container, '输入你的答案'), { key: 'Enter' })
  await settle()
  expect(text(view.container, 'Second?')).toBeTruthy()
  const second = field(view.container, '输入你的答案')
  expect(second).toBe(first)
  expect(document.activeElement).toBe(second)
  type(second, 'second answer')
  await settle()
  expect(field(view.container, '输入你的答案').value).toBe('second answer')
  expect(required(role(view.container, 'radio', 'Two'), 'second option').getAttribute('aria-describedby')).toBeNull()
})

/** The request shape the composer reads; kept for the fixture's typing. */
export type { QuestionWait }
