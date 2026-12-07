// @vitest-environment jsdom
/** Terminal names in docked and floating chrome, including inline rename. */
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { TerminalViewState } from '@deepseek-ai/dsh-api-terminal-controller/client'
import type { WebTerminalId } from '@deepseek-ai/dsh-api-terminal-controller/types'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { TerminalTitle } from '../src/client/TerminalTitle.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks() })

const info = { id: 'terminal' as WebTerminalId, title: 'bash', shell: { path: '/bin/bash', name: 'bash', args: ['-i'] }, cwd: '/workspace', cols: 80, rows: 24, state: 'running' as const, exitCode: null, origin: 'user' as const, control: 'user' as const }
const idle: TerminalViewState = { phase: 'idle', writable: false, environment: { cwd: '/workspace', maxCols: 200, maxRows: 100, scrollback: 1000, maxInputBytes: 1000, maxBufferedBytes: 100_000 } }

type TitleProps = Record<string, unknown>

const Docked = Html.component({
  name: 'DockedTitleSurface', props: componentProps<{ title: TitleProps; show: boolean }>(), model: Schema.Null, message: Schema.Never,
}).make({
  init: () => null, update: $ => $.model,
  view: h => h.div.attr('role', 'tab').attr('tabIndex', '0').attr('aria-selected', 'true').attr('data-dockkit-tab', 'tab')
    .children(h.span.children(h.props.show ? TerminalTitle(h, { key: 'title', props: h.props.title as never }) : null)),
})

const Floating = Html.component({
  name: 'FloatingTitleSurface', props: componentProps<{ title: TitleProps; show: boolean }>(), model: Schema.Null, message: Schema.Never,
}).make({
  init: () => null, update: $ => $.model,
  view: h => h.header.attr('data-dockkit-float-grip', 'pane')
    .children(h.div.attr('data-dockkit-float-title', '').children(
      h.span.children(h.props.show ? TerminalTitle(h, { key: 'title', props: h.props.title as never }) : null),
    )),
})

const surfaces = [
  { name: 'docked tab', component: Docked, selector: '[data-dockkit-tab]' },
  { name: 'floating grip', component: Floating, selector: '[data-dockkit-float-grip]' },
] as const

function bench(initialTitle = 'Terminal') {
  const tabInfo = createSnapshotStore<SidebarRightTabInfo | undefined>({
    sidebar: { expanded: true, fullscreen: false }, panel: { id: 'pane' as never, isFloating: false },
    tab: { id: 'tab' as never, kind: 'terminal', contentId: 'sidebar://terminal/1', title: initialTitle, visible: true,
      navigation: { address: 'sidebar://terminal/1', params: undefined, revision: 0 },
      signal: new AbortController().signal, actions: {} as never },
  })
  const terminal = createSnapshotStore<TerminalViewState | undefined>(idle)
  const model = { rename: vi.fn(async () => {}) }
  const atoms = new SnapshotAtoms()
  const title: TitleProps = {
    sources: { tabInfo: atoms.of(tabInfo) },
    keyedSources: { terminal: () => atoms.of(terminal) },
    view: () => model,
    t: makeTranslate(en),
  }
  const setTitle = (name: string) => {
    const current = tabInfo.getSnapshot()!
    tabInfo.set({ ...current, tab: { ...current.tab, title: name } })
  }
  return { tabInfo, terminal, model, title, setTitle }
}

async function mount(surface: typeof surfaces[number], title: TitleProps) {
  const view = await mountComponent(surface.component as never, { title, show: true } as never)
  const chip = (): HTMLElement => view.container.querySelector<HTMLElement>(surface.selector)!
  return { view, chip }
}

function text(container: HTMLElement, value: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('*')].find(element => element.children.length === 0 && element.textContent === value)
}

it.each(surfaces)('shows saved and attached terminal names in the $name', async (surface) => {
  const h = bench()
  const view = await mount(surface, h.title)
  expect(view.view.container.textContent).toBe('Terminal')
  h.setTitle('Saved terminal')
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(view.view.container.textContent).toBe('Saved terminal')
  h.terminal.set({ ...idle, info })
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(view.view.container.textContent).toBe('bash')
  expect(view.chip().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  expect(view.chip().querySelector('svg rect')).toBeNull()
  await view.view.dispose()
})

it.each(surfaces)('badges agent control in the $name and, after takeover, a confined sandbox', async (surface) => {
  const h = bench()
  const agentInfo = { ...info, origin: 'agent' as const, control: 'agent' as const, sandboxMode: 'workspace-write' as const }
  h.terminal.set({ ...idle, info: agentInfo })
  const view = await mount(surface, h.title)
  const hint = (label: string): string | null | undefined => text(view.view.container, label)?.closest('[title]')?.getAttribute('title')
  expect(view.view.container.textContent).toBe(`${en['badge.agent']}bash`)
  expect(hint(en['badge.agent'])).toBe(`${en['badge.agentHint']} ${en['badge.workspaceWriteHint']}`)
  h.terminal.set({ ...idle, info: { ...agentInfo, control: 'user' } })
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(view.view.container.textContent).toBe(`${en['badge.sandbox']}bash`)
  expect(hint(en['badge.sandbox'])).toBe(en['badge.workspaceWriteHint'])
  h.terminal.set({ ...idle, info: { ...agentInfo, control: 'user', sandboxMode: 'read-only' } })
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(hint(en['badge.sandbox'])).toBe(en['badge.readOnlyHint'])
  h.terminal.set({ ...idle, info: { ...agentInfo, sandboxMode: 'danger-full-access' } })
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(hint(en['badge.agent'])).toBe(en['badge.agentHint'])
  h.terminal.set({ ...idle, info: { ...agentInfo, control: 'user', sandboxMode: 'danger-full-access' } })
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(view.view.container.textContent).toBe('bash')
  await view.view.dispose()
})

it.each(surfaces)('renames from the $name pointer target, preserving dragging and isolating editor shortcuts', async (surface) => {
  const h = bench('Saved terminal')
  const view = await mount(surface, h.title)
  const outer = vi.fn()
  view.view.container.addEventListener('pointerdown', outer)
  view.view.container.addEventListener('dblclick', outer)
  const label = text(view.view.container, 'Saved terminal')!
  label.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  expect(outer).toHaveBeenCalledOnce()
  outer.mockClear()
  view.chip().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await settle()
  await view.view.setProps({ title: h.title, show: true } as never)
  const input = view.view.container.querySelector<HTMLInputElement>('input')!
  expect(input.getAttribute('aria-label')).toBe(en.rename)
  expect(document.activeElement).toBe(input)
  expect(input.selectionStart).toBe(0)
  expect(input.selectionEnd).toBe('Saved terminal'.length)
  input.value = ' Development '
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(h.model.rename).toHaveBeenCalledWith('Development')
  expect(h.model.rename).toHaveBeenCalledOnce()
  expect(view.view.container.querySelector('input')).toBeNull()
  expect(outer).not.toHaveBeenCalled()
  await view.view.dispose()
})

it.each(surfaces)('handles Escape, unchanged names and IME composition while editing the $name', async (surface) => {
  const h = bench()
  h.terminal.set({ ...idle, info })
  const view = await mount(surface, h.title)
  const edit = async (): Promise<HTMLInputElement> => {
    view.chip().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await settle()
    await view.view.setProps({ title: h.title, show: true } as never)
    return view.view.container.querySelector<HTMLInputElement>('input')!
  }
  let input = await edit()
  input.value = 'Cancelled'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(h.model.rename).not.toHaveBeenCalled()
  input = await edit()
  input.dispatchEvent(new FocusEvent('blur'))
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(h.model.rename).not.toHaveBeenCalled()
  input = await edit()
  input.value = '   '
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new FocusEvent('blur'))
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(h.model.rename).not.toHaveBeenCalled()
  input = await edit()
  input.value = '开发'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true }))
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(view.view.container.querySelector('input')).toBe(input)
  expect(h.model.rename).not.toHaveBeenCalled()
  input.dispatchEvent(new FocusEvent('blur'))
  await view.view.setProps({ title: h.title, show: true } as never)
  expect(h.model.rename).toHaveBeenCalledWith('开发')
  await view.view.dispose()
})

it.each(surfaces)('removes the native $name listener when its title unmounts', async (surface) => {
  const h = bench()
  h.terminal.set({ ...idle, info })
  const view = await mountComponent(surface.component as never, { title: h.title, show: false } as never)
  const outer = vi.fn()
  view.container.addEventListener('dblclick', outer)
  const chip = view.container.querySelector<HTMLElement>(surface.selector)!
  const add = vi.spyOn(chip, 'addEventListener')
  const remove = vi.spyOn(chip, 'removeEventListener')
  await view.setProps({ title: h.title, show: true } as never)
  const listener = add.mock.calls.find(([type]) => type === 'dblclick')?.[1]
  expect(typeof listener).toBe('function')
  await view.setProps({ title: h.title, show: false } as never)
  expect(remove).toHaveBeenCalledWith('dblclick', listener)
  chip.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  expect(outer).toHaveBeenCalledOnce()
  expect(h.model.rename).not.toHaveBeenCalled()
  await view.dispose()
})
