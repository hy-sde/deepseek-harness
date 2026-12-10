// @vitest-environment jsdom
/**
 * Desktop update status: the carrier observation the badge shares with the
 * sidebar, and the indicator's visible copy and actions.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { DesktopUpdateBridge, DesktopUpdatePresentation, DesktopUpdateView } from '../src/types.ts'
import { DesktopUpdateSource } from '../src/client/desktop-update-source.ts'
import { DesktopUpdateIndicator } from '../src/client/DesktopUpdateIndicator.ts'
import { en, zh } from '../src/client/locales.ts'

type SettingsTranslate = (key: string, params?: Record<string, unknown>) => string

/**
 * Resolve one dictionary the way the locale seat does.
 * @param dictionary - the namespace dictionary.
 * @returns the translate function the shell hands the indicator.
 */
function translate(dictionary: typeof zh | typeof en): SettingsTranslate {
  const messages: Readonly<Record<string, string>> = dictionary
  return (key, params) => Object.entries(params ?? {})
    .reduce((message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
      messages[key] ?? key)
}

beforeEach(() => {
  // jsdom ships no CSS.escape; the tooltip id resolver needs one.
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})

const mounts: ComponentMount[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

/**
 * Mount the indicator with the props the sidebar hands it, keeping them replaceable.
 * @param view - the update view to render.
 * @param options - the column state, dictionary, and shell action.
 * @returns the mount and a repaint that takes the next props.
 */
async function indicator(
  view: DesktopUpdateView,
  options: { wide?: boolean; hidden?: boolean; dictionary?: typeof zh | typeof en; onOpen?: () => void } = {},
) {
  const props = {
    wide: options.wide ?? true,
    hidden: options.hidden ?? false,
    t: translate(options.dictionary ?? zh),
    view,
    onOpen: options.onOpen ?? (() => {}),
  }
  const mount = await mountComponent(DesktopUpdateIndicator as never, props)
  mounts.push(mount)
  await settle()
  const paint = async (patch: Partial<typeof props>) => {
    Object.assign(props, patch)
    mount.setProps(props)
    await settle()
  }
  return { mount, paint, props }
}

/**
 * Find a button by its accessible name.
 * @param root - subtree to search.
 * @param name - aria-label or text.
 * @returns the matching button, if rendered.
 */
function buttonNamed(root: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...root.querySelectorAll('button')]
    .find(button => button.getAttribute('aria-label') === name || button.textContent === name)
}

/**
 * Read the open tooltip's text.
 * @returns the tooltip copy, or undefined when none is showing.
 */
function tooltip(): string | undefined {
  return document.querySelector('[role="tooltip"]')?.textContent ?? undefined
}

function fixture() {
  let listener: ((state: DesktopUpdatePresentation) => void) | undefined
  const status = Promise.withResolvers<DesktopUpdatePresentation>()
  const unsubscribe = vi.fn()
  const open = vi.fn(async () => {})
  const bridge: DesktopUpdateBridge = {
    status: () => status.promise,
    open,
    subscribe: (next) => { listener = next; return unsubscribe },
  }
  const source = new DesktopUpdateSource(bridge)
  return {
    open, status, unsubscribe, source,
    emit: (state: DesktopUpdatePresentation) => { listener?.(state) },
  }
}

const available = { phase: 'available', version: '1.0.1' } as const

it('renders nothing outside the Desktop carrier', async () => {
  const source = new DesktopUpdateSource(undefined)
  const { mount } = await indicator(source.store.getSnapshot(), { onOpen: () => { source.open() } })
  source.open()
  source.dispose()
  expect(mount.container.textContent).toBe('')
  expect(mount.container.querySelector('button')).toBeNull()
})

it('keeps the newest event, hides for connection priority, and invokes only the shell action', async () => {
  const f = fixture()
  try {
    f.emit(available)
    f.status.resolve({ phase: 'idle' })
    await vi.waitFor(() => { expect(f.source.store.getSnapshot().presentation).toEqual(available) })
    const { mount, paint } = await indicator(f.source.store.getSnapshot(), { onOpen: () => { f.source.open() } })
    buttonNamed(mount.container, '新版本')!.click()
    expect(f.open).toHaveBeenCalledOnce()
    await paint({ hidden: true })
    expect(buttonNamed(mount.container, '新版本')).toBeUndefined()
    f.emit({ phase: 'downloading', version: available.version, percent: 58 })
    await vi.waitFor(() => { expect(f.source.store.getSnapshot().presentation?.phase).toBe('downloading') })
    await paint({ hidden: false, view: f.source.store.getSnapshot() })
    expect(buttonNamed(mount.container, '58%')?.getAttribute('aria-disabled')).toBe('false')
    buttonNamed(mount.container, '58%')!.click()
    await vi.waitFor(() => { expect(f.open).toHaveBeenCalledTimes(2) })
    f.emit({ phase: 'error', version: available.version, failure: 'download' })
    await paint({ view: f.source.store.getSnapshot() })
    expect(buttonNamed(mount.container, '重试更新')).toBeTruthy()
    await paint({ wide: false })
    expect(buttonNamed(mount.container, '重试更新')).toBeUndefined()
  } finally {
    f.status.resolve(available)
  }
})

it('keeps bridge failures actionable and ignores status completion after unmount', async () => {
  const f = fixture()
  f.status.reject(new Error('IPC unavailable'))
  await vi.waitFor(() => { expect(f.source.store.getSnapshot().failed).toBe(true) })
  f.open.mockRejectedValueOnce(new Error('IPC unavailable'))
  const { mount } = await indicator(f.source.store.getSnapshot(), { onOpen: () => { f.source.open() } })
  buttonNamed(mount.container, '重试更新')!.click()
  expect(f.open).toHaveBeenCalledOnce()
  f.source.dispose()
  expect(f.unsubscribe).toHaveBeenCalledOnce()
  const late = fixture()
  late.source.dispose()
  late.status.resolve(available)
  await Promise.resolve()
  expect(late.unsubscribe).toHaveBeenCalledOnce()
  expect(late.source.store.getSnapshot()).toEqual({ failed: false, opening: false })
})

it('accepts initial status, coalesces actions, and ignores late events and action rejection after disposal', async () => {
  const f = fixture()
  const pending = Promise.withResolvers<undefined>()
  try {
    f.status.resolve(available)
    await vi.waitFor(() => { expect(f.source.store.getSnapshot().presentation).toEqual(available) })
    f.emit({ phase: 'verifying', version: available.version })
    f.source.open()
    expect(f.open).not.toHaveBeenCalled()
    f.emit(available)
    f.open.mockImplementationOnce(() => pending.promise)
    f.source.open()
    f.source.open()
    expect(f.open).toHaveBeenCalledOnce()
    const state = f.source.store.getSnapshot()
    expect(state.opening).toBe(true)
    f.source.dispose()
    f.source.open()
    f.emit({ phase: 'error', version: available.version, failure: 'install' })
    pending.reject(new Error('late IPC failure'))
    await Promise.resolve()
    expect(f.source.store.getSnapshot()).toBe(state)
  } finally {
    pending.resolve(undefined)
    f.status.resolve(available)
  }
})

it('keeps an event newer than an initial-status failure', async () => {
  const f = fixture()
  f.emit(available)
  f.status.reject(new Error('stale initial request'))
  await Promise.resolve()
  expect(f.source.store.getSnapshot().failed).toBe(false)
  expect(f.source.store.getSnapshot().presentation).toEqual(available)
})

it('renders the same semantic update in the active Web locale', async () => {
  const { mount, paint } = await indicator({ failed: false, opening: false, presentation: available })
  expect(buttonNamed(mount.container, '新版本')).toBeTruthy()
  await paint({ t: translate(en) })
  expect(buttonNamed(mount.container, 'Update')).toBeTruthy()
})

it('shows fallback progress and error details when the shell omits optional fields', async () => {
  const { mount, paint } = await indicator({
    failed: false, opening: false, presentation: { phase: 'downloading' },
  })
  const progress = buttonNamed(mount.container, '0%')!
  progress.focus()
  await settle()
  expect(tooltip()).toBe('0%')
  await paint({ view: { failed: false, opening: false, presentation: { phase: 'downloading', version: '1.0.1' } } })
  buttonNamed(mount.container, '0%')!.focus()
  await settle()
  expect(tooltip()).toContain('1.0.1')
  await paint({ view: { failed: false, opening: false, presentation: { phase: 'error' } } })
  buttonNamed(mount.container, '重试更新')!.focus()
  await settle()
  expect(tooltip()).toBe('安装更新失败，请稍后重试。')
})

it.each(['checking', 'verifying', 'installing'] as const)('shows only the version during %s in both locales', async (phase) => {
  const { mount, paint } = await indicator({
    failed: false, opening: false, presentation: { phase, version: '0.1.7-alpha.2' },
  })
  mount.container.querySelector('button')!.focus()
  await settle()
  expect(tooltip()).toBe('0.1.7-alpha.2')
  await paint({ t: translate(en) })
  mount.container.querySelector('button')!.focus()
  await settle()
  expect(tooltip()).toBe('0.1.7-alpha.2')
})

it.each([
  ['checking', '正在检查更新…'],
  ['verifying', '正在校验更新文件…'],
  ['installing', '正在准备重启…'],
] as const)('retains the state label when %s has no version', async (phase, label) => {
  const { mount } = await indicator({ failed: false, opening: false, presentation: { phase } })
  const button = buttonNamed(mount.container, label)
  if (button === undefined) throw new Error(`no ${phase} label`)
  button.focus()
  await settle()
  expect(tooltip()).toBe(label)
})

it('localizes fullscreen timeout guidance and preserves the retry action', async () => {
  const onOpen = vi.fn()
  const { mount, paint } = await indicator({
    failed: false, opening: false, presentation: { phase: 'error', failure: 'fullscreen-timeout', version: available.version },
  }, { onOpen })
  const copy: string[] = []
  for (const dictionary of [zh, en]) {
    await paint({ t: translate(dictionary) })
    mount.container.querySelector('button')!.focus()
    await settle()
    copy.push(tooltip() ?? '')
  }
  expect(copy).toEqual([
    '无法退出全屏，请退出全屏后重试更新',
    'Could not exit fullscreen. Exit fullscreen, then retry the update.',
  ])
  mount.container.querySelector('button')!.click()
  expect(onOpen).toHaveBeenCalledOnce()
})

it('keeps a configuration error actionable while download progress continues', async () => {
  const onOpen = vi.fn()
  const { mount, paint } = await indicator({
    failed: false, opening: false, presentation: { phase: 'idle', configurationError: 'format' },
  }, { onOpen })
  buttonNamed(mount.container, '配置不可用')!.click()
  expect(onOpen).toHaveBeenCalledOnce()
  await paint({ view: { failed: false, opening: false, presentation: { phase: 'downloading', percent: 58, configurationError: 'cleanup' } } })
  buttonNamed(mount.container, '配置不可用')!.click()
  expect(onOpen).toHaveBeenCalledTimes(2)
})

it('opens download status while the original download action remains pending and coalesces status clicks', async () => {
  const f = fixture()
  f.status.resolve(available)
  await vi.waitFor(() => { expect(f.source.store.getSnapshot().presentation).toEqual(available) })
  const { mount, paint } = await indicator(f.source.store.getSnapshot(), { onOpen: () => { f.source.open() } })
  const download = Promise.withResolvers<undefined>()
  const statusDialog = Promise.withResolvers<undefined>()
  try {
    f.open.mockImplementationOnce(() => download.promise).mockImplementationOnce(() => statusDialog.promise)
    buttonNamed(mount.container, '新版本')!.click()
    await vi.waitFor(() => { expect(f.source.store.getSnapshot().opening).toBe(true) })
    expect(f.open).toHaveBeenCalledOnce()
    await paint({ view: f.source.store.getSnapshot() })
    expect(buttonNamed(mount.container, '新版本')?.getAttribute('aria-disabled')).toBe('true')
    f.emit({ phase: 'downloading', percent: 12, version: available.version })
    await vi.waitFor(() => { expect(f.source.store.getSnapshot().presentation?.phase).toBe('downloading') })
    await paint({ view: f.source.store.getSnapshot() })
    // Downloading stays actionable: the click opens the status dialog, and a
    // further click joins that operation instead of starting another.
    buttonNamed(mount.container, '12%')!.click()
    await vi.waitFor(() => { expect(f.open).toHaveBeenCalledTimes(2) })
    await paint({ view: f.source.store.getSnapshot() })
    expect(buttonNamed(mount.container, '12%')?.getAttribute('aria-disabled')).toBe('true')
    buttonNamed(mount.container, '12%')!.click()
    expect(f.open).toHaveBeenCalledTimes(2)
    download.resolve(undefined)
    statusDialog.resolve(undefined)
    await vi.waitFor(() => { expect(f.source.store.getSnapshot().opening).toBe(false) })
    await paint({ view: f.source.store.getSnapshot() })
    expect(buttonNamed(mount.container, '12%')?.getAttribute('aria-disabled')).toBe('false')
  } finally {
    download.resolve(undefined)
    statusDialog.resolve(undefined)
  }
})
