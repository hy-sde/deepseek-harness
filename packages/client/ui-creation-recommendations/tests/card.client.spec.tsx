// @vitest-environment jsdom
/** Body of the create-personalized-page card: location choice, creation progress, undo and restore. */
import { afterEach, expect, it, vi, type Mock } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionCardId, ActionCardFields, ActionCardResult } from '@deepseek-ai/dsh-action-cards/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { FoldedText } from '@deepseek-ai/dsh-client-ui-action-cards/src/client/Card.ts'
import type { ActionCardSummaryProps, ActionCardViewComponent } from '@deepseek-ai/dsh-client-ui-action-cards/client'
import { mountComponent, makeTranslate, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { PageCardBody, type PageCardProps } from '../src/client/Card.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const cardId = brandString<ActionCardId>('creation-1')
const ACTION = 'create_personalized_page'
type Act = (verb: string, payload?: ActionCardFields) => Promise<ActionCardResult | undefined>

const Summary: ActionCardViewComponent<ActionCardSummaryProps> = (h, { props }) => [
  h.strong.children(props.title), h.p.children(props.brief),
]
const Fallback = (h: never) => h.p.children('frame fallback')

function props(decision?: { phase: string; data?: ActionCardFields }, chinese = true, details: ActionCardFields = { slot: 'sidebar-right' }): PageCardProps & { act: Mock<Act> } {
  const copy = chinese ? zh : en
  const proposal = { cardId, turn: 1, action: ACTION, title: 'Counter', brief: 'Keep my task count visible.', details }
  const act = vi.fn<Act>(async () => ({ status: 'accepted' }))
  const summary = { title: proposal.title, brief: proposal.brief, expandLabel: copy.expandBrief, collapseLabel: copy.collapseBrief }
  return { proposal, decision: decision === undefined ? undefined : { cardId, action: ACTION, ...decision },
    sessionId: brandString<SessionId>('session-1'), summary, Summary, Folded: FoldedText,
    fallback: { summary, decision: undefined, act: (verb, payload) => act(verb, payload),
      labels: { dismiss: copy.dismiss, dismissed: copy.dismissed, transport: copy.transport, unavailable: copy.unavailable } },
    Fallback: Fallback as never, act, infoDismissed: createSnapshotStore(true),
    t: makeTranslate(copy) }
}

function button(container: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(candidate =>
    candidate.getAttribute('aria-label') === name || candidate.textContent === name)
}

function menuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

async function chooseLocation(mount: { container: HTMLElement }, current: string, item: RegExp) {
  button(mount.container, current)!.click()
  await settle()
  const row = menuItems().find(candidate => item.test(candidate.textContent ?? ''))!
  row.click()
  await settle()
}

async function writeLocation(container: HTMLElement, value: string) {
  const input = container.querySelector<HTMLTextAreaElement>('textarea')!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}

function statuses(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[role="status"]')].map(node => node.textContent ?? '')
}

it('starts with the recommended location, lets the user change it, and starts only on Create', async () => {
  const value = props()
  const mount = await mountComponent(PageCardBody as never, value as never)
  expect(mount.container.textContent).toContain('Counter')
  const location = button(mount.container, '添加到: 右侧栏')!
  expect(document.querySelector('[role="menu"]')).toBeNull()
  location.click()
  await settle()
  expect(menuItems()).toHaveLength(4)
  document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await settle()
  expect(document.querySelector('[role="menu"]')).toBeNull()
  await chooseLocation(mount, '添加到: 右侧栏', /会话 Tab/)
  expect(document.querySelector('[role="menu"]')).toBeNull()
  expect(value.act).not.toHaveBeenCalled()
  button(mount.container, '创建')!.click()
  await vi.waitFor(() => { expect(value.act).toHaveBeenCalledExactlyOnceWith('create', { slot: 'page' }) })
  await mount.dispose()
})

it('requires a written location, preserves its draft, and passes only the chosen location on Create', async () => {
  const value = props()
  const mount = await mountComponent(PageCardBody as never, value as never)
  await chooseLocation(mount, '添加到: 右侧栏', /自行撰写/)
  const input = mount.container.querySelector<HTMLTextAreaElement>('textarea')!
  expect(button(mount.container, '创建')!.hasAttribute('disabled')).toBe(true)
  await writeLocation(mount.container, '  左侧入口打开全屏日历  ')
  expect(value.act).not.toHaveBeenCalled()
  button(mount.container, '创建')!.click()
  await vi.waitFor(() => { expect(value.act).toHaveBeenCalledWith('create', { slot: 'sidebar-right', customLocation: '左侧入口打开全屏日历' }) })
  expect(input.value).toBe('  左侧入口打开全屏日历  ')
  mount.setProps(value as never)
  await settle()
  await chooseLocation(mount, '添加到: 自行撰写', /全局页面/)
  expect(mount.container.querySelector('textarea')).toBeNull()
  button(mount.container, '创建')!.click()
  await vi.waitFor(() => { expect(value.act).toHaveBeenLastCalledWith('create', { slot: 'sidebar-left' }) })
  await chooseLocation(mount, '添加到: 全局页面', /自行撰写/)
  expect(mount.container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('  左侧入口打开全屏日历  ')
  await mount.dispose()
})

it('shows the recorded placement once settled, not the location picked before the decision', async () => {
  const value = props(undefined, false)
  const mount = await mountComponent(PageCardBody as never, value as never)
  await chooseLocation(mount, 'Add to: Right sidebar', /Write your own/)
  await writeLocation(mount.container, 'Next to the composer')
  mount.setProps(props({ phase: 'dismissed', data: { slot: 'sidebar-right' } }, false) as never)
  await settle()
  expect(mount.container.textContent).toContain('Add to · Right sidebar')
  expect(mount.container.textContent).not.toContain('Next to the composer')
  await mount.dispose()
})

it('restores a written location after cancellation and preserves it on retry', async () => {
  const value = props({ phase: 'cancelled', data: { slot: 'page', customLocation: '右侧查看当前会话的 Context' } })
  const mount = await mountComponent(PageCardBody as never, value as never)
  expect(mount.container.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('右侧查看当前会话的 Context')
  button(mount.container, '重新创建')!.click()
  await vi.waitFor(() => { expect(value.act).toHaveBeenCalledWith('create', { slot: 'page', customLocation: '右侧查看当前会话的 Context' }) })
  mount.setProps(props({ phase: 'installed', data: { slot: 'page', customLocation: '右侧查看当前会话的 Context' } }) as never)
  await settle()
  expect(mount.container.textContent).toContain('添加到 · 右侧查看当前会话的 Context')
  await mount.dispose()
})

it('opens the cost notice until dismissed, remembers dismissal, and allows reopening', async () => {
  const value = props()
  value.infoDismissed.set(false)
  const mount = await mountComponent(PageCardBody as never, value as never)
  expect(mount.container.querySelector('[role="note"]')?.textContent).toContain(zh.creationCost)
  button(mount.container, zh.creationInfo)!.click()
  await settle()
  expect(value.infoDismissed.getSnapshot()).toBe(true)
  expect(mount.container.querySelector('[role="note"]')).toBeNull()
  await mount.dispose()
  const reopened = await mountComponent(PageCardBody as never, value as never)
  expect(reopened.container.querySelector('[role="note"]')).toBeNull()
  button(reopened.container, zh.creationInfo)!.click()
  await settle()
  expect(reopened.container.querySelector('[role="note"]')?.textContent).toContain(zh.creationBackground)
  expect(value.act).not.toHaveBeenCalled()
  await reopened.dispose()
})

it('disables pending decisions, labels only a pending Create as starting, and supports dismissal without starting a child', async () => {
  const value = props()
  value.infoDismissed.set(false)
  const dismissal = Promise.withResolvers<ActionCardResult | undefined>()
  const creation = Promise.withResolvers<ActionCardResult | undefined>()
  value.act.mockReturnValueOnce(dismissal.promise).mockReturnValueOnce(creation.promise)
  const mount = await mountComponent(PageCardBody as never, value as never)
  button(mount.container, '暂不需要')!.click()
  await settle()
  expect(value.infoDismissed.getSnapshot()).toBe(true)
  expect(button(mount.container, '添加到: 右侧栏')!.hasAttribute('disabled')).toBe(true)
  expect(button(mount.container, '暂不需要')!.hasAttribute('disabled')).toBe(true)
  expect(button(mount.container, '创建')!.hasAttribute('disabled')).toBe(true)
  expect(button(mount.container, '开始创建…')).toBeUndefined()
  button(mount.container, zh.creationInfo)!.click()
  await settle()
  expect(mount.container.querySelector('[role="note"]')?.textContent).toContain(zh.creationCost)
  expect(value.act).toHaveBeenCalledWith('dismiss', { slot: 'sidebar-right' })
  dismissal.resolve({ status: 'settled', decision: { cardId, action: ACTION, phase: 'dismissed' } })
  await settle()
  button(mount.container, '创建')!.click()
  await settle()
  expect(button(mount.container, '开始创建…')!.hasAttribute('disabled')).toBe(true)
  expect(button(mount.container, '暂不需要')!.hasAttribute('disabled')).toBe(true)
  creation.resolve({ status: 'accepted' })
  await settle()
  expect(button(mount.container, '创建')!.hasAttribute('disabled')).toBe(false)
  await mount.dispose()
})

it.each(['installing', 'dismissed'] as const)('restores %s without repeat actions', async (phase) => {
  const mount = await mountComponent(PageCardBody as never, props({ phase, data: { slot: 'sidebar-left' } }, false, { slot: 'sidebar-left' }) as never)
  expect(statuses(mount.container)).toEqual([en[phase]])
  expect([...mount.container.querySelectorAll('button')]).toEqual([button(mount.container, en.creationInfo)])
  expect(mount.container.textContent).toContain('Add to · Global page')
  await mount.dispose()
})

it.each([true, false])('explains cost and background creation without starting work (Chinese: %s)', async (chinese) => {
  const value = props(undefined, chinese)
  const copy = chinese ? zh : en
  const mount = await mountComponent(PageCardBody as never, value as never)
  const info = button(mount.container, copy.creationInfo)!
  expect(mount.container.querySelector('[role="note"]')).toBeNull()
  expect(info.getAttribute('aria-expanded')).toBe('false')
  info.click()
  await settle()
  const note = mount.container.querySelector('[role="note"]')!
  expect(note.id).toBe(info.getAttribute('aria-controls'))
  expect(info.getAttribute('aria-expanded')).toBe('true')
  expect(note.textContent).toContain(copy.creationMethod)
  expect(note.textContent).toContain(copy.creationCost)
  expect(note.textContent).toContain(copy.creationBackground)
  expect(button(mount.container, copy.create)!.hasAttribute('disabled')).toBe(false)
  info.click()
  await settle()
  expect(mount.container.querySelector('[role="note"]')).toBeNull()
  expect(value.act).not.toHaveBeenCalled()
  await mount.dispose()
})

it('offers cancellation beside the location during generation, then waits for cleanup before retrying', async () => {
  const value = props({ phase: 'creating', data: { slot: 'page', bundleName: '@dsh-local/view-fixture' } })
  const pending = Promise.withResolvers<ActionCardResult | undefined>()
  value.act.mockImplementation(() => pending.promise)
  const mount = await mountComponent(PageCardBody as never, value as never)
  expect(mount.container.textContent).not.toContain(zh.sourceRetained)
  button(mount.container, zh.creationInfo)!.click()
  await settle()
  expect(mount.container.textContent).toContain(zh.sourceRetained)
  const cancel = button(mount.container, '取消创建')!
  const placement = [...mount.container.querySelectorAll<HTMLElement>('p')].find(node => node.textContent === `${zh.location} · ${zh.page}`)!
  expect(cancel.parentElement).toBe(placement.parentElement)
  cancel.click()
  await settle()
  expect(value.act).toHaveBeenCalledWith('cancel', undefined)
  expect(button(mount.container, '正在取消…')!.hasAttribute('disabled')).toBe(true)
  expect(button(mount.container, '重新创建')).toBeUndefined()
  pending.resolve({ status: 'accepted' })
  await settle()
  mount.setProps(props({ phase: 'cancelled', data: { slot: 'page' } }) as never)
  await settle()
  expect(button(mount.container, '重新创建')).toBeTruthy()
  mount.setProps(props({ phase: 'installing', data: { slot: 'page' } }) as never)
  await settle()
  expect(statuses(mount.container)).toEqual([zh.installing])
  expect(button(mount.container, '取消创建')).toBeUndefined()
  await mount.dispose()
})

it.each(['failed', 'interrupted', 'cancelled', 'unconfirmed'] as const)('offers an explicit retry after %s', async (phase) => {
  const value = props({ phase, data: { slot: 'page' } })
  const mount = await mountComponent(PageCardBody as never, value as never)
  button(mount.container, '重新创建')!.click()
  await vi.waitFor(() => { expect(value.act).toHaveBeenCalledWith('create', { slot: 'page' }) })
  await mount.dispose()
})

it('offers only Undo, beside the location, on installed and earlier kept plugins, with the actual application outcome', async () => {
  const value = props({ phase: 'installed', data: { slot: 'page', application: 'applied' } })
  const mount = await mountComponent(PageCardBody as never, value as never)
  expect(mount.container.querySelectorAll('[role="status"]')).toHaveLength(1)
  const undo = button(mount.container, zh.undo)!
  expect([...mount.container.querySelectorAll('button')]).toEqual([button(mount.container, zh.creationInfo), undo])
  const placement = [...mount.container.querySelectorAll<HTMLElement>('p')].find(node => node.textContent === `${zh.location} · ${zh.page}`)!
  expect(undo.parentElement).toBe(placement.parentElement)
  undo.click()
  await vi.waitFor(() => { expect(value.act).toHaveBeenCalledWith('undo', undefined) })
  const kept = props({ phase: 'kept', data: { slot: 'page', application: 'restart-required' } })
  mount.setProps(kept as never)
  await settle()
  expect(mount.container.textContent).toContain(zh['restart-required'])
  expect([...mount.container.querySelectorAll('button')]).toEqual([button(mount.container, zh.creationInfo), button(mount.container, zh.undo)])
  button(mount.container, zh.undo)!.click()
  await vi.waitFor(() => { expect(kept.act).toHaveBeenCalledWith('undo', undefined) })
  await mount.dispose()
})

it('offers only Restore on a removed card, labels it while pending and explains missing page files', async () => {
  const value = props({ phase: 'removed', data: { slot: 'page', bundleName: '@dsh-local/view-fixture', application: 'applied' } })
  const pending = Promise.withResolvers<ActionCardResult | undefined>()
  value.act.mockImplementation(() => pending.promise)
  const mount = await mountComponent(PageCardBody as never, value as never)
  expect(statuses(mount.container)).toEqual([zh.removed])
  const restore = button(mount.container, zh.restore)!
  expect([...mount.container.querySelectorAll('button')]).toEqual([button(mount.container, zh.creationInfo), restore])
  const placement = [...mount.container.querySelectorAll<HTMLElement>('p')].find(node => node.textContent === `${zh.location} · ${zh.page}`)!
  expect(restore.parentElement).toBe(placement.parentElement)
  restore.click()
  await settle()
  expect(value.act).toHaveBeenCalledExactlyOnceWith('restore', undefined)
  expect(button(mount.container, zh.restoring)!.hasAttribute('disabled')).toBe(true)
  pending.resolve({ status: 'refused', reason: 'source-missing' })
  await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')?.textContent).toBe(zh['source-missing']) })
  expect(button(mount.container, zh.restore)!.hasAttribute('disabled')).toBe(false)
  await mount.dispose()
})

it.each([
  ['installed', 'failed', zh.applicationFailed],
  ['kept', 'cancelled', zh.applicationCancelled],
  ['removed', 'overridden', zh.overridden],
] as const)('describes a %s receipt whose change ended %s with application copy, not phase copy', async (phase, application, text) => {
  const mount = await mountComponent(PageCardBody as never, props({ phase, data: { slot: 'page', application } }) as never)
  expect(statuses(mount.container)).toEqual([zh[phase], text])
  await mount.dispose()
})

it('leaves a failed creation to its phase line when the change also failed to apply', async () => {
  const mount = await mountComponent(PageCardBody as never, props({ phase: 'failed', data: { slot: 'page', application: 'failed' } }) as never)
  expect(statuses(mount.container)).toEqual([zh.failed])
  await mount.dispose()
})

it('keeps uncertain actions recoverable on refusal and connection loss', async () => {
  const value = props()
  value.act.mockResolvedValueOnce({ status: 'refused', reason: 'unavailable' })
    .mockResolvedValueOnce({ status: 'refused', reason: 'read-only' })
    .mockResolvedValueOnce({ status: 'unconfirmed', reason: 'later-reason' })
    .mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('disconnected'))
  const mount = await mountComponent(PageCardBody as never, value as never)
  for (const message of [zh.unavailable, zh['read-only'], zh.unavailable, zh.transport, zh.transport]) {
    button(mount.container, '创建')!.click()
    await settle()
    await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')?.textContent).toBe(message) })
  }
  await mount.dispose()
})

it('shows supplied initial content as folded data below the plan and omits it otherwise', async () => {
  const mount = await mountComponent(PageCardBody as never, props() as never)
  expect(mount.container.textContent).not.toContain('预填内容')
  const items = '1. 导出成功\n2. 断网提示清楚'
  mount.setProps(props(undefined, true, { slot: 'sidebar-right', initialContent: items }) as never)
  await settle()
  expect(mount.container.textContent).toContain('预填内容')
  expect(mount.container.textContent).toContain(items)
  expect(button(mount.container, '展开内容')).toBeUndefined()
  mount.setProps(props(undefined, true, { slot: 'sidebar-right', initialContent: '条'.repeat(131) }) as never)
  await settle()
  button(mount.container, '展开内容')!.click()
  await settle()
  expect(button(mount.container, '收起内容')?.getAttribute('aria-expanded')).toBe('true')
  await mount.dispose()
})

it('shows only the frame fallback for invalid fields and ignores unknown phases and invalid data', async () => {
  const invalid = await mountComponent(PageCardBody as never, props(undefined, true, { slot: 'elsewhere' }) as never)
  expect(invalid.container.textContent).toContain('frame fallback')
  expect(invalid.container.textContent).not.toContain('Counter')
  expect(invalid.container.querySelector('button')).toBeNull()
  await invalid.dispose()
  const unknown = await mountComponent(PageCardBody as never, props({ phase: 'archived', data: { slot: 'elsewhere' } }, false) as never)
  expect(unknown.container.querySelector('[role="status"]')).toBeNull()
  expect(unknown.container.textContent).toContain('Add to · Right sidebar')
  await unknown.dispose()
})
