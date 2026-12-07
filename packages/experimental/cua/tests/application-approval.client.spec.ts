// @vitest-environment jsdom
/** Fixed decisions retain the caller's answer labels and pending-question lifetime. */
import { mountComponent, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { afterEach, expect, it, vi } from 'vitest'
import type { ApprovalCardInput } from '@deepseek-ai/dsh-client-ui-approval/client'
import { PendingQuestion, createWaterfallRequest } from '@deepseek-ai/dsh-client-ui-user-questions/src/client/contract/slots.ts'
import { ApplicationApproval, selectApplicationApproval, type ApplicationApprovalProps } from '../src/client/ApplicationApproval.ts'
import { en, zh } from '../src/client/locales.ts'

type AskUserQuestionItem = PendingQuestion['questions'][number]
type ApprovalIntent = Extract<NonNullable<AskUserQuestionItem['intent']>, { kind: 'approval' }>
type SessionId = ConstructorParameters<typeof PendingQuestion>[0]

const mounts = new Set<{ dispose: () => Promise<void> }>()
afterEach(async () => {
  for (const mount of mounts) await mount.dispose()
  mounts.clear()
})

async function mount(props: ApplicationApprovalProps) {
  const view = await mountComponent(ApplicationApproval, props)
  mounts.add(view)
  return view
}

it('leaves ordinary questions, plan reviews and other approval intents to their existing renderers', () => {
  const application: AskUserQuestionItem = { id: 'cua-app-access', question: 'Allow?', detail: 'Scope',
    options: [{ label: 'Allow' }, { label: 'Deny' }], intent: { kind: 'approval', approve: 'Allow', reject: 'Deny' } }
  expect(selectApplicationApproval(undefined)).toBeNull()
  for (const questions of [[], [application, application], [{ ...application, id: 'another-feature' }],
    [{ id: 'cua-app-access', question: 'Plain question' }],
    [{ ...application, intent: { kind: 'plan-review' as const, approve: 'Allow' } }],
  ]) {
    expect(selectApplicationApproval(new PendingQuestion('s1' as SessionId, questions))).toBeNull()
  }
})

it.each(['allow', 'reject', 'always'] as const)('returns the exact %s option from the shared card', async (choice) => {
  const intent: ApprovalIntent = {
    kind: 'approval', approve: 'task-value', reject: 'deny-value', always: 'saved-value',
    subject: { name: 'Calculator' }, display: { question: { en: 'Allow?', zh: '允许吗？' },
      detail: { en: 'Scope', zh: '本次任务' }, approve: { en: 'Task', zh: '本次任务允许' } },
  }
  const item: AskUserQuestionItem = { id: 'cua-app-access', question: 'English question', detail: 'English detail', intent }
  const pending = new PendingQuestion('s1' as SessionId, [item])
  const request = createWaterfallRequest(undefined, undefined, () => {})
  pending.attachWaterfall(request.channel)
  const factory = vi.fn((h: { span: unknown }, _name: string, _input: ApprovalCardInput) => h.span)
  await mount({ matched: selectApplicationApproval(pending)!, renderFactorySlot: factory,
    t: makeTranslate(zh), resolveText: text => text.zh ?? text.en } as never)
  const [, name, card] = factory.mock.calls[0]!
  expect(name).toBe('conversation.approval.card')
  expect(card).toMatchObject({ title: '允许吗？', description: '本次任务', allowLabel: '本次任务允许', subject: { name: 'Calculator' } })
  expect(card.canAnswer()).toBe(true)
  expect(card.warning).toEqual({ label: zh.approvalRisks, title: zh.approvalRiskTitle, detail: zh.approvalRiskNotice })
  await ({ allow: card.onAllow, reject: card.onReject, always: card.onAlways! })[choice]()
  expect(await request.result).toEqual({ answers: [{ id: 'cua-app-access', selected: [{ allow: 'task-value', reject: 'deny-value', always: 'saved-value' }[choice]] }] })
  pending.close()
  expect(card.canAnswer()).toBe(false)
})

it('keeps unsupported persistence absent and uses caller text when no localized metadata exists', async () => {
  const item: AskUserQuestionItem = { id: 'cua-app-access', question: 'Allow?',
    intent: { kind: 'approval', approve: 'Task', reject: 'Deny' } }
  const pending = new PendingQuestion('s1' as SessionId, [item])
  const factory = vi.fn((h: { span: unknown }, _name: string, _input: ApprovalCardInput) => h.span)
  const props = { matched: selectApplicationApproval(pending)!, renderFactorySlot: factory,
    t: makeTranslate(en), resolveText: text => text.en } as never
  const view = await mount(props as ApplicationApprovalProps)
  expect(factory.mock.calls[0]?.[2]).toMatchObject({ title: 'Allow?', allowLabel: 'Task' })
  expect(factory.mock.calls[0]?.[2]).not.toHaveProperty('onAlways')
  expect(factory.mock.calls[0]?.[2]).not.toHaveProperty('subject')
  expect(factory.mock.calls[0]?.[2]).not.toHaveProperty('description')
  expect(factory.mock.calls[0]?.[2].canAnswer()).toBe(false)
  const detailed = new PendingQuestion('s1' as SessionId, [{ ...item, detail: 'Scope' }])
  view.setProps({ ...(props as object), matched: selectApplicationApproval(detailed)! } as never)
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, 0)
  await promise
  expect(factory.mock.calls.at(-1)?.[2].description).toBe('Scope')
})

it('uses the original question cancellation and refuses late approval', async () => {
  const pending = new PendingQuestion('s1' as SessionId, [{ id: 'cua-app-access', question: 'Allow?',
    intent: { kind: 'approval', approve: 'Allow', reject: 'Deny' } }])
  const controller = new AbortController()
  const request = createWaterfallRequest(undefined, controller.signal, (channel) => { pending.detachWaterfall(channel) })
  pending.attachWaterfall(request.channel)
  const factory = vi.fn((h: { span: unknown }, _name: string, _input: ApprovalCardInput) => h.span)
  await mount({ matched: selectApplicationApproval(pending)!, renderFactorySlot: factory,
    t: makeTranslate(en), resolveText: text => text.en } as never)
  const card = factory.mock.calls[0]![2]
  const rejected = expect(request.result).rejects.toMatchObject({ code: 'ASK_ABORTED' })
  controller.abort()
  await rejected
  expect(card.canAnswer()).toBe(false)
  await expect(card.onAllow()).rejects.toThrow('no channel accepts an answer yet')
})

it('shows the mouse interruption and expiry with only session approval and refusal', async () => {
  const display = {
    question: { en: 'Move pointer?', zh: '允许移动鼠标指针吗？' },
    detail: { en: 'Until restart', zh: '重启后失效' },
    approve: { en: 'Allow for this session', zh: '本会话允许' },
  }
  const pending = new PendingQuestion('s1' as SessionId, [{ id: 'cua-system-input', question: display.question.en,
    detail: display.detail.en, intent: { kind: 'approval', approve: display.approve.en, reject: 'Deny', display } }])
  const factory = vi.fn((h: { span: unknown }, _name: string, _input: ApprovalCardInput) => h.span)
  await mount({ matched: selectApplicationApproval(pending)!, renderFactorySlot: factory,
    t: makeTranslate(zh), resolveText: text => text.zh } as never)
  const card = factory.mock.calls[0]![2]
  expect(card).toMatchObject({ title: display.question.zh, description: display.detail.zh, allowLabel: display.approve.zh })
  expect(card.onAlways).toBeUndefined()
  expect(card.warning).toBeUndefined()
})
