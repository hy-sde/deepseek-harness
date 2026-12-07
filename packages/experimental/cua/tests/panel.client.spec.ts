// @vitest-environment jsdom
/** Permission UI distinguishes missing privileges, uncertainty, and application consent. */
import { mountComponent, makeTranslate, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { CuaApplicationId, CuaApplicationState, CuaSystemPermissionState } from '../src/access-types.ts'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { afterEach, expect, it, vi } from 'vitest'
import {
  PermissionPanel, PermissionSetup, PermissionToast,
} from '../src/client/PermissionPanel.ts'
import type { PermissionView } from '../src/client/controller.ts'
import { en, zh } from '../src/client/locales.ts'

const mounts = new Set<{ dispose: () => Promise<void> }>()
afterEach(async () => {
  for (const mount of mounts) await mount.dispose()
  mounts.clear()
  document.body.replaceChildren()
  vi.useRealTimers()
})

const value: CuaApplicationState & { system: Extract<CuaSystemPermissionState, { platform: 'darwin' }> } = { system: { platform: 'darwin' as const, accessibility: false, screenRecording: true,
  helper: { pid: 9, path: '/native/helper' }, parent: { pid: 8, path: '/host/node' } },
allowedApps: [], blockedApps: [], persistentAvailable: true }

function observe(value: CuaApplicationState & { system: CuaSystemPermissionState }) {
  return { system: { value: value.system, busy: false, error: null },
    applications: { value, busy: false, error: null }, icons: { value: {}, busy: false, error: null }, busy: false }
}

function fixture() {
  const state = createSnapshotStore<PermissionView>({
    windowsProvider: { value: null, busy: false, error: null },
    runtime: { value: { persistent: false, writable: true }, busy: false, error: null },
    system: { value: null, busy: true, error: null }, applications: { value: null, busy: true, error: null },
    icons: { value: null, busy: true, error: null }, busy: true, changing: false, toast: null,
  })
  const preset = createSnapshotStore<ConfigFormSnapshot<{ default: string; selectedDefault?: string }>>({
    status: 'ready', value: { default: 'standard', selectedDefault: 'ptc' },
    base: {}, user: {}, revision: 1, writable: true,
  })
  const refresh = vi.fn()
  const props = { sources: { cuaPermissions: state, cuaDefaultPreset: preset }, t: makeTranslate(en),
    setPersistentPtc: vi.fn(async () => true),
    setPtcDefault: vi.fn(async () => true),
    refresh, request: vi.fn(), openSettings: vi.fn(), revoke: vi.fn(),
    retryApproval: vi.fn(), dismissToast: vi.fn(),
  }
  return { state, preset, props,
    publish(patch: Partial<PermissionView>) { state.set({ ...state.getSnapshot(), ...patch }) },
  }
}

/** Accessible-name element queries over one mounted container. */
class Dom {
  constructor(readonly container: HTMLElement) {}

  private elements(role: string): HTMLElement[] {
    if (role === 'region') return [...this.container.querySelectorAll<HTMLElement>('[role="region"], section[aria-label]')]
    if (role === 'group') return [...this.container.querySelectorAll<HTMLElement>('[role="group"]')]
    const tag = role === 'dialog' ? 'dialog' : role
    return [...this.container.querySelectorAll<HTMLElement>(`[role="${role}"], ${tag}`)]
  }

  private accessibleName(element: HTMLElement): string {
    return (element.getAttribute('aria-label') ?? element.textContent ?? '').trim()
  }

  byRole(role: string, name?: string): HTMLElement {
    const found = this.elements(role).filter(element => name === undefined || this.accessibleName(element) === name)
    if (found.length === 0) throw new Error(`no ${role} named ${String(name)}`)
    return found[0]!
  }

  queryRole(role: string, name?: string): HTMLElement | null {
    const found = this.elements(role).filter(element => name === undefined || this.accessibleName(element) === name)
    return found[0] ?? null
  }

  allByRole(role: string, name?: string): HTMLElement[] {
    return this.elements(role).filter(element => name === undefined || this.accessibleName(element) === name)
  }

  byText(text: string): HTMLElement {
    const found = this.texts(text)
    if (found.length === 0) throw new Error(`no text ${text}`)
    return found[0]!
  }

  texts(text: string): HTMLElement[] {
    const matches = [...this.container.querySelectorAll<HTMLElement>('*')]
      .filter(element => (element.textContent ?? '').trim() === text)
      .filter(element => ![...element.children].some(child => (child.textContent ?? '').trim() === text))
    return matches
  }

  queryText(text: string): HTMLElement | null {
    return this.texts(text)[0] ?? null
  }

  byTitle(title: string): HTMLElement {
    const found = this.container.querySelector<HTMLElement>(`[title="${title}"]`)
    if (found === null) throw new Error(`no title ${title}`)
    return found
  }

  within(element: HTMLElement): Dom {
    return new Dom(element)
  }
}

const body = () => new Dom(document.body)

function click(element: Element | null | undefined): void {
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

async function mount<T>(component: never,
  props: T): Promise<{ container: HTMLElement; dispose: () => Promise<void>; setProps: (props: T) => void }> {
  const view = await mountComponent(component, props as never)
  mounts.add(view)
  await settle()
  return view as never
}

it('requests only a missing privilege and leaves OS attribution to the system prompt', async () => {
  const f = fixture()
  const shown = await mount(PermissionPanel as never, f.props)
  expect(f.props.refresh).toHaveBeenCalledOnce()
  f.publish({ ...observe(value) })
  await settle()
  click(body().byRole('button', en.request))
  expect(f.props.request).toHaveBeenCalledWith('accessibility')
  expect(body().queryRole('button', en.settings)).toBeNull()
  const allowed = body().byRole('button', en.granted)
  expect(allowed.getAttribute('title')).toBe(en.settings)
  click(allowed)
  expect(f.props.openSettings.mock.calls).toEqual([['screenRecording']])
  window.dispatchEvent(new Event('focus'))
  expect(f.props.refresh).toHaveBeenCalledTimes(2)
  await shown.dispose()
  window.dispatchEvent(new Event('focus'))
  expect(f.props.refresh).toHaveBeenCalledTimes(2)
})

it.each([en, zh])('changes the default from the detail page and retains a refused write for retry', async (dictionary) => {
  const f = fixture()
  f.preset.set({ ...f.preset.getSnapshot(), value: { default: 'standard' } })
  f.publish({ ...observe(value) })
  await mount(PermissionPanel as never, { ...f.props, t: makeTranslate(dictionary) })
  const group = body().byRole('group', dictionary.defaultTitle)
  expect(body().within(group).byText(dictionary.defaultBody)).toBeTruthy()
  expect(f.props.setPtcDefault).not.toHaveBeenCalled()
  const write = Promise.withResolvers<boolean>()
  f.props.setPtcDefault.mockReturnValueOnce(write.promise)
  click(body().within(group).byRole('button', dictionary.defaultConfirm))
  await settle()
  expect(body().within(group).byRole('button', dictionary.defaultConfirm).hasAttribute('disabled')).toBe(true)
  write.resolve(false)
  await write.promise
  await settle()
  expect(body().byRole('alert').textContent).toBe(dictionary.defaultNotSaved)
  click(body().within(group).byRole('button', dictionary.defaultConfirm))
  await settle()
  expect(body().queryRole('alert')).toBeNull()
  expect(f.props.setPtcDefault).toHaveBeenCalledTimes(2)
  f.preset.set({ ...f.preset.getSnapshot(), value: { default: 'standard', selectedDefault: 'ptc' } })
  await settle()
  expect(body().within(group).byRole('button', dictionary.defaultSet).hasAttribute('disabled')).toBe(true)
})

it('dismisses activation when permissions are ready without changing the default', async () => {
  const f = fixture(), onDismiss = vi.fn()
  f.preset.set({ ...f.preset.getSnapshot(), value: { default: 'standard', selectedDefault: 'minimal' } })
  f.publish({ ...observe({ ...value, system: { ...value.system, accessibility: true } }) })
  await mount(PermissionSetup as never, { ...f.props, onDismiss, onOpenDetails: vi.fn() })
  expect(onDismiss).toHaveBeenCalledOnce()
  expect(body().queryRole('dialog')).toBeNull()
  expect(f.props.setPtcDefault).not.toHaveBeenCalled()
})

it.each([new Error('offline'), 'offline'])('reports a failed default-mode request on the detail page', async (error) => {
  const f = fixture()
  f.preset.set({ ...f.preset.getSnapshot(), value: { default: 'standard' } })
  f.props.setPtcDefault.mockRejectedValueOnce(error)
  await mount(PermissionPanel as never, f.props)
  click(body().byRole('button', en.defaultConfirm))
  await settle()
  expect(body().byRole('alert').textContent).toContain('offline')
})

it('waits for the settings document and recognizes PTC as the deployment default', async () => {
  const f = fixture()
  f.preset.set({ ...f.preset.getSnapshot(), status: 'loading', value: undefined })
  await mount(PermissionPanel as never, f.props)
  expect(body().queryRole('button', en.defaultConfirm)).toBeNull()
  f.preset.set({ ...f.preset.getSnapshot(), status: 'ready', value: { default: 'ptc' } })
  await settle()
  expect(body().byRole('button', en.defaultSet).hasAttribute('disabled')).toBe(true)
  expect(f.props.setPtcDefault).not.toHaveBeenCalled()
})

it.each(['unavailable', 'ready'] as const)('explains why the %s settings document cannot change the default', async (status) => {
  const f = fixture()
  f.preset.set({ ...f.preset.getSnapshot(), status, writable: false,
    value: status === 'ready' ? { default: 'standard' } : undefined })
  await mount(PermissionPanel as never, f.props)
  expect(body().byRole('alert').textContent).toBe(status === 'ready' ? en.defaultReadOnly : en.defaultUnavailable)
  expect(body().byRole('button', en.defaultConfirm).hasAttribute('disabled')).toBe(true)
  expect(f.props.setPtcDefault).not.toHaveBeenCalled()
})

it('shows query failures as unknown while retaining previously displayed apps', async () => {
  const f = fixture(), app = { id: 'a'.repeat(64) as CuaApplicationId, name: 'Fixture', executablePath: '/fixture/app' }
  await mount(PermissionPanel as never, f.props)
  f.publish({ ...observe({ ...value, allowedApps: [app] }), system: { value: value.system, busy: false, error: 'offline' }, busy: false })
  await settle()
  expect(body().allByRole('button', en.revoke)).toHaveLength(1)
  expect(body().texts(en.unknown)).toHaveLength(2)
  expect(body().queryText(en.granted)).toBeNull()
  expect(body().byRole('alert').textContent).toContain('offline')
  click(body().allByRole('button', en.revoke)[0])
  expect(f.props.revoke).toHaveBeenCalledWith(app.id)
  click(body().byRole('button', en.retry))
  expect(f.props.refresh).toHaveBeenCalledTimes(2)
  f.publish({ system: { ...f.state.getSnapshot().system, busy: true }, busy: true })
  await settle()
  expect(body().byRole('button', en.retry).hasAttribute('disabled')).toBe(true)
  f.publish({ system: { ...f.state.getSnapshot().system, busy: false, error: null }, busy: false })
  await settle()
  expect(body().queryRole('button', en.retry)).toBeNull()
  f.publish(observe(value))
  await settle()
  expect(body().byText(en.noApps)).toBeTruthy()
  expect(body().queryRole('button', en.revoke)).toBeNull()
})

it.each([en, zh])('waits for platform identification before offering system permission actions', async (dictionary) => {
  const f = fixture()
  await mount(PermissionPanel as never, { ...f.props, t: makeTranslate(dictionary) })
  expect(body().queryRole('group', dictionary.accessibility)).toBeNull()
  expect(body().byText(dictionary.permissionHint).getAttribute('aria-hidden')).toBe('true')
  f.publish({ system: { ...f.state.getSnapshot().system, busy: false, error: 'connection lost' }, busy: false })
  await settle()
  expect(body().texts(dictionary.unknown)).toHaveLength(2)
  expect(body().queryText(dictionary.granted)).toBeNull()
  expect(body().queryRole('button', dictionary.request)).toBeNull()
  expect(body().queryRole('button', dictionary.unknown)).toBeNull()
  expect(body().byText(dictionary.permissionHint).getAttribute('aria-hidden')).toBe('true')
  f.publish({ ...observe({ ...value, system: { ...value.system, accessibility: true, screenRecording: false } }) })
  await settle()
  click(body().byRole('button', dictionary.request))
  expect(f.props.request).toHaveBeenCalledWith('screenRecording')
})

it('offers setup after inspection, permits dismissal, and dismisses once both privileges are observed', async () => {
  const f = fixture(), onDismiss = vi.fn(), onOpenDetails = vi.fn()
  await mount(PermissionSetup as never, { ...f.props, onDismiss, onOpenDetails })
  expect(body().queryRole('dialog')).toBeNull()
  f.publish({ ...observe(value) })
  await settle()
  const dialog = body().byRole('dialog', en.setupTitle)
  expect(body().within(dialog).byText('Computer use is enabled. Before using it, grant Accessibility and Screen Recording permissions. Open the plugin details to complete setup.')).toBeTruthy()
  expect(f.props.setPtcDefault).not.toHaveBeenCalled()
  expect(f.props.setPersistentPtc).not.toHaveBeenCalled()
  click(body().within(dialog).byRole('button', en.openSetup))
  expect(onOpenDetails).toHaveBeenCalledOnce()
  click(body().within(dialog).byRole('button', en.later))
  expect(onDismiss).toHaveBeenCalledOnce()
  f.publish({ ...observe({ ...value, system: { ...value.system, accessibility: true } }) })
  await settle()
  expect(body().queryRole('dialog')).toBeNull()
  expect(onDismiss).toHaveBeenCalledTimes(2)
})

it('offers the details page when permission inspection fails', async () => {
  const f = fixture()
  await mount(PermissionSetup as never, { ...f.props, onDismiss: vi.fn(), onOpenDetails: vi.fn() })
  f.publish({ system: { ...f.state.getSnapshot().system, busy: false, error: 'offline' }, busy: false })
  await settle()
  expect(body().byRole('dialog')).toBeTruthy()
  expect(body().queryRole('alert')).toBeNull()
  expect(body().byText(en.setupQueryFailed)).toBeTruthy()
  expect(body().queryText(en.setupBody)).toBeNull()
})

it('exposes a new-request action for a blocked application without calling grant or revoke', async () => {
  const f = fixture(), app = { id: 'a'.repeat(64) as CuaApplicationId, name: 'Fixture', executablePath: '/fixture/app' }
  await mount(PermissionPanel as never, f.props)
  f.publish({ ...observe({ ...value, blockedApps: [app] }) })
  await settle()
  expect(body().queryText(en.noApps)).toBeNull()
  click(body().byRole('button', en.retryApproval))
  expect(f.props.retryApproval).toHaveBeenCalledWith(app.id)
  expect(f.props.revoke).not.toHaveBeenCalled()
  expect(f.props.request).not.toHaveBeenCalled()
})

it('renders action outcomes outside the permission page and clears finished toasts', async () => {
  vi.useFakeTimers()
  const f = fixture()
  await mount(PermissionToast as never, f.props)
  expect(body().queryRole('alert')).toBeNull()
  f.publish({ toast: { id: 1, kind: 'revoked' } })
  await settle()
  expect(body().byRole('alert').textContent).toBe(en.revoked)
  await vi.advanceTimersByTimeAsync(4000)
  await settle()
  expect(f.props.dismissToast).toHaveBeenCalledOnce()
  f.publish({ toast: { id: 2, kind: 'failed', message: 'write refused' } })
  await settle()
  expect(body().byRole('alert').textContent).toContain('write refused')
})

it('keeps permission guidance open while a fresh observation is pending', async () => {
  const f = fixture()
  await mount(PermissionSetup as never, { ...f.props, onDismiss: vi.fn(), onOpenDetails: vi.fn() })
  f.publish({ ...observe(value) })
  await settle()
  const dialog = body().byRole('dialog')
  f.publish({ system: { ...f.state.getSnapshot().system, busy: true }, busy: true })
  await settle()
  expect(body().byRole('dialog')).toBe(dialog)
})

it('shows application icons and names while keeping the executable path in the tooltip', async () => {
  const f = fixture()
  await mount(PermissionPanel as never, f.props)
  f.publish({ ...observe({ ...value, allowedApps: [{ id: 'a'.repeat(64) as CuaApplicationId,
    name: 'Calculator', executablePath: '/Applications/Calculator.app/Contents/MacOS/Calculator' }] }),
  icons: { value: { '/Applications/Calculator.app/Contents/MacOS/Calculator': 'data:image/png;base64,aWNvbg==' }, busy: false, error: null }, busy: false })
  await settle()
  expect(body().byText('Calculator')).toBeTruthy()
  expect(body().queryText('/Applications/Calculator.app/Contents/MacOS/Calculator')).toBeNull()
  const identity = body().byTitle('/Applications/Calculator.app/Contents/MacOS/Calculator')
  expect(identity.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,aWNvbg==')
})

it.each([en, zh])('shows four requirements with the target application beside each system permission', async (dictionary) => {
  const f = fixture()
  await mount(PermissionPanel as never, { ...f.props, t: makeTranslate(dictionary) })
  const application = { name: 'Visual Studio Code.app', path: '/Applications/Visual Studio Code.app', icon: 'data:image/png;base64,aWNvbg==' }
  f.publish({ ...observe({ ...value, system: { ...value.system, parent: { pid: 1, path: '/sbin/launchd' }, launchApplication: application } }) })
  await settle()
  const requirements = body().byRole('region', dictionary.title)
  expect(body().within(requirements).allByRole('group')).toHaveLength(4)
  expect(body().byRole('region', dictionary.applicationsTitle)).toBeTruthy()
  const accessibility = body().within(requirements).byRole('group', dictionary.accessibility)
  expect(body().within(accessibility).byText(application.name)).toBeTruthy()
  expect(accessibility.textContent).toContain(dictionary.accessibilityPermission.replace('{application}', application.name))
  expect(accessibility.querySelector('img')?.getAttribute('src')).toBe(application.icon)
  const recording = body().within(requirements).byRole('group', dictionary.screenRecording)
  expect(body().within(recording).byText(application.name)).toBeTruthy()
  expect(recording.textContent).toContain(dictionary.screenRecordingPermission.replace('{application}', application.name))
  expect(body().within(requirements).byText(dictionary.permissionHint)).toBeTruthy()
  f.publish({ system: { ...f.state.getSnapshot().system, error: 'offline' } })
  await settle()
  expect(body().queryText(application.name)).toBeNull()
  expect(body().within(requirements).byText(dictionary.permissionHint)).toBeTruthy()
})

it('names the authorization target even when its icon is unavailable', async () => {
  const f = fixture()
  await mount(PermissionPanel as never, f.props)
  f.publish({ ...observe({ ...value, system: { ...value.system,
    launchApplication: { name: 'iTerm.app', path: '/Applications/iTerm.app' } } }) })
  await settle()
  const accessibility = body().byRole('group', en.accessibility)
  expect(body().within(accessibility).byText('iTerm.app')).toBeTruthy()
  expect(accessibility.querySelector('img')).toBeNull()
})

it('waits for the first current observation instead of opening setup with a stale error', async () => {
  const f = fixture()
  await mount(PermissionSetup as never, { ...f.props, onDismiss: vi.fn(), onOpenDetails: vi.fn() })
  f.publish({ system: { ...f.state.getSnapshot().system, busy: true, error: 'provider is reloading' }, busy: true })
  await settle()
  expect(body().queryRole('dialog')).toBeNull()
  f.publish({ ...observe(value) })
  await settle()
  expect(body().byRole('dialog', en.setupTitle)).toBeTruthy()
  expect(body().queryRole('alert')).toBeNull()
})

it('keeps permission management guidance after both permissions are granted', async () => {
  const f = fixture()
  await mount(PermissionPanel as never, f.props)
  f.publish({ ...observe({ ...value, system: { ...value.system, accessibility: true, screenRecording: true } }) })
  await settle()
  expect(body().texts(en.granted)).toHaveLength(2)
  expect(body().byText(en.permissionHint)).toBeTruthy()
})

it('keeps all four requirements visible before the first permission response', async () => {
  const f = fixture()
  await mount(PermissionPanel as never, f.props)
  const requirements = body().byRole('region', en.title)
  expect(body().within(requirements).allByRole('group')).toHaveLength(4)
  expect(body().queryRole('alert')).toBeNull()
  expect(body().queryRole('button', en.request)).toBeNull()
  for (const permission of [en.accessibilityUse, en.screenRecordingUse]) expect(body().within(body().byRole('group', permission)).queryRole('button')).toBeNull()
})

it('keeps content mounted and disables actions while management changes are pending', async () => {
  const f = fixture()
  f.publish({ ...observe(value), system: { value: value.system, busy: false, error: 'provider is reloading' }, busy: false })
  f.publish({ changing: true })
  const view = await mount(PermissionPanel as never, f.props)
  const requirements = body().byRole('region', en.title)
  expect(body().within(requirements).allByRole('group')).toHaveLength(4)
  expect(body().byRole('alert').textContent).toContain('provider is reloading')
  expect(body().within(body().byRole('group', en.accessibility)).byRole('button', en.unknown).hasAttribute('disabled')).toBe(true)
  window.dispatchEvent(new Event('focus'))
  expect(f.props.refresh).toHaveBeenCalledTimes(2)
  f.publish({ system: { ...f.state.getSnapshot().system, busy: true, error: null }, busy: true })
  f.publish({ changing: false })
  view.setProps(f.props)
  await settle()
  expect(body().byRole('region', en.title)).toBe(requirements)
  expect(f.props.refresh).toHaveBeenCalledTimes(2)
  f.publish({ system: { ...f.state.getSnapshot().system, busy: false }, busy: false })
  await settle()
  expect(body().byRole('button', en.request).hasAttribute('disabled')).toBe(false)
})

it('fills application names, system permissions, and icons as their observations arrive', async () => {
  const f = fixture()
  await mount(PermissionPanel as never, f.props)
  const requirements = body().byRole('region', en.title)
  const access = body().byRole('region', en.applicationsTitle)
  const app = { id: 'a'.repeat(64) as CuaApplicationId, name: 'Calculator', executablePath: '/Applications/Calculator.app' }
  f.publish({ applications: { value: { ...value, allowedApps: [app] }, busy: false, error: null } })
  await settle()
  expect(body().within(access).byText(app.name)).toBeTruthy()
  expect(body().within(access).byRole('button', en.revoke).hasAttribute('disabled')).toBe(false)
  expect(body().queryText(en.granted)).toBeNull()
  const identity = body().within(access).byTitle(app.executablePath)
  expect(identity.querySelector('img')).toBeNull()
  const placeholder = identity.querySelector('[aria-hidden]')!
  expect(placeholder).toBeTruthy()
  f.publish({ system: { value: value.system, busy: false, error: null } })
  await settle()
  expect(body().within(requirements).byText(en.granted)).toBeTruthy()
  expect(body().within(requirements).byRole('button', en.request).hasAttribute('disabled')).toBe(false)
  expect(body().within(access).byTitle(app.executablePath)).toBe(identity)
  expect(identity.querySelector('[aria-hidden]')).toBe(placeholder)
  f.publish({ icons: { value: { [app.executablePath]: 'data:image/png;base64,aWNvbg==' }, busy: false, error: null } })
  await settle()
  expect(identity.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,aWNvbg==')
  expect(identity.querySelector('[aria-hidden]')).toBeNull()
  expect(body().byRole('region', en.title)).toBe(requirements)
})
