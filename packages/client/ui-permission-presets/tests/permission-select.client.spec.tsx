// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type {
  PermissionCatalog, PermissionSelection,
} from '@deepseek-ai/dsh-permission-presets/client'
import {
  PermissionSelect, type PermissionSelectProps,
} from '../src/client/PermissionSelect.ts'
import type { PermissionCatalogState } from '../src/client/catalog.ts'
import { accessZh } from '../src/client/locales.ts'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
})

const CATALOG: PermissionCatalog = {
  defaultPreset: 'read-only', defaultOptions: [{ value: 'read-only', name: 'read-only' }, { value: 'workspace-write', name: 'workspace-write' }, { value: 'danger-full-access', name: 'danger-full-access' }],
  options: [
    { value: 'read-only', name: 'read-only' },
    { value: 'workspace-write', name: 'workspace-write' },
    { value: 'danger-full-access', name: 'danger-full-access' },
    {
      value: 'auto',
      name: 'Auto review',
      description: 'Host English Auto description',
    },
  ],
}

const t: PermissionSelectProps['t'] = makeTranslate(accessZh)

/** Let the renderer flush the messages a store write or a click queued. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 4; turn++) await settle()
}

function menuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

function menuItemTexts(): string[] {
  return menuItems().map(item => item.textContent ?? '')
}

/** Press the menu row whose own copy contains the given text, before the submit settles. */
function pick(text: string): void {
  const item = menuItems().find(candidate => (candidate.textContent ?? '').includes(text))
  if (item === undefined) throw new Error(`no menu item reading ${text}`)
  item.click()
}

/** Press a menu row and let the renderer flush the press. */
async function choose(text: string): Promise<void> {
  pick(text)
  await flush()
}

function checkbox(): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>('input[type="checkbox"]')
  if (found === null) throw new Error('no acknowledgement checkbox')
  return found
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')]
    .find(candidate => candidate.textContent?.trim() === label)
  if (found === undefined) throw new Error(`no button labelled ${label}`)
  return found
}

function dialog(title: string): HTMLElement | null {
  const found = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
    .find(candidate => candidate.getAttribute('aria-label') === title)
  return found ?? null
}

function pointerDown(target: EventTarget): void {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true }))
}

async function setup(options: {
  selection?: PermissionSelection | undefined
  catalog?: PermissionCatalog | null
  locked?: boolean
  select?: (preset: string) => Promise<boolean>
} = {}) {
  const selection = createSnapshotStore<PermissionSelection | undefined>(
    'selection' in options ? options.selection : { currentValue: 'workspace-write' },
  )
  const catalog = createSnapshotStore<PermissionCatalogState>({
    value: options.catalog === undefined ? CATALOG : options.catalog,
  })
  const select = vi.fn(options.select ?? (() => Promise.resolve(true)))
  const props = {
    locked: options.locked ?? false,
    sources: { permissionCatalog: catalog },
    keyedSources: { projection: () => selection },
    select,
    t,
  } as unknown as PermissionSelectProps
  const mount = await mountComponent(PermissionSelect as never, props as never)
  mounts.push(mount)
  await flush()
  const trigger = (): HTMLButtonElement => {
    const found = mount.container.querySelector<HTMLButtonElement>('button')
    if (found === null) throw new Error('the picker rendered no trigger')
    return found
  }
  return { catalog, mount, props, select, selection, trigger }
}

describe('PermissionSelect', () => {
  it('renders only when both the Session selection and process catalog exist', async () => {
    const missingSelection = await setup({ selection: undefined })
    expect(missingSelection.mount.container.querySelector('button')).toBeNull()

    const missingCatalog = await setup({ catalog: null })
    expect(missingCatalog.mount.container.querySelector('button')).toBeNull()
  })

  it('renders process options and submits an ordinary choice optimistically', async () => {
    const submitted = Promise.withResolvers<boolean>()
    const { select, trigger } = await setup({
      selection: { currentValue: 'read-only' },
      select: () => submitted.promise,
    })
    expect(trigger().textContent).toBe('仅可查看')
    expect([...trigger().querySelectorAll('svg')]
      .every(icon => icon.closest('[aria-hidden="true"]') !== null)).toBe(true)

    trigger().click()
    await flush()
    expect(menuItemTexts()).toEqual(['仅可查看', '工作区内修改', '完全权限', '自动审查EXP'])
    await choose('工作区内修改')

    expect(select).toHaveBeenCalledExactlyOnceWith('workspace-write')
    expect(trigger().textContent).toBe('工作区内修改')
    expect(trigger().disabled).toBe(true)
    submitted.resolve(true)
    await flush()
    expect(trigger().disabled).toBe(false)
  })

  it('preserves host labels and ignores the already-current row', async () => {
    const catalog: PermissionCatalog = {
      defaultPreset: 'read-only', defaultOptions: [{ value: 'read-only', name: 'read-only' }, { value: 'workspace-write', name: 'workspace-write' }, { value: 'danger-full-access', name: 'danger-full-access' }],
      options: [
        { value: 'workspace-write', name: 'Project Files' },
        { value: 'danger-full-access', name: 'Operator Mode' },
        { value: 'custom-mode', name: 'custom-mode' },
        { value: '__proto__', name: '__proto__' },
      ],
    }
    const { select, trigger } = await setup({ catalog })
    expect(trigger().textContent).toBe('Project Files')
    trigger().click()
    await flush()
    expect(menuItemTexts()).toEqual(['Project Files', 'Operator Mode', 'Custom Mode', '__proto__'])
    await choose('Project Files')
    expect(select).not.toHaveBeenCalled()
  })

  it('closes an open menu on an outside pointer', async () => {
    const { trigger } = await setup()
    trigger().click()
    await flush()
    expect(menuItems()).toHaveLength(4)
    pointerDown(document.body)
    await flush()
    expect(menuItems()).toHaveLength(0)
  })

  it('requires and resets explicit acknowledgement for Full access', async () => {
    const { select, trigger } = await setup()
    const open = async () => {
      trigger().click()
      await flush()
      await choose('完全权限')
    }
    await open()
    expect(button('启用完全权限').disabled).toBe(true)
    checkbox().click()
    await flush()
    button('取消').click()
    await flush()
    expect(select).not.toHaveBeenCalled()

    await open()
    expect(checkbox().checked).toBe(false)
    checkbox().click()
    await flush()
    button('启用完全权限').click()
    await flush()
    expect(select).toHaveBeenCalledExactlyOnceWith('danger-full-access')
  })

  it('marks Auto experimental and uses the current-session risk copy', async () => {
    const { select, selection, trigger } = await setup()
    trigger().click()
    await flush()
    const autoOption = menuItems().find(item => (item.textContent ?? '').includes('自动审查'))
    if (autoOption === undefined) throw new Error('no Auto row')
    const autoGlyph = autoOption.querySelector('svg[aria-hidden="true"]')
    expect(autoGlyph).not.toBeNull()
    const fullAccessOption = menuItems().find(item => (item.textContent ?? '').includes('完全权限'))!
    expect(autoGlyph!.innerHTML).not.toBe(fullAccessOption.querySelector('svg')!.innerHTML)
    await choose('自动审查')

    const autoDialog = dialog('确认启用自动审查（实验）？')
    expect(autoDialog).not.toBeNull()
    expect(autoDialog!.textContent).toContain('不使用沙箱')
    expect(autoDialog!.textContent).toContain('误放行或误拒绝')
    checkbox().click()
    await flush()
    button('启用自动审查').click()
    await flush()
    expect(select).toHaveBeenCalledExactlyOnceWith('auto')
    selection.set({ currentValue: 'auto' })
    await flush()

    expect(trigger().getAttribute('aria-label')).toBe('访问模式，当前：自动审查')
    expect(trigger().textContent).toBe('自动审查')
    expect(trigger().querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2)
    expect(trigger().getAttribute('title')).toBe('无沙箱运行；每次原生工具调用和 PTC 内层调用前由同一模型进行实验性审查。')
  })

  it('revokes the open menu and the acknowledgement when the picker locks', async () => {
    const { mount, props, trigger } = await setup()
    trigger().click()
    await flush()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    mount.setProps({ ...props, locked: true } as never)
    await flush()
    expect(trigger().disabled).toBe(true)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(menuItems()).toHaveLength(0)

    // Unlocking leaves it closed: the lock cleared the transient state, so a
    // later unlock cannot resurrect the menu.
    mount.setProps({ ...props, locked: false } as never)
    await flush()
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(menuItems()).toHaveLength(0)

    trigger().click()
    await flush()
    await choose('完全权限')
    expect(dialog('确认启用完全权限？')).not.toBeNull()
    checkbox().click()
    await flush()
    mount.setProps({ ...props, locked: true } as never)
    await flush()
    expect(dialog('确认启用完全权限？')).toBeNull()

    mount.setProps({ ...props, locked: false } as never)
    await flush()
    expect(dialog('确认启用完全权限？')).toBeNull()
    trigger().click()
    await flush()
    await choose('完全权限')
    expect(checkbox().checked).toBe(false)
  })

  it('drops the picker when either source disappears and keeps its menu closed when they return', async () => {
    const vanished = await setup()
    vanished.trigger().click()
    await flush()
    vanished.catalog.set({ value: null })
    await flush()
    expect(vanished.mount.container.querySelector('button')).toBeNull()
    vanished.catalog.set({ value: CATALOG })
    await flush()
    expect(vanished.trigger().getAttribute('aria-expanded')).toBe('false')
    expect(menuItems()).toHaveLength(0)

    const missingSelection = await setup()
    missingSelection.trigger().click()
    await flush()
    await choose('完全权限')
    expect(dialog('确认启用完全权限？')).not.toBeNull()
    missingSelection.selection.set(undefined)
    await flush()
    expect(missingSelection.mount.container.querySelector('button')).toBeNull()
    missingSelection.selection.set({ currentValue: 'workspace-write' })
    await flush()
    expect(dialog('确认启用完全权限？')).toBeNull()
    expect(menuItems()).toHaveLength(0)
  })

  it('withdraws the Auto row when the catalog drops it', async () => {
    const { catalog, select, trigger } = await setup()
    const withoutAuto = { ...CATALOG, options: CATALOG.options.filter(option => option.value !== 'auto') }
    trigger().click()
    await flush()
    expect(menuItemTexts()).toContain('自动审查EXP')
    catalog.set({ value: withoutAuto })
    await flush()
    expect(menuItemTexts()).toEqual(['仅可查看', '工作区内修改', '完全权限'])
    expect(select).not.toHaveBeenCalled()
  })

  it('revokes a pending Auto confirmation when the catalog withdraws it', async () => {
    const { catalog, select, trigger } = await setup()
    const withoutAuto = { ...CATALOG, options: CATALOG.options.filter(option => option.value !== 'auto') }
    trigger().click()
    await flush()
    await choose('自动审查')
    checkbox().click()
    await flush()
    expect(checkbox().checked).toBe(true)

    catalog.set({ value: withoutAuto })
    await flush()
    expect(dialog('确认启用自动审查（实验）？')).toBeNull()
    expect(select).not.toHaveBeenCalled()
    expect(trigger().disabled).toBe(false)

    // The catalog cannot bring the withdrawn risk gate back, and the
    // acknowledgement it cleared stays cleared.
    catalog.set({ value: CATALOG })
    await flush()
    expect(dialog('确认启用自动审查（实验）？')).toBeNull()
    trigger().click()
    await flush()
    await choose('自动审查')
    expect(checkbox().checked).toBe(false)
  })

  it('shows the settled value and stays busy while a submitted Auto pick is pending', async () => {
    const submitted = Promise.withResolvers<boolean>()
    const { catalog, select, selection, trigger } = await setup({ select: () => submitted.promise })
    const withoutAuto = { ...CATALOG, options: CATALOG.options.filter(option => option.value !== 'auto') }
    trigger().click()
    await flush()
    await choose('自动审查')
    checkbox().click()
    await flush()
    button('启用自动审查').click()
    await flush()
    expect(select).toHaveBeenCalledExactlyOnceWith('auto')
    expect(trigger().textContent).toBe('自动审查')

    selection.set({ currentValue: 'danger-full-access' })
    catalog.set({ value: withoutAuto })
    await flush()
    expect(trigger().textContent).toBe('完全权限')
    expect(trigger().disabled).toBe(true)
    submitted.resolve(false)
    await flush()
    expect(trigger().disabled).toBe(false)
  })

  it('falls back to an unknown current value and clears a rejected optimistic choice', async () => {
    const submitted = Promise.withResolvers<boolean>()
    const select = vi.fn(() => submitted.promise)
    const { selection, trigger } = await setup({ selection: { currentValue: 'custom' }, select })
    expect(trigger().textContent).toBe('Custom')
    expect(trigger().querySelectorAll('svg')).toHaveLength(1)

    trigger().click()
    await flush()
    pick('工作区内修改')
    await flush()
    expect(trigger().textContent).toBe('工作区内修改')
    submitted.reject(new Error('rejected'))
    await flush()
    expect(trigger().textContent).toBe('Custom')
    selection.set({ currentValue: 'workspace-write' })
    await flush()
    expect(trigger().textContent).toBe('工作区内修改')
  })
})
