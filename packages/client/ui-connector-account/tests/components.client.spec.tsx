// @vitest-environment jsdom
/** The account surfaces render each registrant's display from the Host with the shared copy, and buttons call the Host callbacks. */
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import { RemoteError, type RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { ConnectorAccountSectionEntry, ConnectorAccountToastEntry } from '../src/client/components.ts'
import { zh } from '../src/client/locales.ts'
import type { ConnectorAccountFace, ConnectorAccountsState } from '../src/client/types.ts'
import type { ConnectorAccountDisplay, ConnectorAccountEntry, ConnectorOperationId } from '../src/types.ts'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

const KEY = '@acme/fixture'
const OP = 'op-1' as ConnectorOperationId
const STARTED: RemoteResult<ConnectorOperationId> = { ok: true, value: OP }
const REFUSED: RemoteResult<never> = { ok: false, error: new RemoteError('gateway/internal', 'offline', {}) }
const t = makeTranslate(zh)
const resolveText = (text: LocalizedText): string => typeof text === 'string' ? text : text.zh ?? text.en

const normalize = (value: string | null): string => (value ?? '').replace(/\s+/g, ' ').trim()
const accessibleName = (element: Element): string => {
  const label = element.getAttribute('aria-label')
  if (label !== null) return normalize(label)
  return normalize(element.textContent)
}
const queryButton = (root: ParentNode, name: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find(element => accessibleName(element) === name)
const button = (root: ParentNode, name: string): HTMLButtonElement => {
  const hit = queryButton(root, name)
  if (hit === undefined) throw new Error(`no button named ${name}`)
  return hit
}
const queryRole = (root: ParentNode, role: string, name?: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find(element => name === undefined || accessibleName(element) === name)
const allButtons = (root: ParentNode): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>('button')]
const elementByText = (root: ParentNode, text: string): Element | undefined => {
  const wanted = normalize(text)
  let shallow: Element | undefined
  for (const element of root.querySelectorAll('*')) {
    if (normalize(element.textContent) !== wanted) continue
    if (element.children.length === 0) return element
    shallow ??= element
  }
  return shallow
}
async function mount(component: unknown, props: Record<string, unknown>): Promise<ComponentMount> {
  const mounted = await mountComponent(component as never, props as never)
  mounts.push(mounted)
  return mounted
}
async function click(root: ParentNode, name: string): Promise<void> {
  button(root, name).click()
  await settle()
}

const DISCONNECTED: ConnectorAccountDisplay = {
  phase: 'disconnected', status: { en: 'Not connected', zh: '未连接' },
  buttons: [{ label: '连接演示', command: { kind: 'start', operation: 'connect' }, variant: 'primary' }], notes: [],
}

function entry(display: ConnectorAccountDisplay = DISCONNECTED, extra: Partial<ConnectorAccountEntry> = {}): ConnectorAccountEntry {
  return {
    key: KEY, packageName: KEY, display,
    copy: { title: { en: 'Fixture account', zh: '演示账号' }, hint: '与终端共用。' },
    ...extra,
  }
}

function face(change: Partial<ConnectorAccountsState> = {}, accounts: readonly ConnectorAccountEntry[] = [entry()]) {
  const store = createSnapshotStore<ConnectorAccountsState>({
    accounts: new Map(accounts.map(item => [item.key, item])), linked: true, notice: undefined, ...change,
  })
  const start = vi.fn<ConnectorAccountFace['start']>(async () => STARTED)
  const cancel = vi.fn<ConnectorAccountFace['cancel']>(async () => ({ ok: true, value: undefined }))
  const follow = vi.fn()
  const failed = vi.fn()
  const dismissNotice = vi.fn()
  const props = {
    sources: { connectorAccounts: store }, start, cancel, account: KEY, resolveText, follow, failed, dismissNotice, t,
  }
  return { store, start, cancel, follow, failed, dismissNotice, props }
}

const sectionOf = (display: ConnectorAccountDisplay, change: Partial<ConnectorAccountsState> = {}) => face(change, [entry(display)])

it('shows the registrant title, status, detail, notes, and hint, and starts each button\'s operation on the Host', async () => {
  const props = sectionOf({
    ...DISCONNECTED, detail: '先关联一个应用。',
    notes: [{ text: '应用：cli_a', button: { label: '更换', command: { kind: 'start', operation: 'link-app' }, variant: 'ghost' } }, { text: '普通说明' }],
  })
  const view = await mount(ConnectorAccountSectionEntry, props.props)
  for (const text of ['演示账号', '未连接', '先关联一个应用。', '普通说明', '与终端共用。']) expect(elementByText(view.container, text)).toBeTruthy()
  expect(view.container.querySelector('[data-connector-account="disconnected"][data-connector-account-key="@acme/fixture"]')).toBeTruthy()
  await click(view.container, '连接演示')
  await click(view.container, '更换')
  expect(props.start.mock.calls).toEqual([[KEY, 'connect'], [KEY, 'link-app']])
  expect(props.follow.mock.calls).toEqual([[KEY, OP], [KEY, OP]])
})

it('disables the buttons while a call is pending or the Host stream is down', async () => {
  const props = face()
  const answer = Promise.withResolvers<RemoteResult<ConnectorOperationId>>()
  props.start.mockReturnValueOnce(answer.promise)
  const view = await mount(ConnectorAccountSectionEntry, props.props)
  button(view.container, '连接演示').click()
  await settle()
  expect(allButtons(view.container).map(element => element.disabled)).toEqual([true])
  answer.resolve(STARTED)
  await settle()
  expect(allButtons(view.container).map(element => element.disabled)).toEqual([false])
  expect(props.failed).not.toHaveBeenCalled()
  const offline = face({ linked: false })
  const down = await mount(ConnectorAccountSectionEntry, offline.props)
  expect(allButtons(down.container).map(element => element.disabled)).toEqual([true])
})

it('asks before a button that changes the account outside DSH and starts it only after the user accepts', async () => {
  const props = sectionOf({
    phase: 'connected', status: '已连接', notes: [],
    buttons: [{ label: '退出登录', command: { kind: 'start', operation: 'sign-out' }, confirm: { title: '退出演示？', body: '终端也会退出。', label: '确认退出' } }],
  })
  const view = await mount(ConnectorAccountSectionEntry, props.props)
  button(view.container, '退出登录').click()
  await settle()
  expect(queryRole(view.container, 'dialog', '退出演示？')).toBeTruthy()
  expect(elementByText(view.container, '终端也会退出。')).toBeTruthy()
  await click(view.container, zh['action.cancel'])
  expect(queryRole(view.container, 'dialog')).toBeUndefined()
  button(view.container, '退出登录').click()
  await settle()
  await click(view.container, '确认退出')
  expect(queryRole(view.container, 'dialog')).toBeUndefined()
  expect(props.start.mock.calls).toEqual([[KEY, 'sign-out']])
})

it('disables an open confirmation while the Host stream is down', async () => {
  const display: ConnectorAccountDisplay = {
    phase: 'connected', status: '已连接', notes: [],
    buttons: [{ label: '退出登录', command: { kind: 'start', operation: 'sign-out' }, confirm: { title: '退出演示？', body: '终端也会退出。', label: '确认退出' } }],
  }
  const initial = sectionOf(display)
  const view = await mount(ConnectorAccountSectionEntry, initial.props)
  button(view.container, '退出登录').click()
  await settle()
  // The stream drops while the confirmation is open.
  const down = sectionOf(display, { linked: false })
  view.setProps(down.props)
  await settle()
  button(view.container, '确认退出').click()
  await settle()
  expect(button(view.container, '确认退出').disabled).toBe(true)
  expect(down.start).not.toHaveBeenCalled()
})

it.each<[string, ConnectorAccountDisplay['failure'], string]>([
  ['the guidance, then its diagnostic items', { text: '失败。', details: ['login', 'exit 3', 'internal'] }, '失败。 排障信息：login · exit 3 · internal'],
  ['the guidance alone without diagnostic items', { text: '失败。' }, '失败。'],
  ['the guidance alone for an empty diagnostic list', { text: '失败。', details: [] }, '失败。'],
])('reports %s', async (_name, failure, expected) => {
  const view = await mount(ConnectorAccountSectionEntry, sectionOf({ ...DISCONNECTED, ...failure === undefined ? {} : { failure } }).props)
  expect(queryRole(view.container, 'alert')?.textContent).toBe(expected)
})

it('reports a start whose result is a failure or whose call rejected, without following it', async () => {
  const props = face()
  props.start.mockResolvedValueOnce(REFUSED).mockRejectedValueOnce(new Error('Remote method is no longer mounted'))
  const view = await mount(ConnectorAccountSectionEntry, props.props)
  await click(view.container, '连接演示')
  expect(props.failed).toHaveBeenCalledOnce()
  expect(allButtons(view.container).map(element => element.disabled)).toEqual([false])
  await click(view.container, '连接演示')
  expect(props.failed).toHaveBeenCalledTimes(2)
  expect(props.follow).not.toHaveBeenCalled()
})

it('cancels the operation in progress and opens its authorization page again on request', async () => {
  const windowOpen = vi.spyOn(window, 'open').mockReturnValue(null)
  onTestFinished(() => { windowOpen.mockRestore() })
  const display: ConnectorAccountDisplay = {
    phase: 'connecting', status: '等待浏览器', notes: [],
    buttons: [{ label: '打开授权页', command: { kind: 'open' } }, { label: '取消', command: { kind: 'cancel' }, variant: 'ghost' }],
  }
  const props = face({}, [entry(display, { operation: { id: OP, authorizationUrl: 'https://example.com/a' } })])
  const view = await mount(ConnectorAccountSectionEntry, props.props)
  button(view.container, '打开授权页').click()
  expect(windowOpen).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer')
  await click(view.container, '取消')
  expect(props.cancel).toHaveBeenCalledWith(KEY, OP)
  expect(props.failed).not.toHaveBeenCalled()
  props.cancel.mockResolvedValueOnce(REFUSED)
  await click(view.container, '取消')
  expect(props.failed).toHaveBeenCalledOnce()
  // A cancel button with no operation in progress calls nothing.
  const idle = sectionOf(display)
  const idleView = await mount(ConnectorAccountSectionEntry, idle.props)
  await click(idleView.container, '取消')
  expect(idle.cancel).not.toHaveBeenCalled()
})

it('shows the latest notice with the registrant text or the shared failure copy', async () => {
  const toast = (notice: ConnectorAccountsState['notice']) => face({ notice }).props
  const view = await mount(ConnectorAccountToastEntry, toast(undefined))
  expect(view.container.textContent).toBe('')
  view.setProps(toast({ seq: 1, kind: 'succeeded', text: { en: 'Connected', zh: '演示已连接' } }))
  await settle()
  expect(elementByText(view.container, '演示已连接')).toBeTruthy()
  view.setProps(toast({ seq: 2, kind: 'action-failed' }))
  await settle()
  expect(elementByText(view.container, zh['notice.action-failed'])).toBeTruthy()
})
