// @vitest-environment jsdom
/** Owner decisions remain visible outside Settings; the approval card shows only live requests. */
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type { ResourceSnapshot } from '@deepseek-ai/dsh-client-resources/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { PairingDecisionResult, PairingRequestId, PairingRequestsValue } from '../src/types.ts'
import { PairingApproval } from '../src/client/pairing-approval.ts'
import { PairingRequests, PairingToast } from '../src/client/PairingRequests.ts'
import { en, zh, ja, es, fr, de, ru, pt } from '../src/client/locales.ts'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

const normalize = (value: string | null): string => (value ?? '').replace(/\s+/g, ' ').trim()
const accessibleName = (element: Element): string => {
  const label = element.getAttribute('aria-label')
  if (label !== null) return normalize(label)
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy === null) return normalize(element.textContent)
  return normalize(labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' '))
}
const queryRole = (root: ParentNode, role: string, name?: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find(element => name === undefined || accessibleName(element) === name)
const queryRegion = (root: ParentNode, name: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>('section')]
    .find(element => (element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby')) && accessibleName(element) === name)
const queryButton = (root: ParentNode, name: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find(element => accessibleName(element) === name)
const button = (root: ParentNode, name: string): HTMLButtonElement => {
  const hit = queryButton(root, name)
  if (hit === undefined) throw new Error(`no button named ${name}`)
  return hit
}
const heading = (root: ParentNode, level: number, name?: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>(`h${level}`)].find(element => name === undefined || accessibleName(element) === name)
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
const allButtons = (root: ParentNode): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>('button')]

function fixture(sourceIp: string | null = '192.0.2.17') {
  const decide = vi.fn<() => Promise<RemoteResult<PairingDecisionResult>>>().mockResolvedValue({ ok: true, value: 'approved' })
  const approval = new PairingApproval({ decidePairing: decide }, async () => {})
  approval.activate()
  const value: PairingRequestsValue = {
    requests: [{ id: 'request-one' as PairingRequestId, code: 'ABCD2345', authority: 'https://host.example', sourceIp, expiresInMs: 60000 }],
    pollIntervalMs: 1000,
  }
  const state = createSnapshotStore<ResourceSnapshot<PairingRequestsValue>>({ status: 'live', failure: undefined, value })
  const atoms = new SnapshotAtoms()
  const useResource = vi.fn((_address: string) => atoms.of(state))
  const props = {
    sources: { approval: approval.state },
    resource: (address: string) => useResource(address),
    decide: (id: PairingRequestId, decision: 'allow' | 'deny') => approval.decide(id, decision),
    dismiss: () => { approval.dismiss() }, t: makeTranslate(en),
  }
  const toastProps = { sources: { approval: approval.state }, dismiss: () => { approval.dismiss() }, t: makeTranslate(en) }
  return { decide, approval, state, useResource, props, toastProps, value }
}

async function mount(component: unknown, props: Record<string, unknown>): Promise<ComponentMount> {
  const mounted = await mountComponent(component as never, { ...props } as never)
  mounts.push(mounted)
  return mounted
}

it('shows the code and source IP, then announces the decision after Settings closes during submission', async () => {
  const { props, toastProps, decide, approval, state } = fixture()
  const pending = Promise.withResolvers<RemoteResult<PairingDecisionResult>>()
  decide.mockReturnValueOnce(pending.promise)
  try {
    const section = await mount(PairingRequests, props)
    const toast = await mount(PairingToast, toastProps)
    expect(heading(section.container, 2)).toBeUndefined()
    expect(heading(section.container, 3, en['pairing.title'])).toBeTruthy()
    expect(queryRegion(section.container, en['pairing.title'])).toBeTruthy()
    expect(queryRole(section.container, 'note')?.textContent).toBe(en['pairing.permission'])
    expect(allButtons(section.container).map(item => item.textContent)).toEqual([en['pairing.approve'], en['pairing.deny']])
    expect(elementByText(section.container, 'ABCD 2345')).toBeTruthy()
    expect(elementByText(section.container, en['pairing.sourceIp'])).toBeTruthy()
    expect(elementByText(section.container, '192.0.2.17')).toBeTruthy()
    expect(elementByText(section.container, 'https://host.example')).toBeUndefined()
    button(section.container, en['pairing.approve']).click()
    await section.dispose()
    pending.resolve({ ok: true, value: 'approved' })
    await vi.waitFor(() => { expect(elementByText(toast.container, en['pairing.approved'])).toBeTruthy() })
    expect(decide).toHaveBeenCalledWith('request-one', 'allow', expect.any(AbortSignal))
    expect(elementByText(toast.container, en['pairing.approved'])).toBeTruthy()
  } finally {
    pending.resolve({ ok: true, value: 'unavailable' })
    approval.dispose()
    state.set({ status: 'failed', failure: undefined, value: undefined })
  }
})

it.each(Object.entries({ en, zh, ja, es, fr, de, ru, pt }))('labels the source IP in %s and renders unknown or the full IPv6 address', async (_language, dictionary) => {
  const { approval, state, value, props } = fixture(null)
  const ipv6 = '2001:0db8:1234:5678:90ab:cdef:1234:5678'
  try {
    const view = await mount(PairingRequests, { ...props, t: makeTranslate(dictionary) })
    expect(elementByText(view.container, dictionary['pairing.sourceIp'])).toBeTruthy()
    expect(elementByText(view.container, dictionary['pairing.sourceIpUnknown'])).toBeTruthy()
    expect(elementByText(view.container, 'https://host.example')).toBeUndefined()
    state.set({ ...state.getSnapshot(), value: { ...value, requests: value.requests.map(row => ({ ...row, sourceIp: ipv6 })) } })
    await settle()
    expect(elementByText(view.container, ipv6)).toBeTruthy()
    expect(elementByText(view.container, dictionary['pairing.sourceIpUnknown'])).toBeUndefined()
    expect(elementByText(view.container, 'https://host.example')).toBeUndefined()
  } finally { approval.dispose() }
})

it('keeps a failed operation row visible and serializes decisions', async () => {
  const { props, toastProps, decide, approval } = fixture()
  const pending = Promise.withResolvers<RemoteResult<PairingDecisionResult>>()
  decide.mockReturnValueOnce(pending.promise)
  try {
    const section = await mount(PairingRequests, props)
    const toast = await mount(PairingToast, toastProps)
    button(section.container, en['pairing.deny']).click()
    await settle()
    expect(button(section.container, en['pairing.approve']).hasAttribute('disabled')).toBe(true)
    pending.reject(new Error('response lost'))
    await pending.promise.catch(() => undefined)
    await vi.waitFor(() => { expect(elementByText(toast.container, en['pairing.failed'])).toBeTruthy() })
    expect(elementByText(section.container, 'ABCD 2345')).toBeTruthy()
    expect(button(section.container, en['pairing.approve']).hasAttribute('disabled')).toBe(false)
  } finally { approval.dispose() }
})

it('hides stalled requests during a read failure and shows the latest requests after retry', async () => {
  const { props, approval, state, value, useResource } = fixture()
  try {
    const view = await mount(PairingRequests, props)
    expect(elementByText(view.container, 'ABCD 2345')).toBeTruthy()
    expect(queryRole(view.container, 'note')?.textContent).toBe(en['pairing.permission'])

    state.set({ ...state.getSnapshot(), status: 'failed' })
    await settle()
    expect(queryRole(view.container, 'alert')?.textContent).toBe(en['pairing.readFailed'])
    expect(elementByText(view.container, 'ABCD 2345')).toBeUndefined()
    expect(queryRole(view.container, 'status')).toBeUndefined()
    expect(queryRole(view.container, 'note')).toBeUndefined()
    expect(allButtons(view.container).map(item => item.textContent)).toEqual([en['pairing.retry']])

    state.set({ status: 'loading', value: undefined, failure: undefined })
    button(view.container, en['pairing.retry']).click()
    await settle()
    expect(useResource).toHaveBeenLastCalledWith('dsh-resource://device-pairing/requests?retry=1')
    expect(queryRole(view.container, 'status', en['pairing.loading'])).toBeTruthy()
    expect(queryRole(view.container, 'note')).toBeUndefined()

    state.set({
      ...state.getSnapshot(), status: 'live',
      value: { ...value, requests: value.requests.map(row => ({ ...row, code: 'WXYZ6789' })) },
    })
    await settle()
    expect(elementByText(view.container, 'WXYZ 6789')).toBeTruthy()
    expect(elementByText(view.container, 'ABCD 2345')).toBeUndefined()
    expect(queryRole(view.container, 'alert')).toBeUndefined()
    expect(queryRole(view.container, 'note')?.textContent).toBe(en['pairing.permission'])
    expect(button(view.container, en['pairing.approve']).hasAttribute('disabled')).toBe(false)
  } finally { approval.dispose() }
})

it('shows only pairing instructions once an empty list loads', async () => {
  const { props, approval, state } = fixture()
  state.set({ status: 'loading', value: undefined, failure: undefined })
  try {
    const view = await mount(PairingRequests, props)
    expect(queryRole(view.container, 'status', en['pairing.loading'])).toBeTruthy()
    expect(elementByText(view.container, en['pairing.permission'])).toBeUndefined()
    state.set({ ...state.getSnapshot(), status: 'live', value: { requests: [], pollIntervalMs: 1000 } })
    view.setProps({ ...props, t: makeTranslate(zh) })
    await settle()
    expect(heading(view.container, 3, zh['pairing.title'])).toBeTruthy()
    expect(elementByText(view.container, zh['pairing.description'])).toBeTruthy()
    expect(queryRole(view.container, 'status')).toBeUndefined()
    expect(queryRole(view.container, 'note')).toBeUndefined()
    expect(allButtons(view.container)).toHaveLength(0)
    state.set({ ...state.getSnapshot(), status: 'failed' })
    await settle()
    expect(queryRole(view.container, 'alert')?.textContent).toBe(zh['pairing.readFailed'])
    expect(queryRole(view.container, 'status')).toBeUndefined()
  } finally { approval.dispose() }
})

it('removes the permission warning when the last pending request leaves the list', async () => {
  const { props, approval, state } = fixture()
  try {
    const view = await mount(PairingRequests, props)
    expect(queryRole(view.container, 'note')?.textContent).toBe(en['pairing.permission'])
    state.set({ ...state.getSnapshot(), status: 'live', value: { requests: [], pollIntervalMs: 1000 } })
    await settle()
    expect(queryRole(view.container, 'note')).toBeUndefined()
    expect(elementByText(view.container, 'ABCD 2345')).toBeUndefined()
    expect(queryRole(view.container, 'status')).toBeUndefined()
  } finally { approval.dispose() }
})
