// @vitest-environment jsdom
/** Guide shell discovery, direct launch, and cancellation stay within the entry lifetime. */
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PaneId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { TerminalLaunchShells } from '@deepseek-ai/dsh-api-terminal-controller/client'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { TerminalGuide } from '../src/client/TerminalGuide.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})
const SESSION = brandString<SessionId>('s-terminal-guide')
const t = makeTranslate(en)

const choices: TerminalLaunchShells = {
  shells: [{ name: 'bash', path: '/bin/bash', args: ['-i'] }, { name: 'zsh', path: '/bin/zsh', args: ['-i'] }],
  selectedShell: '/bin/zsh',
}

type GuideShortcut = Pick<ShortcutCatalogEntry, 'keys' | 'aria'>
const catalogEntry = (shortcut: GuideShortcut): ShortcutCatalogEntry => ({
  id: 'terminal.new' as ShortcutCatalogEntry['id'], label: en.new, aliases: [], binding: null,
  modified: false, conflicts: [], issue: null, ...shortcut,
})

function info(openTab: ReturnType<typeof vi.fn>): SidebarRightTabInfo {
  return {
    sidebar: { expanded: true, fullscreen: false },
    panel: { id: brandString<PaneId>('pane-guide'), isFloating: false },
    tab: { id: brandString<TabId>('tab-guide'), kind: 'guide', contentId: 'sidebar://guide', title: 'Start',
      visible: true, signal: new AbortController().signal,
      navigation: { address: 'sidebar://guide', params: undefined, revision: 0 },
      actions: { openTab, bindCommands: vi.fn(() => vi.fn()), openResource: vi.fn(), close: vi.fn() } as never },
  }
}

async function waitFor(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (check()) return
    await settle()
  }
  throw new Error('condition not met')
}

async function mount(description: string | undefined, shortcut?: GuideShortcut) {
  const loadShells = vi.fn<(signal: AbortSignal) => Promise<TerminalLaunchShells>>(async () => choices)
  const selectShell = vi.fn()
  const openTab = vi.fn()
  const shortcuts = createSnapshotStore<readonly ShortcutCatalogEntry[]>(shortcut === undefined ? [] : [catalogEntry(shortcut)])
  const tabInfo = createSnapshotStore(info(openTab))
  const props = {
    sessionId: SESSION,
    sources: { shortcuts, tabInfo },
    loadShells, selectShell, entryId: 'new', kind: 'terminal', title: en.new, description, t,
  }
  const view = await mountComponent(TerminalGuide as never, props as never)
  const setShortcut = async (next: GuideShortcut) => {
    shortcuts.set([catalogEntry(next)])
    await view.setProps(props as never)
  }
  return {
    view, openTab, loadShells, selectShell, setShortcut,
    open: () =>{  view.container.querySelector<HTMLButtonElement>('[data-terminal-shell-trigger]')!.click() },
  }
}

it('opens the default shell from the main button without querying a menu', async () => {
  const h = await mount(en.description)
  const main = h.view.container.querySelector<HTMLButtonElement>('button')!
  expect(main.getAttribute('aria-label')).toBe(`${en.new} ${en.description}`)
  main.click()
  expect(h.openTab).toHaveBeenCalledExactlyOnceWith('terminal', { replaceTab: true })
  expect(h.loadShells).not.toHaveBeenCalled()
  expect(h.view.container.querySelector('button button')).toBeNull()
  await h.view.dispose()
})

it.each(['hover', 'focus'] as const)('keeps the terminal shortcut inline without a tooltip on %s after rebinding', async (trigger) => {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(any-hover: hover)' })))
  const h = await mount(en.description, { keys: ['Ctrl', '`'], aria: 'Control+`' })
  const button = h.view.container.querySelector<HTMLButtonElement>('button')!
  if (trigger === 'hover') button.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
  else button.focus()
  await settle()
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
  expect([...h.view.container.querySelectorAll('kbd')].map(key => key.textContent)).toEqual(['Ctrl', '`'])
  expect(button.getAttribute('aria-keyshortcuts')).toBe('Control+`')

  await h.setShortcut({ keys: ['Alt', 'T'], aria: 'Alt+t' })
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
  expect([...h.view.container.querySelectorAll('kbd')].map(key => key.textContent)).toEqual(['Alt', 'T'])
  expect(button.getAttribute('aria-keyshortcuts')).toBe('Alt+t')

  await h.setShortcut({ keys: [], aria: undefined })
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
  expect(button.hasAttribute('aria-keyshortcuts')).toBe(false)
  await h.view.dispose()
})

it('loads on demand, remembers a selected shell before opening, and cancels on menu dismissal', async () => {
  const h = await mount(en.description)
  h.open()
  await settle()
  await waitFor(() => document.querySelector('[role="menuitem"]') !== null)
  expect(h.openTab).not.toHaveBeenCalled()
  const signal = h.loadShells.mock.calls[0]![0]
  h.selectShell.mockImplementation(() => { expect(h.openTab).not.toHaveBeenCalled() })
  const bash = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'bash')!
  bash.click()
  await settle()
  expect(h.selectShell).toHaveBeenCalledExactlyOnceWith('/bin/bash')
  expect(h.openTab).toHaveBeenCalledExactlyOnceWith('terminal', { replaceTab: true, params: { shellPath: '/bin/bash' } })
  expect(signal.aborted).toBe(true)
  h.open()
  await waitFor(() => [...document.querySelectorAll('[role="menuitem"]')].some(item => item.textContent === 'bash'))
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await settle()
  expect(document.querySelector('[role="menu"]')).toBeNull()
  await waitFor(() =>  h.loadShells.mock.calls[1]![0].aborted)
  await h.view.dispose()
})

it.each([new Error('offline'), 'offline'])('offers an in-place retry after discovery fails: %s', async (error) => {
  const h = await mount(en.description)
  h.loadShells.mockRejectedValueOnce(error)
  h.open()
  await settle()
  await waitFor(() => [...document.querySelectorAll('[role="menuitem"]')].some(item => item.textContent === en.retry))
  const retry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === en.retry)!
  retry.click()
  await waitFor(() => [...document.querySelectorAll('[role="menuitem"]')].some(item => item.textContent === 'bash'))
  expect(h.loadShells).toHaveBeenCalledTimes(2)
  expect(h.openTab).not.toHaveBeenCalled()
  await h.view.dispose()
})

it('shows empty discovery without opening a terminal and supports title-only cards', async () => {
  const h = await mount(undefined)
  const main = h.view.container.querySelector<HTMLButtonElement>('button')!
  expect(main.getAttribute('aria-label')).toBe(en.new)
  expect(h.view.container.textContent).not.toContain(en.description)
  h.loadShells.mockResolvedValue({ shells: [], selectedShell: undefined })
  h.open()
  await waitFor(() => [...document.querySelectorAll('[role="menuitem"]')].some(item => item.textContent === en.shellEmpty))
  expect(h.openTab).not.toHaveBeenCalled()
  await h.view.dispose()
})

it.each(['resolve', 'reject'] as const)('ignores a late %s after a loading entry unmounts', async (outcome) => {
  const h = await mount(en.description)
  const pending = Promise.withResolvers<TerminalLaunchShells>()
  h.loadShells.mockReturnValue(pending.promise)
  h.open()
  await settle()
  await waitFor(() => (document.querySelector('[role="menu"]')?.textContent ?? '').includes(en.shellLoading))
  const signal = h.loadShells.mock.calls[0]![0]
  await h.view.dispose()
  expect(signal.aborted).toBe(true)
  if (outcome === 'resolve') pending.resolve(choices)
  else pending.reject(new Error('late failure'))
  await pending.promise.catch(() => {})
  expect(h.openTab).not.toHaveBeenCalled()
})
