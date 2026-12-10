// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'

import { createMenuStore } from '../src/client/store.ts'
import { MenuOverlay } from '../src/client/View.ts'
import type { ContextMenuIcon, ContextMenuTarget } from '../src/client/types.ts'
import { ShortcutRegistry } from '../../shortcuts/src/client/registry.ts'

interface MenuInstance {
  readonly actions: {
    open(target: ContextMenuTarget, point: { x: number; y: number }): void
    items(items: readonly import('../src/client/types.ts').MenuActionView[]): void
    exit(replacing: boolean): void
    close(): void
    notify(notice: import('../src/client/store.ts').MenuState['notice']): void
  }
  getSnapshot(): import('../src/client/store.ts').MenuState
  subscribe(listener: () => void): () => void
}

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const t = (key: string): string => key === 'back' ? 'Back' : 'Failed'

interface OverlayOptions {
  readonly store: MenuInstance
  readonly catalog?: ShortcutRegistry['catalog']
  readonly close?: () => void
  readonly select?: (id: string) => void
  readonly returnFocus?: () => HTMLElement | null
  readonly renderSlot?: (h: Html.H<never>, key: string, owner: unknown) => View.Content<never>
}

async function mountOverlay(options: OverlayOptions) {
  const atoms = new SnapshotAtoms()
  const props = {
    store: atoms.of(options.store),
    actions: options.store.actions,
    sources: { catalog: atoms.of(options.catalog ?? { getSnapshot: () => [], subscribe: () => () => {} }) },
    close: options.close ?? (() => { options.store.actions.close() }),
    select: options.select ?? vi.fn(),
    returnFocus: options.returnFocus,
    renderSlot: options.renderSlot ?? ((h: Html.H<never>) => h.text('')),
    renderFactorySlot: () => null,
    t,
  }
  return mountComponent(MenuOverlay as never, props as never)
}

function hasTargetAndDismiss(value: unknown): value is { target: ContextMenuTarget; dismiss: () => void } {
  return typeof value === 'object' && value !== null && 'target' in value && 'dismiss' in value
}

function hasIcon(value: unknown): value is { icon: ContextMenuIcon } {
  return typeof value === 'object' && value !== null && 'icon' in value
}

function menuItem(container: HTMLElement, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    .find(item => item.textContent?.includes(name))
}

it('renders legacy Session actions through the content slot and restores trigger focus after dismissal', async () => {
  const store = createMenuStore().create(), run = vi.fn()
  const trigger = document.createElement('button')
  trigger.textContent = 'More'
  document.body.append(trigger)
  const target: ContextMenuTarget = { kind: 'session', value: {
    sessionId: brandString<SessionId>('clicked'), displayTitle: 'Clicked',
  } }
  const view = await mountOverlay({
    store,
    returnFocus: () => trigger,
    select: run,
    renderSlot: (h, key, owner) => {
      if (key !== 'contextMenu.content' || !hasTargetAndDismiss(owner)) return h.text('')
      const { target: captured, dismiss } = owner
      return h.button.attr('type', 'button').attr('role', 'menuitem')
        .on('click', () => {
          if (captured.kind === 'session') run(captured.value.sessionId)
          dismiss()
        })
        .children('Export') as View.Content<never>
    },
  })
  trigger.focus()
  store.actions.open(target, { x: 20, y: 30 })
  await settle()
  expect(menuItem(view.container, 'Export')).toBe(document.activeElement)
  menuItem(view.container, 'Export')!.click()
  await settle()
  expect(run).toHaveBeenCalledExactlyOnceWith('clicked')
  expect(view.container.querySelector('[role="menu"]')).toBeNull()
  expect(document.activeElement).toBe(trigger)

  store.actions.open(target, { x: 20, y: 30 })
  await settle()
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await settle()
  expect(view.container.querySelector('[role="menu"]')).toBeNull()

  store.actions.open(target, { x: 20, y: 30 })
  await settle()
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  await settle()
  expect(view.container.querySelector('[role="menu"]')).toBeNull()
  await view.dispose()
})

it('renders disabled, grouped and nested data actions and keeps feedback after menu dismissal', async () => {
  vi.useFakeTimers()
  const store = createMenuStore().create(), select = vi.fn()
  store.actions.open({ kind: 'session', value: { sessionId: brandString<SessionId>('clicked'), displayTitle: 'Clicked' } }, { x: 20, y: 30 })
  store.actions.items([
    { id: 'plain', label: 'Open' },
    { id: 'blocked', label: 'Unavailable', disabled: true, danger: true, separatorBefore: true },
    { id: 'parent', label: 'Export', children: [{ id: 'child', label: 'Original' }, { id: 'other', label: 'Other', separatorBefore: true }] },
    { id: 'footer', label: 'Folder', afterContent: true },
  ])
  const view = await mountOverlay({ store, select })
  expect(menuItem(view.container, 'Unavailable')!.hasAttribute('disabled')).toBe(true)
  menuItem(view.container, 'Open')!.click()
  await settle()
  expect(select).toHaveBeenCalledWith('plain')
  menuItem(view.container, 'Export')!.click()
  await settle()
  expect(view.container.querySelectorAll('[role="separator"]')).toHaveLength(2)
  menuItem(view.container, 'Original')!.click()
  await settle()
  expect(select).toHaveBeenCalledWith('child')

  store.actions.exit(true)
  await settle()
  expect(view.container.querySelector('[data-menu-phase="replace"]')).not.toBeNull()
  store.actions.exit(false)
  await settle()
  expect(view.container.querySelector('[data-menu-phase="dismiss"]')).not.toBeNull()

  const reveal = vi.fn()
  store.actions.close()
  store.actions.notify({ id: 1, text: 'Saved', success: true, action: { label: 'Show in Finder', onClick: reveal } })
  await settle()
  expect(view.container.querySelector('[role="menu"]')).toBeNull()
  expect(view.container.querySelector('[role="alert"]')?.textContent).toBe('SavedShow in Finder')
  const action = [...view.container.querySelectorAll('button')].find(button => button.textContent === 'Show in Finder')!
  action.click()
  expect(reveal).toHaveBeenCalledOnce()
  store.actions.notify({ id: 2, text: 'Copy failed', success: false })
  await settle()
  expect(view.container.querySelector('[role="alert"]')?.textContent).toBe('Copy failed')
  expect([...view.container.querySelectorAll('button')].some(button => button.textContent === 'Show in Finder')).toBe(false)
  await vi.advanceTimersByTimeAsync(4000)
  await settle()
  expect(view.container.querySelector('[role="alert"]')).toBeNull()
  await view.dispose()
})

it('dispatches captured icon keys in rows, submenus and footers and drops them with their renderer', async () => {
  const store = createMenuStore().create()
  const icons = new Map<string, string | undefined>()
  store.actions.open({ kind: 'session', value: { sessionId: brandString<SessionId>('icons'), displayTitle: 'Icons' } }, { x: 20, y: 30 })
  store.actions.items([
    { id: 'row', label: 'Open', icon: { key: 'example.icon', src: '/captured.png' } },
    { id: 'parent', label: 'Export', children: [{ id: 'child', label: 'Original', icon: { key: 'example.icon' } }] },
    { id: 'footer', label: 'Footer', afterContent: true, icon: { key: 'example.icon' } },
  ])
  const renderSlot = (h: Html.H<never>, key: string, owner: unknown) => {
    if (key !== 'contextMenu.icon' || !hasIcon(owner)) return h.text('')
    const icon = owner.icon
    icons.set(icon.key, icon.src)
    const image = h.img.attr('data-plugin-icon', icon.key)
    return (icon.src === undefined ? image : image.attr('src', icon.src)) as View.Content<never>
  }
  let view = await mountOverlay({ store, renderSlot })
  expect(menuItem(view.container, 'Open')!.querySelector('img')?.getAttribute('src')).toBe('/captured.png')
  menuItem(view.container, 'Export')!.click()
  await settle()
  expect(menuItem(view.container, 'Original')!.querySelector('img')).not.toBeNull()
  expect(menuItem(view.container, 'Footer')!.querySelector('img')).not.toBeNull()
  await view.dispose()

  // Withdrawn renderers leave the rows without icons.
  icons.clear()
  view = await mountOverlay({ store })
  expect(menuItem(view.container, 'Open')!.querySelector('img')).toBeNull()
  expect(menuItem(view.container, 'Footer')!.querySelector('img')).toBeNull()
  await view.dispose()
})

it('tracks configured shortcuts for nested and footer actions without invoking command dispatch', async () => {
  const shortcuts = new ShortcutRegistry('desktop', 'macos')
  const commandId = 'session.rename' as ShortcutCommandId
  const resolveCommand = vi.fn(() => ({ status: 'pass' as const }))
  const remove = shortcuts.register({ id: commandId, label: () => 'Rename', aliases: [],
    defaults: { 'desktop:macos': { code: 'KeyG', modifiers: ['primary', 'alt'] } },
    regions: ['page'], modals: [], resolve: resolveCommand })
  const store = createMenuStore().create()
  store.actions.open({ kind: 'session', value: { sessionId: brandString<SessionId>('captured'), displayTitle: 'Captured' } }, { x: 30, y: 40 })
  store.actions.items([
    { id: 'rename', label: 'Rename', commandId },
    { id: 'missing', label: 'Unknown command', commandId: 'absent' as ShortcutCommandId },
    { id: 'parent', label: 'Submenu', children: [{ id: 'nested', label: 'Nested', commandId }] },
    { id: 'footer', label: 'Footer', commandId, afterContent: true },
  ])
  const select = vi.fn()
  const view = await mountOverlay({ store, catalog: shortcuts.catalog, select })
  const rename = menuItem(view.container, 'Rename')!
  expect(rename.getAttribute('aria-keyshortcuts')).toBe('Alt+Meta+G')
  expect(menuItem(view.container, 'Unknown command')!.getAttribute('aria-keyshortcuts')).toBeNull()
  shortcuts.configure({ ...shortcuts.config.getSnapshot(), revision: 'custom' as never,
    document: { schemaVersion: 2, profiles: { 'desktop:macos': { 'session.rename': { code: 'KeyR', modifiers: ['primary', 'shift'] } } } } })
  await settle()
  expect(rename.getAttribute('aria-keyshortcuts')).toBe('Shift+Meta+R')
  expect(menuItem(view.container, 'Footer')!.getAttribute('aria-keyshortcuts')).toBe('Shift+Meta+R')
  menuItem(view.container, 'Submenu')!.click()
  await settle()
  expect(menuItem(view.container, 'Nested')!.getAttribute('aria-keyshortcuts')).toBe('Shift+Meta+R')
  shortcuts.configure({ ...shortcuts.config.getSnapshot(), revision: 'unbound' as never,
    document: { schemaVersion: 2, profiles: { 'desktop:macos': { 'session.rename': null } } } })
  await settle()
  expect(rename.getAttribute('aria-keyshortcuts')).toBeNull()
  expect(rename.querySelector('kbd')).toBeNull()
  remove()
  await settle()
  expect(rename.getAttribute('aria-keyshortcuts')).toBeNull()
  rename.click()
  await settle()
  expect(select).toHaveBeenCalledWith('rename')
  expect(resolveCommand).not.toHaveBeenCalled()
  await view.dispose()
})
