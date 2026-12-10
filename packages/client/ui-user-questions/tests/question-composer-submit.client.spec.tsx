// @vitest-environment jsdom
/**
 * The two ways a question batch leaves the pending card: the submit control,
 * and a skip on the final question. A waterfall submission the projection never
 * records must also come back to the person as a resubmit hint.
 *
 * Both are person-facing regressions reported against the native card: a person
 * who skipped the final question saw the card stay open with nothing sent, and a
 * dropped answer left no cue to send it again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  createWaterfallRequest, PendingQuestion, type QuestionComposerProps, type QuestionWait,
} from '../src/client/contract/slots.ts'
import { createQuestionDraftStore } from '../src/client/draft-store.ts'
import { QuestionComposer } from '../src/client/QuestionComposer.ts'
import { zh } from '../src/client/locales.ts'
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

beforeEach(() => {
  localStorage.clear()
  draftInstance = createQuestionDraftStore().create(SID)
})

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/* ---- native queries over the mounted card ---- */

/** A button whose label or copy is this name. */
function button(root: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].find(element =>
    (element.getAttribute('aria-label') ?? element.textContent?.trim()) === name)
}

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`the view draws no ${what}`)
  return value
}

/** The leaf element carrying exactly this text. */
function text(root: ParentNode, value: string): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>('*')].find(element =>
    element.children.length === 0 && element.textContent === value)
}

/** Whether any element's text carries this copy. */
const covers = (root: ParentNode, value: string): boolean =>
  [...root.querySelectorAll<HTMLElement>('*')].some(element => element.textContent?.includes(value) === true)

/** Mount one request through the production props the composer reads. */
async function mount(matched: QuestionWait): Promise<ComponentMount> {
  const view = await mountComponent(QuestionComposer as never, {
    matched,
    store: new SnapshotAtoms().of(draftInstance),
    actions: draftInstance.actions,
    keyedSources: { questionCard: () => matched },
    renderSlot: () => null,
    t: seatOver(zh, commonZh),
  } as never)
  mounts.push(view)
  return view
}

const QUESTIONS: QuestionWait['questions'] = [
  {
    id: 'profile', header: '偏好', question: '选择候选人类型',
    options: [{ label: '工程落地型 (Recommended)' }, { label: '研究潜力型' }],
  },
  { id: 'detail', question: '补充你的要求' },
  {
    id: 'signals', question: '选择重要信号（可多选）', multiSelect: true,
    options: [{ label: '系统设计' }, { label: '代码质量' }],
  },
]

/** Pending waterfall fixture with observable Client response methods. */
function wait(items: QuestionWait['questions'] = QUESTIONS) {
  const carrier = new PendingQuestion(SID, items)
  const request = createWaterfallRequest(undefined, undefined, (channel) => { carrier.detachWaterfall(channel) })
  carrier.attachWaterfall(request.channel)
  const answer = vi.spyOn(carrier, 'answer')
  void request.result.catch(() => {})
  return { carrier, answer, request }
}

const batch = (answers: object[]) => ({ answers })

describe('question card submit exits', () => {
  it('sends the collected batch when the final question is skipped', async () => {
    const { carrier, answer } = wait()
    const view = await mount(carrier)

    required(button(view.container, '研究潜力型'), 'second option').click()
    await settle()
    required(button(view.container, '跳过'), 'skip control').click()
    await settle()
    expect(required(text(view.container, '3 / 3'), 'last page marker')).toBeTruthy()
    expect(answer).not.toHaveBeenCalled()

    required(button(view.container, '跳过'), 'skip control').click()
    await settle()

    expect(answer).toHaveBeenCalledWith(batch([
      { id: 'profile', selected: ['研究潜力型'] },
      { id: 'detail', selected: [] },
      { id: 'signals', selected: [] },
    ]))
  })

  it('re-arms the card with a resubmit hint when a settled waterfall answer never arrives', async () => {
    const { carrier, request } = wait([{ id: 'scope', question: '选择范围', options: [{ label: '仅工具' }, { label: '全部' }] }])
    const view = await mount(carrier)

    required(button(view.container, '仅工具'), 'first option').click()
    await settle()
    required(button(view.container, '提交'), 'submit control').click()
    await settle()
    expect(await request.result).toEqual(batch([{ id: 'scope', selected: ['仅工具'] }]))

    // Another Client settled the event first, so the projection continues without
    // having recorded the answer this presentation sent.
    carrier.setState('continued')
    await settle()
    expect(covers(view.container, zh['error.resubmit'] as string)).toBe(true)

    const rpc = vi.fn(async () => true)
    carrier.attachRpc({ answer: rpc })
    await settle()
    required(button(view.container, '提交'), 'submit control').click()
    await vi.waitFor(async () => {
      await settle()
      expect(rpc).toHaveBeenCalledWith(batch([{ id: 'scope', selected: ['仅工具'] }]))
    })
  })
})
