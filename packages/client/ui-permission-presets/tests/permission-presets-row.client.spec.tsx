// @vitest-environment jsdom
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { allowAllAccess, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { RemoteError } from '@deepseek-ai/dsh-client-test-runtime'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { PermissionRow, type PermissionRowProps } from '../src/client/PermissionRow.ts'
import { zh } from '../src/client/locales.ts'
import { SettingsDescribeMirror } from '@deepseek-ai/dsh-client-ui-settings/src/client/settings-mirror.ts'
import { PermissionPresetSettingsController } from '../src/client/settings-store.ts'

const catalog = { options: [], defaultPreset: 'read-only', defaultOptions: ['read-only', 'workspace-write', 'danger-full-access'].map(value => ({ value, name: value })) }
const directory = { store: createSnapshotStore({ value: catalog }), load: () => Promise.resolve(catalog) }

/** Controller over a real mirror derived from the same scripted context. */
function derivedController(remote: { settings: object }) {
  const ctx = { remote } as never
  return new PermissionPresetSettingsController(new SettingsDescribeMirror(ctx), ctx, directory)
}

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
})

const SCHEMA = {
  uid: 5,
  refs: {
    1: { type: 'const', value: 'read-only' },
    2: { type: 'const', value: 'workspace-write' },
    3: { type: 'const', value: 'danger-full-access' },
    4: { type: 'union', list: [1, 2, 3] },
    5: { type: 'object', dict: { defaultPreset: 4 } },
  },
}

function view(defaultPreset: string, revision = 0): SettingsNamespaceView {
  return {
    ns: 'permission',
    schema: SCHEMA,
    value: { defaultPreset },
    base: { defaultPreset: 'read-only' },
    autoGenerate: true, applies: 'live',
    secrets: [],
    revision,
  }
}

/** The settings namespace answers over the Remote carrier, which has no envelope. */
function ok<T>(value: T) {
  return { ok: true as const, value }
}

const dictionary: Record<string, string> = zh
const t: PermissionRowProps['t'] = key => dictionary[key] ?? key

/** Let the renderer flush a store write, a press, or a settled controller call. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 4; turn++) await settle()
}

function buttonNamed(label: string): HTMLButtonElement | null {
  return [...document.querySelectorAll<HTMLButtonElement>('button')]
    .find(button => button.textContent?.trim() === label) ?? null
}

/** Wait for the row's own copy to reach the label a host descriptor resolves to. */
async function rowButton(label: string): Promise<HTMLButtonElement> {
  return vi.waitFor(() => {
    const found = buttonNamed(label)
    if (found === null) throw new Error(`no row button reading ${label} yet`)
    return found
  })
}

function menuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

async function choose(text: string): Promise<void> {
  const item = menuItems().find(candidate => (candidate.textContent ?? '').includes(text))
  if (item === undefined) throw new Error(`no menu item reading ${text}`)
  item.click()
  await flush()
}

function checkbox(): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>('input[type="checkbox"]')
  if (found === null) throw new Error('no acknowledgement checkbox')
  return found
}

function dialog(title: string): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
    .find(candidate => candidate.getAttribute('aria-label') === title) ?? null
}

function escape(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}

async function mount(controller: PermissionPresetSettingsController): Promise<ComponentMount> {
  const mount = await mountComponent(PermissionRow as never, {
    ...allowAllAccess,
    sources: { permission: controller.store },
    load: () => controller.load(),
    select: (preset: string) => controller.select(preset),
    t,
  } as never)
  mounts.push(mount)
  await flush()
  return mount
}

describe('PermissionRow', () => {
  it('loads the descriptor, opens the menu, and selects a new default', async () => {
    const mutate = vi.fn(() => Promise.resolve(ok(view('workspace-write', 1))))
    const controller = derivedController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [view('read-only')] })),
        mutate,
      },
    })
    await mount(controller)
    const button = await rowButton('仅可查看')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    button.click()
    await flush()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    escape()
    await vi.waitFor(() => { expect(button.getAttribute('aria-expanded')).toBe('false') })
    button.click()
    await flush()
    button.click()
    await flush()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    button.click()
    await flush()
    await choose('仅可查看')
    expect(mutate).not.toHaveBeenCalled()
    button.click()
    await flush()
    await choose('工作区内修改')
    await rowButton('工作区内修改')
    expect(mutate).toHaveBeenCalledOnce()
  })

  // rc.1 contract: the Full access default is gated behind the shared
  // RiskConfirmation (upstream added the explicit acknowledgement flow), so
  // the row cannot persist it on a bare pick.
  it('requires explicit acknowledgement before saving full access', async () => {
    const mutate = vi.fn(() => Promise.resolve(ok(view('danger-full-access', 1))))
    const controller = derivedController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [view('read-only')] })),
        mutate,
      },
    })
    await mount(controller)
    const button = await rowButton('仅可查看')
    button.click()
    await flush()
    await choose('完全权限')
    expect(mutate).not.toHaveBeenCalled()
    const cancel = buttonNamed('取消')
    if (cancel === null) throw new Error('no cancel button')
    cancel.click()
    await flush()
    expect(dialog('确认启用完全权限？')).toBeNull()
    button.click()
    await flush()
    await choose('完全权限')
    const enable = buttonNamed('启用完全权限')
    expect(enable?.disabled).toBe(true)
    checkbox().click()
    await flush()
    buttonNamed('启用完全权限')!.click()
    await vi.waitFor(() => { expect(mutate).toHaveBeenCalledOnce() })
    await flush()
    expect(dialog('确认启用完全权限？')).toBeNull()
  })

  it('hides an unavailable namespace and disables a read-only provider', async () => {
    const absent = derivedController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [] })),
        mutate: vi.fn(),
      },
    })
    const rendered = await mount(absent)
    await vi.waitFor(() => { expect(rendered.container.textContent).toBe('') })

    const readonly = derivedController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: false, hasDocument: false, namespaces: [view('read-only')] })),
        mutate: vi.fn(),
      },
    })
    await mount(readonly)
    const button = await rowButton('仅可查看')
    expect(button.hasAttribute('disabled')).toBe(true)
  })

  it('shows loading and a contained write error', async () => {
    const describe = Promise.withResolvers<ReturnType<typeof ok<{
      writable: boolean
      namespaces: SettingsNamespaceView[]
    }>>>()
    const controller = derivedController({
      settings: {
        describe: () => describe.promise,
        mutate: () => Promise.resolve({
          ok: false as const,
          error: new RemoteError('settings/conflict', 'changed elsewhere', {
            ns: 'permission', expected: 1, actual: 2,
          }),
        }),
      },
    })
    await mount(controller)
    const loading = await rowButton('加载中')
    expect(loading.hasAttribute('disabled')).toBe(true)
    describe.resolve(ok({ writable: true, hasDocument: false, namespaces: [view('read-only')] }))
    const button = await rowButton('仅可查看')
    button.click()
    await flush()
    await choose('工作区内修改')
    const alert = await vi.waitFor(() => {
      const found = document.querySelector('[role="alert"]')
      if (found === null) throw new Error('no alert yet')
      return found
    })
    expect(alert.textContent).toBe('changed elsewhere')
  })
})
