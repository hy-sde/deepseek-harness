// @vitest-environment jsdom
/** What the Remote connection panel exposes during each login-code outcome. */
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  makeTranslate, mountComponent, settle, type ComponentMount,
} from '@deepseek-ai/dsh-client-test-runtime'
import { RemoteConnectionSection } from '../src/client/RemoteConnectionSection.ts'
import type { RemoteConnectionState } from '../src/client/remote-connection-controller.ts'
import type { LoginLinkState } from '../src/client/login-link-controller.ts'
import type { RemoteLoginId } from '../src/types.ts'
import { en, zh } from '../src/client/locales.ts'
import type {} from '../src/client/index.ts'
import { PairingApproval } from '../src/client/pairing-approval.ts'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

const ready: RemoteConnectionState = {
  deployment: { url: 'https://host.example/app/', availability: 'available', loginUrlAllowed: true, ticket: 'none', pollIntervalMs: 1000 },
  phase: 'ready', ticket: null, error: null, remainingSeconds: 120, retainDetails: false,
}
const ticket = { id: 'code-a' as RemoteLoginId, url: 'https://host.example/app/?login=qr#token=private', lifetimeMs: 120_000 }

const normalize = (value: string | null): string => (value ?? '').replace(/\s+/g, ' ').trim()
const accessibleName = (element: Element): string => {
  const label = element.getAttribute('aria-label')
  if (label !== null) return normalize(label)
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy === null) return normalize(element.textContent)
  return normalize(labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join(' '))
}
const accessible = (element: Element): boolean => {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (current.getAttribute('aria-hidden') === 'true') return false
  }
  return true
}
const queryRole = (root: ParentNode, role: string, name?: string): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find(element => accessible(element)
    && (name === undefined || accessibleName(element) === name))
const regions = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('section')]
  .filter(element => (element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby')) && accessible(element))
const region = (root: ParentNode, name: string): HTMLElement => {
  const hit = regions(root).find(element => accessibleName(element) === name)
  if (hit === undefined) throw new Error(`no region named ${name}: [${regions(root).map(element => accessibleName(element)).join(' | ')}]`)
  return hit
}
const queryRegion = (root: ParentNode, name: string): HTMLElement | undefined =>
  regions(root).find(element => accessibleName(element) === name)
const button = (root: ParentNode, name: string): HTMLButtonElement => {
  const hit = [...root.querySelectorAll<HTMLButtonElement>('button')].find(element => accessibleName(element) === name && accessible(element))
  if (hit === undefined) throw new Error(`no button named ${name}`)
  return hit
}
const queryButton = (root: ParentNode, name: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find(element => accessibleName(element) === name && accessible(element))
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
const hasText = (root: ParentNode, text: string): boolean => normalize(root.textContent).includes(normalize(text))

async function panel(
  overrides: Partial<RemoteConnectionState> = {}, language: 'en' | 'zh' = 'en',
  linkOverrides: Partial<LoginLinkState> = {}, pairingAvailable = false,
) {
  const state = createSnapshotStore({ ...ready, ...overrides })
  const linkState = createSnapshotStore<LoginLinkState>({ url: 'https://host.example/app/?token=private-login-token', phase: 'ready', copied: false, notice: null, sequence: 0, ...linkOverrides })
  const actions = { create: vi.fn(), cancel: vi.fn(), reload: vi.fn(), copyLink: vi.fn(), reloadLink: vi.fn(), dismissCopyNotice: vi.fn() }
  const approval = new PairingApproval({ decidePairing: vi.fn() }, async () => {})
  if (pairingAvailable) approval.activate()
  onTestFinished(() => { approval.dispose() })
  const snapshot = { status: 'live' as const, value: { requests: [], pollIntervalMs: 1000 }, failure: undefined }
  const useResource = vi.fn((_address: string) => ({ getSnapshot: () => snapshot, subscribe: () => () => {} }))
  const props = {
    ...actions, t: makeTranslate(language === 'en' ? en : zh),
    sources: { remoteConnection: state, loginLink: linkState, approval: approval.state },
    keyedSources: { resource: useResource },
    decide: vi.fn(), dismiss: vi.fn(),
  }
  const mount = await mountComponent(RemoteConnectionSection as never, props as never)
  mounts.push(mount)
  return { ...actions, state, linkState, useResource, mount, container: mount.container }
}

describe('Remote connection section', () => {
  const additionsCases: readonly { label: string; state: Partial<RemoteConnectionState> }[] = [
    { label: 'ready', state: {} },
    { label: 'loading', state: { phase: 'loading', deployment: null } },
    { label: 'unreachable', state: { deployment: { ...ready.deployment!, availability: 'unreachable-host' } } },
    { label: 'failed', state: { phase: 'error', deployment: null, error: 'loadFailed' } },
  ]

  it.each(additionsCases)('keeps pairing approvals visible when QR state is $label', async ({ state }) => {
    const { useResource, container } = await panel(state, 'en', {}, true)
    expect(region(container, 'Pairing requests')).toBeTruthy()
    expect(useResource).toHaveBeenCalledOnce()
    expect(useResource.mock.calls[0]?.[0]).toBe('dsh-resource://device-pairing/requests?retry=0')
  })

  it.each(['en', 'zh'] as const)('introduces the access address before QR login and pairing approvals in %s', async (language) => {
    const copy = language === 'en' ? en : zh
    const { container } = await panel({}, language, {}, true)
    const section = region(container, copy.title)
    expect([...section.querySelectorAll('h3')].map(heading => normalize(heading.textContent)))
      .toEqual([copy.addressTitle, copy.qrTitle, copy['pairing.title']])
    expect(regions(section)).toHaveLength(3)
    const description = elementByText(section, copy.addressDescription)
    expect(description).toBeTruthy()
    for (const card of regions(section)) {
      expect(hasText(card, copy.addressDescription)).toBe(false)
      expect(description!.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('separates QR and link login and shows no credential warnings before either action', async () => {
    const { create, copyLink, container } = await panel()
    expect(region(container, en.title)).toBeTruthy()
    expect(elementByText(container, en.warningTitle)).toBeUndefined()
    expect(elementByText(container, en.linkWarningTitle)).toBeUndefined()
    expect(elementByText(container, en.httpWarning)).toBeUndefined()
    expect(queryRole(container, 'img')).toBeUndefined()
    const qr = region(container, en.qrTitle)
    const link = region(container, en.addressTitle)
    expect(queryButton(qr, en.copyLink)).toBeUndefined()
    expect(queryButton(link, en.generate)).toBeUndefined()
    expect(hasText(qr, 'https://host.example/app/')).toBe(false)
    expect(qr.querySelector('code')).toBeNull()
    expect(elementByText(link, 'https://host.example/app/?token=private-login-token')).toBeTruthy()
    button(qr, en.generate).click()
    button(link, en.copyLink).click()
    expect(create).toHaveBeenCalledOnce()
    expect(copyLink).toHaveBeenCalledOnce()
  })

  it('renders a scannable SVG and countdown without printing or linking the secret URL', async () => {
    const { create, cancel, container } = await panel({ phase: 'pending', ticket })
    const qr = container.querySelector<SVGElement>('[role="img"]')
    expect(qr?.tagName.toLowerCase()).toBe('svg')
    expect(qr?.querySelector('path')).not.toBeNull()
    expect(queryRole(container, 'timer')?.textContent).toBe('Expires in 120s')
    expect(elementByText(container, en.warning)).toBeTruthy()
    expect(elementByText(container, en.linkWarning)).toBeUndefined()
    expect(document.body.textContent).not.toContain(ticket.url)
    expect(document.querySelector('a[href*="token="]')).toBeNull()
    button(container, en.regenerate).click()
    button(container, en.cancel).click()
    expect(create).toHaveBeenCalledOnce()
    expect(cancel).toHaveBeenCalledOnce()
  })

  it.each([
    ['en', 'unreachable-host'], ['en', 'untrusted-host'],
    ['zh', 'unreachable-host'], ['zh', 'untrusted-host'],
  ] as const)('shows %s guidance for %s before the address and keeps pairing available', async (language, availability) => {
    const copy = language === 'en' ? en : zh
    const url = availability === 'unreachable-host' ? 'http://127.0.0.1:5432/' : 'https://untrusted.example/app/'
    const deployment = { ...ready.deployment!, url, availability, loginUrlAllowed: false }
    const { copyLink, container } = await panel({ deployment }, language, { copied: true }, true)
    const section = region(container, copy.title)
    const message = copy[availability].split('\n')[0]!
    const notice = elementByText(section, message)
    expect(notice).toBeTruthy()
    expect(notice!.closest('[role="status"]')).not.toBeNull()
    for (const card of regions(section)) {
      expect(hasText(card, message)).toBe(false)
      expect(notice!.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    const address = region(section, copy.addressTitle)
    expect(elementByText(address, url)).toBeTruthy()
    const copyAddress = button(address, copy.copyLink)
    expect(copyAddress.disabled).toBe(false)
    copyAddress.click()
    expect(copyLink).toHaveBeenCalledOnce()
    expect(queryRegion(section, copy.qrTitle)).toBeUndefined()
    expect(region(section, copy['pairing.title'])).toBeTruthy()
    expect(queryRole(container, 'img')).toBeUndefined()
    expect(elementByText(container, copy.addressDescription)).toBeUndefined()
    expect(elementByText(container, copy.warning)).toBeUndefined()
    expect(elementByText(container, copy.linkWarning)).toBeUndefined()
    expect(document.body.textContent).not.toContain('private-login-token')
  })

  it.each(['en', 'zh'] as const)('allows HTTP code creation with a plaintext reminder in %s', async (language) => {
    const copy = language === 'en' ? en : zh
    const first = await panel({ deployment: { ...ready.deployment!, url: 'http://host.example/app/' } }, language)
    expect(elementByText(first.container, copy.httpWarning)).toBeUndefined()
    expect(elementByText(first.container, copy.warning)).toBeUndefined()
    const generate = button(first.container, copy.generate)
    expect(generate.disabled).toBe(false)
    generate.click()
    expect(first.create).toHaveBeenCalledOnce()
    const second = await panel({ deployment: { ...ready.deployment!, url: 'http://host.example/app/' }, phase: 'pending', ticket }, language)
    expect(elementByText(second.container, copy.httpWarning)).toBeTruthy()
    expect(elementByText(second.container, copy.warning)).toBeTruthy()
  })

  it.each(['loading', 'creating', 'cancelling'] as const)('hides the QR and prevents duplicate gestures while %s', async (phase) => {
    const { container } = await panel({ phase, ticket })
    expect(queryRole(container, 'status', en[phase])).toBeTruthy()
    expect(queryRole(container, 'img')).toBeUndefined()
    expect(button(container, en.regenerate).disabled).toBe(true)
    expect(button(container, en.cancel).disabled).toBe(true)
  })

  it.each(['loading', 'creating'] as const)('keeps the generation label while %s without a previous QR', async (phase) => {
    const { container } = await panel({ phase })
    const qr = region(container, en.qrTitle)
    expect(button(qr, en.generate).disabled).toBe(true)
  })

  it('keeps the link card and its focus while the QR is generated or refreshed', async () => {
    const { state, copyLink, container } = await panel({ phase: 'pending', ticket }, 'en', { copied: true })
    const qr = region(container, en.qrTitle)
    const link = region(container, en.addressTitle)
    const copy = button(link, en.copyLink)
    copy.focus()
    for (const phase of ['creating', 'loading'] as const) {
      state.update((value) => { value.phase = phase; value.ticket = null })
      await settle()
      expect(region(container, en.qrTitle)).toBe(qr)
      expect(queryRole(qr, 'status', en[phase])).toBeTruthy()
      expect(queryRole(qr, 'img')).toBeUndefined()
      expect(queryRole(qr, 'timer')).toBeUndefined()
      expect(region(container, en.addressTitle)).toBe(link)
      expect(button(link, en.copyLink)).toBe(copy)
      expect(copy.disabled).toBe(false)
      expect(document.activeElement).toBe(copy)
      expect(elementByText(link, en.linkWarning)).toBeTruthy()
    }
    copy.click()
    expect(copyLink).toHaveBeenCalledOnce()
    state.update((value) => { value.phase = 'pending'; value.ticket = ticket; value.remainingSeconds = 90 })
    await settle()
    expect(queryRole(qr, 'img')?.getAttribute('aria-label')).toBe(en.qr)
    expect(queryRole(qr, 'timer')?.textContent).toBe('Expires in 90s')
  })

  it('retains the countdown and warning while only the QR is replaced', async () => {
    const { state, container } = await panel({ phase: 'pending', ticket })
    const qr = region(container, en.qrTitle)
    const timer = queryRole(qr, 'timer')
    const warning = elementByText(qr, en.warning)
    state.update((value) => { value.phase = 'creating'; value.ticket = null; value.retainDetails = true })
    await settle()
    expect(queryRole(qr, 'img')).toBeUndefined()
    expect(queryRole(qr, 'status', en.creating)).toBeTruthy()
    expect(button(qr, en.regenerate).disabled).toBe(true)
    expect(queryRole(qr, 'timer')).toBe(timer)
    expect(elementByText(qr, en.warning)).toBe(warning)
    expect(timer?.textContent).toBe('Expires in 120s')
    expect(document.body.textContent).not.toContain(ticket.url)
    state.update((value) => { value.phase = 'pending'; value.ticket = ticket; value.remainingSeconds = 90; value.retainDetails = false })
    await settle()
    expect(queryRole(qr, 'img')?.getAttribute('aria-label')).toBe(en.qr)
    expect(queryRole(qr, 'timer')).toBe(timer)
    expect(timer?.textContent).toBe('Expires in 90s')
    expect(elementByText(qr, en.warning)).toBe(warning)
  })

  it.each(['used', 'expired', 'replaced'] as const)('shows %s as a settled outcome with no QR', async (phase) => {
    const { container } = await panel({ phase })
    expect(queryRole(container, 'status')?.textContent).toBe(en[phase])
    expect(queryRole(container, 'img')).toBeUndefined()
    expect(button(container, en.regenerate)).toBeTruthy()
  })

  it.each(['en', 'zh'] as const)('offers QR generation after cancellation without a success message in %s', async (language) => {
    const copy = language === 'en' ? en : zh
    const { create, container } = await panel({ phase: 'cancelled' }, language)
    const qr = region(container, copy.qrTitle)
    expect(queryRole(qr, 'img')).toBeUndefined()
    expect(queryRole(qr, 'timer')).toBeUndefined()
    expect(queryRole(qr, 'status')).toBeUndefined()
    expect(elementByText(qr, copy.warning)).toBeUndefined()
    expect(queryButton(qr, copy.cancel)).toBeUndefined()
    expect(queryButton(qr, copy.regenerate)).toBeUndefined()
    const generate = button(qr, copy.generate)
    expect(generate.disabled).toBe(false)
    generate.click()
    expect(create).toHaveBeenCalledOnce()
  })

  it('keeps an uncertain code hidden and offers status recovery and cancellation', async () => {
    const { reload, cancel, container } = await panel({ phase: 'error', error: 'statusFailed', ticket })
    expect(queryRole(container, 'alert')?.textContent).toBe(en.statusFailed)
    expect(queryRole(container, 'img')).toBeUndefined()
    button(container, en.retry).click()
    button(container, en.cancel).click()
    expect(reload).toHaveBeenCalledOnce()
    expect(cancel).toHaveBeenCalledOnce()
  })

  it.each([
    { language: 'en', cached: false }, { language: 'zh', cached: false },
    { language: 'en', cached: true }, { language: 'zh', cached: true },
  ] as const)('keeps a failed address read recoverable in $language (cached address: $cached)', async ({ language, cached }) => {
    const copy = language === 'en' ? en : zh
    const deployment = cached ? { ...ready.deployment!, availability: 'untrusted-host' as const, loginUrlAllowed: false } : null
    const { reload, container } = await panel({ phase: 'error', deployment, error: 'loadFailed' }, language)
    const address = region(container, copy.addressTitle)
    expect(queryRole(address, 'alert')?.textContent).toBe(copy.loadFailed)
    if (deployment !== null) expect(elementByText(address, deployment.url)).toBeTruthy()
    expect(queryRegion(container, copy.qrTitle)).toBeUndefined()
    expect(elementByText(container, copy.addressDescription)).toBeUndefined()
    button(address, copy.retry).click()
    expect(reload).toHaveBeenCalledOnce()
    const loading = await panel({ phase: 'loading', deployment: null }, language)
    expect(queryRole(loading.container, 'status', copy.loading)).toBeTruthy()
    expect(loading.container.querySelector('button')).toBeNull()
  })

  it.each([
    ['en', 'Expires in 0s', 'Scan to sign in directly.'],
    ['zh', '0 秒后过期', '扫码后直接登录'],
  ] as const)('shows the localized countdown without a separate scan instruction in %s', async (language, countdown, scanInstruction) => {
    const copy = language === 'en' ? en : zh
    const { container } = await panel({ phase: 'pending', ticket, remainingSeconds: 0 }, language)
    expect(region(container, copy.title)).toBeTruthy()
    expect(queryRole(container, 'img')?.getAttribute('aria-label')).toBe(copy.qr)
    expect(queryRole(container, 'timer')?.textContent).toBe(countdown)
    expect(elementByText(container, copy.warningTitle)).toBeTruthy()
    expect(elementByText(container, scanInstruction)).toBeUndefined()
  })

  it.each(['en', 'zh'] as const)('keeps the copy label while showing credential warnings only after success in %s', async (language) => {
    const copy = language === 'en' ? en : zh
    const { linkState, container } = await panel({}, language)
    const action = button(region(container, copy.addressTitle), copy.copyLink)
    expect(elementByText(container, copy.linkWarning)).toBeUndefined()
    linkState.update((state) => { state.phase = 'copying' })
    await settle()
    expect(button(container, copy.copyLink)).toBe(action)
    expect(action.disabled).toBe(true)
    expect(elementByText(container, copy.linkWarning)).toBeUndefined()
    linkState.update((state) => { state.phase = 'ready'; state.copied = true })
    await settle()
    expect(button(container, copy.copyLink)).toBe(action)
    expect(action.disabled).toBe(false)
    expect(elementByText(container, copy.linkWarning)).toBeTruthy()
    expect(elementByText(container, copy.warning)).toBeUndefined()
    expect(elementByText(container, 'https://host.example/app/?token=private-login-token')).toBeTruthy()
  })

  it.each([
    ['en', 'loading'], ['zh', 'loading'],
    ['en', 'error'], ['zh', 'error'],
  ] as const)('copies the plain address in %s while the credential read is %s without a warning or retry', async (language, phase) => {
    const copy = language === 'en' ? en : zh
    const { reloadLink, copyLink, linkState, container } = await panel({}, language, { phase, url: null, copied: phase === 'loading' })
    const link = region(container, copy.addressTitle)
    expect(elementByText(link, ready.deployment!.url)).toBeTruthy()
    expect(link.querySelectorAll('button')).toHaveLength(1)
    expect(queryRole(link, 'alert')).toBeUndefined()
    expect(queryButton(link, copy.retry)).toBeUndefined()
    const action = button(link, copy.copyLink)
    expect(action.disabled).toBe(false)
    action.click()
    expect(copyLink).toHaveBeenCalledOnce()
    expect(reloadLink).not.toHaveBeenCalled()
    expect(button(container, copy.generate).disabled).toBe(false)
    expect(elementByText(container, copy.linkWarning)).toBeUndefined()
    linkState.update((state) => { state.phase = 'copying'; state.copied = false })
    await settle()
    expect(button(link, copy.copyLink)).toBe(action)
    expect(action.disabled).toBe(true)
    linkState.update((state) => { state.phase = 'ready'; state.url = 'https://host.example/app/?token=retry-token' })
    await settle()
    expect(button(link, copy.copyLink)).toBe(action)
    expect(link.querySelectorAll('button')).toHaveLength(1)
    expect(queryRole(link, 'alert')).toBeUndefined()
    expect(action.disabled).toBe(false)
    action.click()
    expect(copyLink).toHaveBeenCalledTimes(2)
    expect(elementByText(container, copy.linkWarning)).toBeUndefined()
  })
})
