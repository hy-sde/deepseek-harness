// @vitest-environment jsdom
/** Terminal startup, title editing, and xterm's screen lifetime. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ITheme } from '@xterm/xterm'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'



import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { ThemeSnapshot } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { TerminalViewState } from '@deepseek-ai/dsh-api-terminal-controller/client'
import type { WebTerminalId } from '@deepseek-ai/dsh-api-terminal-controller/types'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { TerminalBody } from '../src/client/terminal.ts'

import { en, zh } from '../src/client/locales.ts'

const fake = vi.hoisted(() => ({
  terminals: [] as FakeTerminal[],
  dimensions: { cols: 120, rows: 40 } as { cols: number; rows: number } | undefined,
}))
class FakeTerminal {
  options: { disableStdin?: boolean; theme?: ITheme; fontFamily?: string; fontSize?: number }
  textarea: HTMLTextAreaElement | undefined = document.createElement('textarea')
  input: ((data: string) => void) | undefined
  readonly disposeInput = vi.fn()
  readonly parser = { registerOscHandler: vi.fn(() => ({ dispose: vi.fn() })) }
  renderFrame: (() => void) | undefined
  readonly disposeRender = vi.fn(() => { this.renderFrame = undefined })
  readonly onRender = vi.fn((listener: () => void) => {
    this.renderFrame = listener
    return { dispose: this.disposeRender }
  })
  readonly resize = vi.fn()
  readonly reset = vi.fn()
  readonly focus = vi.fn()
  readonly dispose = vi.fn()
  readonly write = vi.fn((_data: string, callback: () => void) => { callback() })
  readonly loadAddon = vi.fn()
  constructor(options: object) { this.options = options; fake.terminals.push(this) }
  open(node: HTMLElement) { node.appendChild(this.textarea!) }
  onData(input: (data: string) => void) { this.input = input; return { dispose: this.disposeInput } }
}
vi.mock('@xterm/xterm', () => ({ Terminal: vi.fn(function (options: object) { return new FakeTerminal(options) }) }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { proposeDimensions() { return fake.dimensions } } }))

let measure: (() => void) | undefined
const disconnect = vi.fn()
let boxWidth = 800
let boxHeight = 600
beforeEach(() => {
  fake.terminals.length = 0
  fake.dimensions = { cols: 120, rows: 40 }
  boxWidth = 800
  boxHeight = 600
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => boxWidth)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => boxHeight)
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { measure = callback } observe() {} disconnect = disconnect })
})
afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  disconnect.mockClear()
  measure = undefined
})

const info = { id: 'terminal' as WebTerminalId, title: 'bash', shell: { path: '/bin/bash', name: 'bash', args: ['-i'] }, cwd: '/workspace', cols: 80, rows: 24, state: 'running' as const, exitCode: null, origin: 'user' as const, control: 'user' as const }
const environment = { cwd: '/workspace', maxCols: 200, maxRows: 100, scrollback: 1000, maxInputBytes: 1000, maxBufferedBytes: 100_000 }
const idle: TerminalViewState = { phase: 'idle', writable: false, environment }
const themeOf = (): ThemeSnapshot => ({
  preference: 'light', fontSizes: { text: 14, code: 11, terminal: 13 }, fontFamilies: { text: '', code: '', terminal: '' },
  active: { id: 'light', colorScheme: 'light', tokens: {} }, themes: [], revision: 0,
})

function role(container: HTMLElement, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(element =>
    (element.getAttribute('aria-label') ?? element.textContent) === name)
}
function text(container: HTMLElement, value: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('*')].find(element => element.children.length === 0 && element.textContent === value)
}

async function mount(initial: TerminalViewState | undefined = idle, dictionary = en) {
  let visible = true
  const model = {
    mount: vi.fn(() => vi.fn()), refresh: vi.fn(async () => {}),
    rename: vi.fn(async () => {}), connect: vi.fn(), write: vi.fn(), resize: vi.fn(), acknowledge: vi.fn(),
  }
  const detach = vi.fn()
  model.mount.mockReturnValue(detach)
  const openTab = vi.fn()
  const tabInfo = createSnapshotStore<SidebarRightTabInfo | undefined>({
    sidebar: { expanded: true, fullscreen: false }, panel: { id: 'pane' as never, isFloating: false },
    tab: { id: 'tab' as never, kind: 'terminal', contentId: 'sidebar://terminal/1', title: 'Terminal', visible,
      navigation: { address: 'sidebar://terminal/1', params: undefined, revision: 0 },
      signal: new AbortController().signal, actions: { openTab } as never },
  })
  const terminalState = createSnapshotStore<TerminalViewState | undefined>(initial)
  const theme = createSnapshotStore(themeOf())
  const props: Record<string, unknown> = {
    view: () => model,
    sources: { tabInfo, theme },
    keyedSources: { terminal: () => terminalState },
    t: makeTranslate(dictionary),
  }
  const view = await mountComponent(TerminalBody as never, props as never)
  return {
    view, model, detach, openTab, tabInfo, terminalState, theme,
    setLocale: async (dict: typeof en) => { props.t = makeTranslate(dict); await view.setProps(props as never) },
    changeTheme(next: Partial<ThemeSnapshot> = {}) {
      theme.set({ ...theme.getSnapshot(), ...next, revision: theme.getSnapshot().revision + 1 })
    },
    update(next: TerminalViewState | undefined, shown = visible) {
      terminalState.set(next)
      if (shown !== visible) {
        visible = shown
        const current = tabInfo.getSnapshot()
        if (current !== undefined) tabInfo.set({ ...current, tab: { ...current.tab, visible: shown } })
      }
    },
  }
}

it('mounts automatic startup and offers retry only when startup fails', async () => {
  const h = await mount({ ...idle, phase: 'loading', environment: undefined })
  await settle()
  for (let i = 0; i < 20 && h.model.mount.mock.calls.length === 0; i++) await settle()
  expect(h.model.mount).toHaveBeenCalledOnce()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toBe(en.loading)
  expect(h.view.container.querySelector('select')).toBeNull()
  expect(h.view.container.querySelector('button')).toBeNull()
  h.update({ ...idle, phase: 'failed', error: 'unavailable' })
  await settle()
  expect(h.view.container.querySelector('[role="alert"]')?.textContent).toContain('unavailable')
  role(h.view.container, en.retry)!.click()
  await settle()
  expect(h.model.refresh).toHaveBeenCalledOnce()
  h.update({ ...idle, phase: 'disconnected' })
  await settle()
  role(h.view.container, en.reconnect)!.click()
  await settle()
  expect(h.model.refresh).toHaveBeenCalledTimes(2)
  h.update({ ...idle, phase: 'creating' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toBe(en.creating)
  h.update({ ...idle, phase: 'closing' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')).toBeNull()
  expect(h.view.container.querySelector('button')).toBeNull()
  h.update(undefined)
  await settle()
  expect(h.view.container.childElementCount).toBe(0)
  expect(h.model.mount).toHaveBeenCalledOnce()
  await h.view.dispose()
})

it('shows only the terminal screen while connected and detaches on unmount', async () => {
  const h = await mount({ ...idle, info, phase: 'connected', writable: true })
  await settle()
  expect(h.view.container.querySelector('textarea')?.getAttribute('aria-label')).toBe(en.title)
  expect(h.view.container.querySelector('[role="status"]')).toBeNull()
  expect(h.view.container.querySelector('button')).toBeNull()
  expect(text(h.view.container, '/workspace')).toBeUndefined()
  await h.view.dispose()
  expect(h.detach).toHaveBeenCalledOnce()
})

it('keeps one emulator across rename and locale updates, applies snapshots and output once, and releases listeners', async () => {
  const snapshot: TerminalViewState = { ...idle, info, phase: 'connected', writable: true, render: { revision: 1, frame: { type: 'snapshot', writable: true, sequence: 0, info, screen: 'restored' } } }
  const h = await mount(snapshot)
  await settle()
  const terminal = fake.terminals[0]!
  expect(terminal.reset).toHaveBeenCalledOnce()
  expect(terminal.write).toHaveBeenCalledWith('restored', expect.any(Function))
  expect(h.model.acknowledge).toHaveBeenCalledWith(1)
  expect(terminal.focus).toHaveBeenCalled()
  terminal.input?.('help\t')
  expect(h.model.write).toHaveBeenCalledWith('help\t', false)
  h.update({ ...snapshot, render: { revision: 2, frame: { type: 'output', sequence: 1, data: 'live' } } })
  await settle()
  expect(terminal.write).toHaveBeenCalledWith('live', expect.any(Function))
  h.update({ ...snapshot, render: { revision: 2, frame: { type: 'output', sequence: 1, data: 'duplicate' } } })
  await settle()
  expect(terminal.write).toHaveBeenCalledTimes(2)
  h.update({ ...snapshot, info: { ...info, title: 'Development' } })
  await h.setLocale(zh)
  expect(fake.terminals).toHaveLength(1)
  expect(terminal.textarea?.getAttribute('aria-label')).toBe(zh.title)
  await h.view.dispose()
  expect(terminal.dispose).toHaveBeenCalledOnce()
  expect(terminal.disposeInput).toHaveBeenCalledOnce()
  expect(disconnect).toHaveBeenCalledOnce()
})

it('marks emulator input as typed only shortly after a person gesture, never for focus reports or scrolling', async () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
  const h = await mount({ ...idle, info, phase: 'connected', writable: true })
  await settle()
  const terminal = fake.terminals[0]!
  terminal.input?.('\x1b[?1;2c')
  expect(h.model.write).toHaveBeenLastCalledWith('\x1b[?1;2c', false)
  terminal.textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }))
  now.mockReturnValue(1100)
  terminal.input?.('l')
  expect(h.model.write).toHaveBeenLastCalledWith('l', true)
  now.mockReturnValue(1400)
  terminal.input?.('\x1b[I')
  expect(h.model.write).toHaveBeenLastCalledWith('\x1b[I', false)
  terminal.textarea!.dispatchEvent(new Event('paste', { bubbles: true }))
  terminal.input?.('pasted')
  expect(h.model.write).toHaveBeenLastCalledWith('pasted', true)
  now.mockReturnValue(2000)
  terminal.textarea!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  terminal.input?.('\x1b[I')
  expect(h.model.write).toHaveBeenLastCalledWith('\x1b[I', false)
  terminal.input?.('\x1b[O')
  expect(h.model.write).toHaveBeenLastCalledWith('\x1b[O', false)
  terminal.input?.('\x1b[<0;3;4M')
  expect(h.model.write).toHaveBeenLastCalledWith('\x1b[<0;3;4M', true)
  now.mockReturnValue(3000)
  terminal.textarea!.dispatchEvent(new Event('wheel', { bubbles: true }))
  terminal.input?.('\x1b[B')
  expect(h.model.write).toHaveBeenLastCalledWith('\x1b[B', false)
  await h.view.dispose()
})

it('displays disconnect, close and exit states and offers explicit reconnection and takeover', async () => {
  const h = await mount({ ...idle, info, phase: 'connecting' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toBe(en.connecting)
  h.update({ ...idle, info, phase: 'connected' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toContain(en.readonly)
  expect(fake.terminals[0]!.options.disableStdin).toBe(true)
  role(h.view.container, en.control)!.click()
  await settle()
  expect(h.model.connect).toHaveBeenCalledOnce()
  for (const phase of ['disconnected', 'failed'] as const) {
    h.update({ ...idle, info, phase })
    await settle()
    role(h.view.container, en.reconnect)!.click()
    await settle()
  }
  expect(h.model.connect).toHaveBeenCalledTimes(3)
  h.update({ ...idle, info, phase: 'closing' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')).toBeNull()
  h.update({ ...idle, info, phase: 'closed' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toContain(en.closed)
  h.update({ ...idle, info: { ...info, state: 'exited', exitCode: 5 }, phase: 'connected' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toContain('Process exited (5)')
  h.update({ ...idle, info: { ...info, state: 'exited', error: 'provider stopped' }, phase: 'connected' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toContain('Process exited (—)')
  expect(h.view.container.querySelector('[role="alert"]')?.textContent).toContain('provider stopped')
  h.update({ ...idle, info: { ...info, state: 'failed', error: 'provider unreachable' }, phase: 'connected' })
  await settle()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toBe(en.unavailable)
  await h.view.dispose()
})

it('updates screen, cursor and selection colors without replacing the terminal or clearing output', async () => {
  const colors = { backgroundColor: 'rgb(255, 255, 255)', color: 'rgb(23, 25, 29)' }
  vi.spyOn(window, 'getComputedStyle').mockImplementation(() => colors as CSSStyleDeclaration)
  const h = await mount({ ...idle, info, phase: 'connected', writable: true })
  await settle()
  const terminal = fake.terminals[0]!
  expect(terminal.options.theme).toMatchObject({
    background: colors.backgroundColor, foreground: colors.color, cursor: colors.color, selectionForeground: colors.backgroundColor,
  })
  const appliedTheme = terminal.options.theme
  h.changeTheme()
  await settle()
  expect(terminal.options.theme).toBe(appliedTheme)
  colors.backgroundColor = 'rgb(23, 25, 29)'
  colors.color = 'rgb(231, 233, 238)'
  h.changeTheme()
  await settle()
  expect(terminal.options.theme).toEqual({
    background: colors.backgroundColor, foreground: colors.color, cursor: colors.color, cursorAccent: colors.backgroundColor,
    selectionBackground: colors.color, selectionForeground: colors.backgroundColor, selectionInactiveBackground: colors.color,
  })
  expect(fake.terminals).toEqual([terminal])
  expect(terminal.reset).not.toHaveBeenCalled()
  expect(terminal.dispose).not.toHaveBeenCalled()
  expect(h.model.mount).toHaveBeenCalledOnce()
  // The native mount re-arms on a props update; the next test covers disposal.
  void h.detach
  await h.view.dispose()
})

it('applies the terminal font list and size and refits without replacing the terminal', async () => {
  const state: TerminalViewState = { ...idle, info, phase: 'connected', writable: true }
  const h = await mount(state)
  await settle()
  const terminal = fake.terminals[0]!
  const stack = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
  expect(terminal.options.fontFamily).toBe(stack)
  h.model.resize.mockClear()
  h.changeTheme({ fontFamilies: { text: '"Inter"', code: '', terminal: '' } })
  await settle()
  expect(h.model.resize).not.toHaveBeenCalled()
  fake.dimensions = { cols: 100, rows: 30 }
  h.changeTheme({ fontFamilies: { text: '', code: '', terminal: '"MesloLGS NF"' } })
  await settle()
  expect(terminal.options.fontFamily).toBe(`"MesloLGS NF", ${stack}`)
  expect(h.model.resize).toHaveBeenCalledWith(100, 30)
  h.model.resize.mockClear()
  h.update(state, false)
  await settle()
  h.changeTheme({ fontFamilies: { text: '', code: '', terminal: '' } })
  await settle()
  expect(terminal.options.fontFamily).toBe(stack)
  expect(h.model.resize).not.toHaveBeenCalled()
  h.update(state, true)
  await settle()
  expect(terminal.options.fontSize).toBe(13)
  fake.dimensions = { cols: 90, rows: 25 }
  h.changeTheme({ fontSizes: { text: 14, code: 11, terminal: 16 } })
  await settle()
  expect(terminal.options.fontSize).toBe(16)
  expect(h.model.resize).toHaveBeenCalledWith(90, 25)
  expect(fake.terminals).toEqual([terminal])
  expect(terminal.dispose).not.toHaveBeenCalled()
  await h.view.dispose()
})

it('reads the current theme on xterm render and releases the cursor listener on unmount', async () => {
  const colors = { backgroundColor: 'rgb(255, 255, 255)', color: 'rgb(23, 25, 29)' }
  const cursor = document.createElement('span')
  cursor.className = 'xterm-cursor'
  cursor.style.backgroundColor = 'black'
  cursor.style.color = 'cyan'
  const readStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation(element => element === cursor ? readStyle(element) : colors as CSSStyleDeclaration)
  const h = await mount({ ...idle, info, phase: 'connected', writable: true })
  await settle()
  const terminal = fake.terminals[0]!
  const screen = terminal.textarea!.parentElement!
  screen.append(cursor)
  const appliedTheme = terminal.options.theme
  terminal.renderFrame?.()
  expect(screen.style.getPropertyValue('--terminal-cursor')).toBe('#ffffff')
  expect(screen.style.getPropertyValue('--terminal-cursor-accent')).toBe('#000000')
  expect(terminal.options.theme).toBe(appliedTheme)

  colors.backgroundColor = 'rgb(23, 25, 29)'
  colors.color = 'rgb(231, 233, 238)'
  h.changeTheme()
  await settle()
  terminal.renderFrame?.()
  expect(screen.style.getPropertyValue('--terminal-cursor')).toBe(colors.color)
  expect(fake.terminals).toEqual([terminal])
  await h.view.dispose()
  expect(terminal.disposeRender).toHaveBeenCalledOnce()
  expect(terminal.renderFrame).toBeUndefined()
})

it('fits only visible writable terminals with measurable dimensions and clamps the provider limits', async () => {
  const state: TerminalViewState = { ...idle, info, phase: 'connected', writable: true }
  const h = await mount(state)
  await settle()
  expect(h.model.resize).toHaveBeenCalledWith(120, 40)
  h.model.resize.mockClear()
  fake.dimensions = { cols: 500, rows: 300 }
  measure?.()
  expect(h.model.resize).toHaveBeenCalledWith(200, 100)
  h.model.resize.mockClear()
  h.update(state, false)
  await settle()
  measure?.()
  h.update({ ...state, writable: false }, true)
  await settle()
  measure?.()
  expect(h.model.resize).not.toHaveBeenCalled()

  boxWidth = 0
  h.update(state)
  await settle()
  measure?.()
  boxWidth = 800
  boxHeight = 0
  measure?.()
  h.update({ ...state, info: { ...info, cols: 81 } })
  await settle()
  expect(h.model.resize).not.toHaveBeenCalled()
  boxHeight = 600
  fake.dimensions = undefined
  measure?.()
  h.update({ ...state, environment: undefined })
  await settle()
  fake.dimensions = { cols: 40, rows: 20 }
  measure?.()
  h.update(state)
  await settle()
  for (const dimensions of [{ cols: 1, rows: 20 }, { cols: 40, rows: 0 }]) { fake.dimensions = dimensions; measure?.() }
  expect(h.model.resize).not.toHaveBeenCalled()
  await h.view.dispose()
})

it('starts a recovered screen with no local history when environment discovery is unavailable', async () => {
  const h = await mount({ ...idle, info, environment: undefined })
  await settle()
  expect(fake.terminals[0]!.options).toHaveProperty('scrollback', 0)
  await h.view.dispose()
})

it.each([en, zh])('translates known terminal failures while retaining unknown Host diagnostics', async (dictionary) => {
  const h = await mount(idle, dictionary)
  for (const issue of ['missingTerminal', 'inputFull', 'attachmentEnded', 'invalidOutput', 'terminalLimit'] as const) {
    h.update({ ...idle, phase: 'failed', issue, error: 'raw diagnostic' })
    await settle()
    expect(h.view.container.querySelector('[role="alert"]')?.textContent).toContain(dictionary[issue])
    expect(h.view.container.querySelector('[role="alert"]')?.textContent).not.toContain('raw diagnostic')
  }
  h.update({ ...idle, phase: 'failed', error: 'Host permission denied' })
  await settle()
  expect(h.view.container.querySelector('[role="alert"]')?.textContent).toContain('Host permission denied')
  await h.view.dispose()
})

it.each([en, zh])('offers an explicit new terminal for missing instances without retrying the lost process', async (dictionary) => {
  const h = await mount({ ...idle, phase: 'failed', issue: 'missingTerminal', error: 'raw Host diagnostic' }, dictionary)
  await settle()
  expect(h.view.container.querySelector('[role="alert"]')?.textContent).toBe(dictionary.missingTerminal)
  expect(role(h.view.container, dictionary.reconnect)).toBeUndefined()
  expect(role(h.view.container, dictionary.retry)).toBeUndefined()
  expect(h.view.container.querySelector('textarea')).toBeNull()
  role(h.view.container, dictionary.new)!.click()
  expect(h.openTab).toHaveBeenCalledExactlyOnceWith('terminal', { replaceTab: true })
  expect(h.model.refresh).not.toHaveBeenCalled()
  expect(h.model.connect).not.toHaveBeenCalled()
  await h.view.dispose()
})

it('removes a stale emulator when the Host confirms the terminal is missing', async () => {
  const h = await mount({ ...idle, info, phase: 'connected', writable: true })
  await settle()
  const terminal = fake.terminals[0]!
  h.update({ ...idle, info, phase: 'failed', issue: 'missingTerminal' })
  await settle()
  expect(terminal.dispose).toHaveBeenCalledOnce()
  expect(role(h.view.container, en.new)).toBeDefined()
  await h.view.dispose()
})

it('keeps the screen on a temporary disconnect and presents reconnection without transport diagnostics', async () => {
  const h = await mount({ ...idle, info, phase: 'disconnected', error: 'Remote mux WebSocket closed: 1006' })
  await settle()
  expect(h.view.container.querySelector('[role="alert"]')).toBeNull()
  expect(h.view.container.querySelector('[role="status"]')?.textContent).toContain(en.disconnected)
  expect(h.view.container.querySelector('textarea')).not.toBeNull()
  expect(role(h.view.container, en.new)).toBeUndefined()
  role(h.view.container, en.reconnect)!.click()
  await settle()
  expect(h.model.connect).toHaveBeenCalledOnce()
  expect(h.openTab).not.toHaveBeenCalled()
  await h.view.dispose()
})

it('offers a new terminal after process exit while preserving its final output for reading', async () => {
  const h = await mount({ ...idle, info: { ...info, state: 'exited', exitCode: 0 }, phase: 'failed' })
  await settle()
  expect(h.view.container.querySelector('textarea')).not.toBeNull()
  expect(role(h.view.container, en.reconnect)).toBeUndefined()
  role(h.view.container, en.new)!.click()
  expect(h.openTab).toHaveBeenCalledExactlyOnceWith('terminal', { replaceTab: true })
  await h.view.dispose()
})
