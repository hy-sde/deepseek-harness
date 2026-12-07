// @vitest-environment jsdom
/** The General settings switch follows the accepted Host value and reports refused or failed writes. */
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { mountComponent, makeTranslate, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { SettingsRow, type CardSettings } from '../src/client/SettingsRow.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function fixture(snapshot: Partial<ConfigFormSnapshot<CardSettings>> = {}) {
  const store = createSnapshotStore<ConfigFormSnapshot<CardSettings>>({
    status: 'ready', value: { enabled: true }, base: {}, user: {}, revision: 0, writable: true, ...snapshot,
  })
  const setEnabled = vi.fn(async (enabled: boolean) => {
    store.set({ ...store.getSnapshot(), value: { enabled } })
    return true
  })
  const props = { sources: { cardSettings: store }, setEnabled, t: makeTranslate(en) }
  return { props, setEnabled, store }
}

const switchButton = (container: HTMLElement): HTMLButtonElement | null =>
  container.querySelector<HTMLButtonElement>('button[role="switch"]')

it('shows the accepted value with its copy and writes a toggle', async () => {
  const { props, setEnabled } = fixture()
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
  const mount = await mountComponent(SettingsRow as never, props as never)
  expect(mount.container.textContent).toContain(en['settings.title'])
  expect(mount.container.textContent).toContain(en['settings.description'])
  expect(mount.container.textContent).not.toContain(en['settings.details'])
  mount.container.querySelector<HTMLButtonElement>(`button[aria-label="${en['settings.detailsLabel']}"]`)!.click()
  await settle()
  expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(en['settings.details'])
  const toggle = switchButton(mount.container)!
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  toggle.click()
  await vi.waitFor(() => { expect(switchButton(mount.container)?.getAttribute('aria-checked')).toBe('false') })
  expect(setEnabled).toHaveBeenCalledWith(false)
  expect(mount.container.querySelector('[role="alert"]')).toBeNull()
  await mount.dispose()
})

it.each(['refused', 'rejected'] as const)('keeps the accepted value and reports a %s write', async (failure) => {
  const { props, setEnabled } = fixture()
  if (failure === 'refused') setEnabled.mockResolvedValueOnce(false)
  else setEnabled.mockRejectedValueOnce(new Error('Disconnected'))
  const mount = await mountComponent(SettingsRow as never, props as never)
  switchButton(mount.container)!.click()
  const alert = await vi.waitFor(() => {
    const found = mount.container.querySelector('[role="alert"]')
    if (found === null) throw new Error('no alert yet')
    return found
  })
  expect(alert.textContent).toBe(en['settings.error'])
  expect(switchButton(mount.container)?.getAttribute('aria-checked')).toBe('true')
  await mount.dispose()
})

it('disables the switch while a write is pending and until the Host value is ready and writable', async () => {
  const { props, setEnabled } = fixture()
  const pending = Promise.withResolvers<boolean>()
  setEnabled.mockReturnValueOnce(pending.promise)
  const mount = await mountComponent(SettingsRow as never, props as never)
  switchButton(mount.container)!.click()
  await vi.waitFor(() => { expect(switchButton(mount.container)?.hasAttribute('disabled')).toBe(true) })
  pending.resolve(true)
  await vi.waitFor(() => { expect(switchButton(mount.container)?.hasAttribute('disabled')).toBe(false) })
  await mount.dispose()
  for (const snapshot of [{ status: 'loading' as const, value: undefined }, { writable: false }]) {
    const view = await mountComponent(SettingsRow as never, fixture(snapshot).props as never)
    const toggle = switchButton(view.container)!
    expect(toggle.hasAttribute('disabled')).toBe(true)
    expect(toggle.getAttribute('aria-checked')).toBe(snapshot.status === 'loading' ? 'false' : 'true')
    await view.dispose()
  }
})
