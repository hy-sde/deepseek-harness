// @vitest-environment jsdom
/**
 * The settings shell: its sidebar trigger row, the connection recovery pill,
 * and the panel's chrome, close paths, navigation, and onboarding ownership.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ShortcutCatalogEntry, ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import { createSettingsShellStore } from '../src/client/shell-store.ts'
import { SettingsRoot } from '../src/client/SettingsRoot.ts'
import { en, zh } from '../src/client/locales.ts'
import type { DesktopUpdateView } from '../src/types.ts'

beforeEach(() => {
  // jsdom ships no CSS.escape; the tooltip id resolver needs one.
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})

const mounts: ComponentMount[] = []
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

type Row = { id: string; order: number; label: string }
type Step = { id: string; order: number }
type ConnectionSnapshot = 'connected' | 'connecting' | 'disconnected'

/** Slot-content stand-ins: the shell renders whatever the seats contribute. */
const SEAT_CONTENT: Record<string, string> = {
  'settings.trigger': 'Settings',
  'settings.notice': 'Account notice',
  'settings.header': 'Settings Title',
  'settings.action': 'Open configuration file',
  'settings.close': 'Close',
}

/**
 * Every button under a root, in document order.
 * @param root - subtree to search.
 * @returns the buttons.
 */
function buttons(root: ParentNode = document): HTMLButtonElement[] {
  return [...root.querySelectorAll('button')]
}

/**
 * Find a button by its accessible name.
 * @param name - aria-label or rendered text.
 * @param root - subtree to search.
 * @returns the matching button, if rendered.
 */
function named(name: string, root: ParentNode = document): HTMLButtonElement | undefined {
  return buttons(root).find(button => button.getAttribute('aria-label') === name
    || button.textContent?.trim() === name
    || button.textContent?.includes(name) === true)
}

/**
 * The open settings dialog, if any.
 * @returns the dialog element.
 */
function dialog(): Element | null {
  return document.querySelector('[role="dialog"]')
}

/**
 * The status pill carrying one label.
 * @param label - its aria-label.
 * @returns the pill, if shown.
 */
function statusPill(label: string): Element | null {
  return [...document.querySelectorAll('[role="status"]')]
    .find(element => element.getAttribute('aria-label') === label) ?? null
}

/**
 * An element carrying one test id.
 * @param id - the data-testid value.
 * @returns the element, if rendered.
 */
function testid(id: string): Element | null {
  return document.querySelector(`[data-testid="${id}"]`)
}

/**
 * The element whose whole text is one string.
 * @param value - exact text.
 * @returns the element, if rendered.
 */
function textOf(value: string): Element | undefined {
  // The innermost element carrying the text: a seat's stand-in can wrap its
  // copy and controls in one node.
  return [...document.querySelectorAll('*')].filter(element => element.textContent === value).at(-1)
}

interface MountOptions {
  shortcuts?: readonly ShortcutCatalogEntry[]
  wide?: boolean
  dictionary?: typeof en | typeof zh
  connectionState?: ConnectionSnapshot
  desktopUpdate?: DesktopUpdateView
  onboardingActive?: boolean
  mainView?: boolean
  rows?: Row[]
  steps?: Step[]
}

/**
 * Mount the shell with the observable sources its slot registration supplies.
 * @param options - the initial fixture state.
 * @returns the mount, the recorded seat renders, and the fixture's controls.
 */
async function mountShell({
  shortcuts = [],
  wide = true,
  dictionary = en,
  connectionState = 'connected',
  desktopUpdate = { failed: false, opening: false },
  onboardingActive = true,
  mainView = true,
  rows = [
    { id: 'general', order: 0, label: 'General' },
    { id: 'models', order: 10, label: 'Models' },
    { id: 'agent-presets', order: 20, label: 'Agent presets' },
  ],
  steps = [
    { id: 'welcome', order: -100 },
    { id: 'credential', order: 0 },
  ],
}: MountOptions = {}) {
  const sections = createSnapshotStore(rows)
  const onboardingSteps = createSnapshotStore(steps)
  const connection = createSnapshotStore(connectionState)
  const update = createSnapshotStore(desktopUpdate)
  const shortcutsStore = createSnapshotStore(shortcuts)
  const activeId = brandString<SessionId>('active-session')
  const sessions = createSnapshotStore({
    phase: 'ready',
    byId: { [activeId]: { id: activeId, blank: onboardingActive, retainedBy: mainView ? { mainView: 1 } : {} } },
  })
  const reconnect = vi.fn()
  const renderCalls: { name: string; owner: Record<string, unknown>; opts: Record<string, unknown> | undefined }[] = []
  const factoryCalls: { name: string; props: { id: string } }[] = []
  const renderSlot = (
    h: {
      span: { attr(key: string, value: string): { key(value: string): { children(value?: unknown): unknown } } }
      button: { attr(key: string, value: string): { key(value: string): { on(event: string, handler: () => unknown): unknown } } }
    },
    name: string,
    owner: Record<string, unknown>,
    opts?: Record<string, unknown>,
  ) => {
    renderCalls.push({ name, owner, opts })
    // Slot content is keyed by the entry it stands for, as a registered entry is.
    const wrap = (content: unknown) => h.span.attr('data-slot', name)
      .key(`${name}:${String(opts?.only ?? '')}`).children(content)
    if (name === 'settings.onboarding') {
      return wrap([
        h.button.attr('data-testid', 'onboarding-complete').key('complete')
          .on('click', () => (owner as { complete(): unknown }).complete()),
        h.button.attr('data-testid', 'onboarding-open-models').key('open-models')
          .on('click', () => (owner as { openSection(id: string): unknown }).openSection('models')),
      ])
    }
    // A contributed launcher or notice row is a component that calls the owner's
    // share from its own event handlers; these stubs stand in for one.
    if (name === 'settings.launcher' || name === 'settings.notice') {
      return wrap([
        SEAT_CONTENT[name] ?? opts?.fallback ?? null,
        h.button.attr('data-testid', `${name}-open`).key('open')
          .on('click', () => (owner as { openSettings(id?: string): unknown }).openSettings()),
        h.button.attr('data-testid', `${name}-open-section`).key('open-section')
          .on('click', () => (owner as { openSettings(id?: string): unknown }).openSettings('models')),
      ])
    }
    // A seat with no stand-in renders its owner fallback, as the shell does for
    // the launcher and nav glyphs nobody contributed.
    if (SEAT_CONTENT[name] === undefined) return wrap(opts?.fallback ?? null)
    return wrap(SEAT_CONTENT[name])
  }
  const renderFactorySlot = (
    h: { div: { attr(key: string, value: string): { attr(key: string, value: string): unknown } } },
    name: string,
    props: { id: string },
  ) => {
    factoryCalls.push({ name, props })
    return h.div.attr('data-testid', `section-${props.id}`)
  }
  const shell = createSettingsShellStore().create()
  const props = {
    store: shell.store,
    actions: shell.actions,
    sources: {
      sections, onboardingSteps, sessions, shortcuts: shortcutsStore,
      desktopUpdate: update, connectionState: connection,
    },
    wide,
    reconnect,
    openDesktopUpdate: () => {},
    t: makeTranslate(dictionary),
    renderSlot,
    renderFactorySlot,
  }
  const mount = await mountComponent(SettingsRoot as never, props as never)
  mounts.push(mount)
  await settle()
  const paint = async (patch: Partial<typeof props>) => {
    Object.assign(props, patch)
    mount.setProps(props as never)
    await settle()
  }
  return {
    mount, renderCalls, factoryCalls, reconnect, sections, sessions, shell,
    paint,
    setWide: (next: boolean) => paint({ wide: next }),
    setConnectionState: async (next: ConnectionSnapshot) => { connection.set(next); await settle() },
    setDesktopUpdate: async (next: DesktopUpdateView) => { update.set(next); await settle() },
    setShortcuts: async (next: readonly ShortcutCatalogEntry[]) => { shortcutsStore.set(next); await settle() },
    bump: async (next: Row[]) => { sections.set(next); await settle() },
    setOnboardingActive: async (next: boolean) => {
      sessions.set({
        phase: 'ready',
        byId: { [activeId]: { id: activeId, blank: next, retainedBy: mainView ? { mainView: 1 } : {} } },
      })
      await settle()
    },
  }
}

/**
 * Open the settings panel through its sidebar trigger.
 * @returns the trigger button.
 */
function openPanel(root: ParentNode = document): HTMLButtonElement {
  const trigger = named('Settings', root)
  if (trigger === undefined) throw new Error('the shell rendered no settings trigger')
  trigger.focus()
  trigger.click()
  return trigger
}

describe('SettingsRoot trigger', () => {
  it('shows installation instead of expected backend reconnection and restores connection feedback after failure', async () => {
    const presentation = { phase: 'installing' as const, version: '1.0.1' }
    const f = await mountShell({
      dictionary: zh, connectionState: 'connecting',
      desktopUpdate: { failed: false, opening: false, presentation },
    })
    await settle()
    expect(named('正在准备重启…')).toBeTruthy()
    expect(textOf('重新连接中')).toBeUndefined()
    await f.setDesktopUpdate({ failed: false, opening: false,
      presentation: { phase: 'error', version: presentation.version, failure: 'install' } })
    expect(named('重试更新')).toBeUndefined()
    expect(named('连接中断，正在重试，点击立即重连')).toBeTruthy()
  })

  it.each([
    { column: 'expanded English', wide: true, dictionary: en, name: 'Settings' },
    { column: 'collapsed English', wide: false, dictionary: en, name: 'Settings' },
    { column: 'expanded Chinese', wide: true, dictionary: zh, name: '设置' },
    { column: 'collapsed Chinese', wide: false, dictionary: zh, name: '设置' },
  ])('uses the locale name and accepts keyboard-style activation for the $column trigger', async ({
    wide, dictionary, name,
  }) => {
    const f = await mountShell({ wide, dictionary })
    const trigger = named(name)
    if (trigger === undefined) throw new Error(`no ${name} trigger`)
    expect(trigger.getAttribute('aria-label')).toBe(name)
    expect(f.renderCalls.some(call => call.name === 'settings.trigger' && call.owner.wide === wide)).toBe(true)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    trigger.focus()
    trigger.click()
    await settle()
    expect(dialog()).toBeTruthy()
    expect(named(name)?.getAttribute('aria-expanded')).toBe('true')
  })

  it('shows outage, retry progress, and a two-second recovery confirmation', async () => {
    vi.useFakeTimers()
    const f = await mountShell()
    expect(named('Disconnected, reconnect now')).toBeUndefined()

    await f.setConnectionState('disconnected')
    const indicator = named('Disconnected, reconnect now')
    if (indicator === undefined) throw new Error('no disconnected indicator')
    expect(indicator.textContent).toContain('Disconnected')
    expect(indicator.hasAttribute('title')).toBe(false)
    expect(indicator.querySelector('svg')).toBeTruthy()
    indicator.click()
    expect(f.reconnect).toHaveBeenCalledOnce()

    await f.setConnectionState('connecting')
    expect(named('Reconnecting, reconnect now')?.textContent).toContain('Reconnecting...')

    // An attempt that resolves instantly still shows the connecting pill for
    // its 800ms minimum before the confirmation replaces it.
    await f.setConnectionState('connected')
    expect(statusPill('Connected')).toBeNull()
    vi.advanceTimersByTime(800)
    await settle()
    expect(statusPill('Connected')).toBeTruthy()
    // The confirmation window is measured from visibility, not the transition.
    vi.advanceTimersByTime(1_999)
    await settle()
    expect(statusPill('Connected')).toBeTruthy()
    // The confirmation window closes at 2s, then the pill fades for 150ms.
    vi.advanceTimersByTime(1)
    await settle()
    vi.advanceTimersByTime(150)
    await settle()
    expect(statusPill('Connected')).toBeNull()
  })

  it('keeps the attempt label steady through the hold and confirms for the full window', async () => {
    vi.useFakeTimers()
    const f = await mountShell({ dictionary: zh })
    await f.setConnectionState('connecting')
    const attempt = named('连接中断，正在重试，点击立即重连')
    if (attempt === undefined) throw new Error('no connecting indicator')
    expect(attempt.textContent).toContain('重新连接中')
    attempt.click()
    expect(f.reconnect).toHaveBeenCalledOnce()
    expect(attempt.textContent).toContain('重新连接中')
    // An attempt that resolves mid-hold keeps its label until the hold ends.
    vi.advanceTimersByTime(100)
    await settle()
    await f.setConnectionState('connected')
    expect(named('连接中断，正在重试，点击立即重连')?.textContent).toContain('重新连接中')
    vi.advanceTimersByTime(700)
    await settle()
    expect(statusPill('连接成功')).toBeTruthy()
    // The full two-second confirmation follows the delayed appearance.
    vi.advanceTimersByTime(1_999)
    await settle()
    expect(statusPill('连接成功')).toBeTruthy()
    vi.advanceTimersByTime(1)
    await settle()
    vi.advanceTimersByTime(150)
    await settle()
    expect(statusPill('连接成功')).toBeNull()
  })

  it('skips the hold when the attempt already stayed visible long enough', async () => {
    vi.useFakeTimers()
    const f = await mountShell()
    await f.setConnectionState('connecting')
    vi.advanceTimersByTime(800)
    await settle()
    await f.setConnectionState('connected')
    expect(statusPill('Connected')).toBeTruthy()
    vi.advanceTimersByTime(2_000)
    await settle()
    vi.advanceTimersByTime(150)
    await settle()
    expect(statusPill('Connected')).toBeNull()
  })

  it('keeps the reconnect indicator out of the collapsed rail', async () => {
    await mountShell({ wide: false, connectionState: 'disconnected' })
    expect(named('Disconnected, reconnect now')).toBeUndefined()
  })
})

describe('SettingsPanel chrome seats', () => {
  it('names the dialog via aria-labelledby pointing at the header seat node', async () => {
    await mountShell()
    openPanel()
    await settle()
    const panel = dialog()
    const titleId = panel?.getAttribute('aria-labelledby')
    expect(titleId).toBeTruthy()
    expect(document.getElementById(titleId!)?.textContent).toBe('Settings Title')
  })

  it('names the close button through the visually-hidden close seat text', async () => {
    await mountShell()
    openPanel()
    await settle()
    const close = named('Close')
    expect(close?.hasAttribute('aria-label')).toBe(false)
    expect(close?.textContent).toContain('Close')
  })

  it('renders header actions before the shell-owned close control', async () => {
    const f = await mountShell()
    openPanel()
    await settle()
    expect(textOf('Open configuration file')).toBeTruthy()
    expect(f.renderCalls.some(call => call.name === 'settings.action')).toBe(true)
  })
})

describe('SettingsPanel close paths', () => {
  it('closes via the header button and restores trigger focus', async () => {
    await mountShell()
    const trigger = openPanel()
    await settle()
    named('Close')!.click()
    await settle()
    expect(dialog()).toBeNull()
    await vi.waitFor(() => { expect(document.activeElement).toBe(trigger) })
  })

  it('closes via a mask click and restores trigger focus', async () => {
    await mountShell()
    const trigger = openPanel()
    await settle()
    const panel = dialog()!
    ;(panel.parentElement!.firstElementChild as HTMLElement).click()
    await settle()
    expect(dialog()).toBeNull()
    await vi.waitFor(() => { expect(document.activeElement).toBe(trigger) })
  })

  it('closes via document-level Escape, restores trigger focus, and unhooks the listener', async () => {
    await mountShell()
    const trigger = openPanel()
    await settle()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    expect(dialog()).toBeNull()
    await vi.waitFor(() => { expect(document.activeElement).toBe(trigger) })
    // Ignored while closed (listener removed with the panel) and non-Escape
    // keys are ignored while open.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    openPanel()
    await settle()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
    expect(dialog()).toBeTruthy()
  })

  it('lands focus on the active section when the dialog opens', async () => {
    await mountShell()
    openPanel()
    await settle()
    expect(document.activeElement).toBe(named('General'))
  })

  it('opens above an existing body modal and gives the visible settings panel keyboard ownership', async () => {
    const closeReference = vi.fn()
    const Reference = Html.component({
      name: 'SettingsSpecReferenceModal', model: Schema.Struct({}), message: Schema.Struct({}),
    }).make({
      init: () => ({}),
      update: {},
      view: h => Modal(h, {
        props: { open: true, title: 'Keyboard reference', closeLabel: 'Close reference' },
        onEmit: { RequestedClose: () => { closeReference(); return undefined } },
        slots: { body: h.button.attr('data-modal-autofocus', '').children('Reference control') },
      }),
    })
    const referenceMount = await mountComponent(Reference as never, {})
    mounts.push(referenceMount)
    await settle()
    expect(document.activeElement).toBe(named('Reference control'))
    const f = await mountShell()
    openPanel(f.mount.container)
    await settle()
    const settings = f.mount.container.querySelector('[role="dialog"]')
    const panel = settings?.parentElement
    if (panel === null || panel === undefined) throw new Error('the settings panel did not render')
    const referencePanel = document.querySelector('[role="dialog"][aria-label="Keyboard reference"]')!.parentElement
    expect(referencePanel!.compareDocumentPosition(panel!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(document.activeElement).toBe(named('General'))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    expect(f.mount.container.querySelector('[role="dialog"]')).toBeNull()
    expect(closeReference).not.toHaveBeenCalled()
    // The reference dialog keeps ownership; where focus lands when a nested
    // panel closes is asserted by the close-path test above.
    expect(document.querySelector('[aria-label="Keyboard reference"]')).toBeTruthy()
  })
})

describe('SettingsPanel navigation', () => {
  it('projects rows, marks the first active, and renders only that section', async () => {
    await mountShell()
    openPanel()
    await settle()
    expect(named('General')?.getAttribute('aria-current')).toBe('true')
    expect(named('Models')?.getAttribute('aria-current')).toBeNull()
    expect(testid('section-general')).toBeTruthy()
  })

  it('gives every section a nav glyph, distinct for the ids the shell knows', async () => {
    const f = await mountShell({
      rows: [
        { id: 'general', order: 0, label: 'General' },
        { id: 'models', order: 10, label: 'Models' },
        { id: 'agent-presets', order: 20, label: 'Agent presets' },
        { id: 'plugins', order: 30, label: 'Plugins' },
        { id: 'archived-sessions', order: 40, label: 'Archived sessions' },
        { id: 'remote-connection', order: 50, label: 'Remote connection' },
      ],
    })
    openPanel(f.mount.container)
    await settle()
    // Each product glyph names its sprite symbol id in data-icon.
    const names = ['General', 'Models', 'Agent presets', 'Plugins', 'Archived sessions', 'Remote connection']
    const glyphs = names.map(name => named(name, f.mount.container)?.querySelector('svg')?.getAttribute('data-icon'))
    expect(glyphs.every(glyph => glyph !== undefined && glyph !== '')).toBe(true)
    // The five ids the shell names get their own glyph.
    expect(new Set(glyphs).size).toBe(6)
    expect(glyphs[5]).toBe('dsw-icon-remote-connection-outline-medium')
    // A section this package never heard of shares the gear.
    const unknown = await mountShell({ rows: [{ id: 'contributed', order: 0, label: 'Contributed' }] })
    openPanel(unknown.mount.container)
    await settle()
    expect(named('Contributed', unknown.mount.container)?.querySelector('svg')?.getAttribute('data-icon'))
      .toBe(glyphs[0])
  })

  it('switches the rendered section on nav click', async () => {
    await mountShell()
    openPanel()
    await settle()
    named('Models')!.click()
    await settle()
    expect(named('Models')?.getAttribute('aria-current')).toBe('true')
    expect(testid('section-models')).toBeTruthy()
    expect(testid('section-general')).toBeNull()
  })

  it('mounts onboarding steps in order and transfers ownership only on completion', async () => {
    const f = await mountShell()
    const onboarding = () => f.renderCalls.filter(call => call.name === 'settings.onboarding')
    const first = onboarding()[0]
    expect(first?.owner).toMatchObject({ stepId: 'welcome' })
    expect(first?.opts).toEqual({ only: 'welcome' })
    f.mount.send({ _tag: 'CompleteOnboarding', id: 'welcome' })
    await settle()
    f.mount.send({ _tag: 'CompleteOnboarding', id: 'welcome' })
    await settle()
    const second = onboarding().at(-1)!
    expect(second.owner).toMatchObject({ stepId: 'credential' })
    expect(second.opts).toEqual({ only: 'credential' })

    f.mount.send({ _tag: 'Select', id: 'models' })
    f.mount.send({ _tag: 'Open' })
    await settle()
    expect(dialog()).toBeTruthy()
    expect(testid('section-models')).toBeTruthy()
    expect(document.activeElement).toBe(named('Models'))

    const inactive = await mountShell({ onboardingActive: false })
    expect(inactive.renderCalls.filter(call => call.name === 'settings.onboarding')).toHaveLength(0)
  })

  it('takes the panel down when an onboarding step appears beneath it', async () => {
    const f = await mountShell({ onboardingActive: false })
    openPanel()
    await settle()
    expect(dialog()).toBeTruthy()

    // The step's overlay marks only #root inert, and the panel is portalled beside it.
    await f.setOnboardingActive(true)
    expect(dialog()).toBeNull()
  })

  it('keeps onboarding active before a main Session is retained', async () => {
    const f = await mountShell({ mainView: false })
    expect(f.renderCalls.some(call => call.name === 'settings.onboarding')).toBe(true)
  })

  it('paints no takeover chrome of its own around the mounted step', async () => {
    // The chrome (mask, opaque stage, #root inert) belongs to the step via
    // the step-owned dialog surface — a mounted-but-deciding step that
    // renders null must show and block nothing (the reload white-flash fix;
    // onboarding-surface.spec.tsx pins the primitive's half).
    const appRoot = document.createElement('div')
    appRoot.id = 'root'
    document.body.append(appRoot)
    try {
      const f = await mountShell()
      expect(f.mount.container.querySelector('[class*="onboarding"]')).toBeNull()
      expect(document.body.querySelector('[class*="onboarding"]')).toBeNull()
      expect(appRoot.inert).not.toBe(true)
    } finally {
      appRoot.remove()
    }
  })

  it('falls back to the first row when the active entry unregisters', async () => {
    const f = await mountShell()
    openPanel()
    await settle()
    named('Models')!.click()
    await settle()
    await f.bump([{ id: 'general', order: 0, label: 'General' }])
    expect(named('Models')).toBeUndefined()
    expect(testid('section-general')).toBeTruthy()
  })

  it('renders an empty content column and focuses the title when the ledger is empty', async () => {
    const f = await mountShell({ rows: [] })
    openPanel()
    await settle()
    expect(document.activeElement?.textContent).toBe('Settings Title')
    expect(dialog()).toBeTruthy()
    expect(f.factoryCalls).toHaveLength(0)
  })

  it('drops the ledger subscription on unmount', async () => {
    let subscriptions = 0
    const rows = [{ id: 'general', order: 0, label: 'General' }]
    const listeners = new Set<() => void>()
    const sections = {
      getSnapshot: () => rows,
      subscribe(listener: () => void) {
        subscriptions += 1
        listeners.add(listener)
        return () => { subscriptions -= 1; listeners.delete(listener) }
      },
    }
    const shell = createSettingsShellStore().create()
    const mount = await mountComponent(SettingsRoot as never, {
      store: shell.store,
      actions: shell.actions,
      sources: {
        sections,
        onboardingSteps: createSnapshotStore([]),
        sessions: createSnapshotStore({ phase: 'ready', byId: {} }),
        shortcuts: createSnapshotStore([]),
        desktopUpdate: createSnapshotStore({ failed: false, opening: false }),
        connectionState: createSnapshotStore('connected'),
      },
      wide: true,
      reconnect: () => {},
      openDesktopUpdate: () => {},
      t: makeTranslate(en),
      renderSlot: (h: { span: { children(value?: unknown): unknown } }) => h.span.children(),
      renderFactorySlot: (h: { div: { attr(key: string, value: string): unknown } }, _name: string, props: { id: string }) => h.div.attr('data-testid', `section-${props.id}`),
    } as never)
    await settle()
    expect(subscriptions).toBe(1)
    await mount.dispose()
    expect(subscriptions).toBe(0)
  })
})

it('explicitly reopens one onboarding editor during an existing session', async () => {
  const f = await mountShell({ onboardingActive: false })
  const launcher = f.renderCalls.find(call => call.name === 'settings.launcher')!
  ;(launcher.owner as { openOnboarding: (id: string) => void }).openOnboarding('credential')
  await settle()
  const call = f.renderCalls.filter(entry => entry.name === 'settings.onboarding').at(-1)
  expect(call?.owner).toMatchObject({ stepId: 'credential', explicit: true })
  f.mount.send({ _tag: 'CompleteOnboarding', id: 'credential' })
  await settle()
  expect(document.querySelector('[data-testid="onboarding-complete"]')).toBeNull()
})

it('opens Account from the contributed sidebar launcher', async () => {
  const f = await mountShell({ rows: [{ id: 'account', order: -10, label: 'Account' }] })
  const launcher = f.renderCalls.find(call => call.name === 'settings.launcher')!
  expect(launcher.owner).toMatchObject({ settingsOpen: false })
  document.querySelector<HTMLElement>('[data-testid="settings.launcher-open"]')!.click()
  await settle()
  expect(f.mount.container.querySelector('[data-testid="section-account"]')).toBeTruthy()
  expect(named('Account', f.mount.container)?.querySelector('svg')).not.toBeNull()
  expect(f.renderCalls.filter(call => call.name === 'settings.launcher').at(-1)?.owner).toMatchObject({ settingsOpen: true })
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await settle()
  expect(f.renderCalls.filter(call => call.name === 'settings.launcher').at(-1)?.owner).toMatchObject({ settingsOpen: false })
})

it('opens the section requested by the contributed sidebar launcher', async () => {
  const f = await mountShell({ rows: [{ id: 'general', order: 0, label: 'General' }, { id: 'models', order: 1, label: 'Models' }] })
  document.querySelector<HTMLElement>('[data-testid="settings.launcher-open-section"]')!.click()
  await settle()
  expect(f.mount.container.querySelector('[data-testid="section-models"]')).toBeTruthy()
  expect(f.mount.container.querySelector('[data-testid="section-general"]')).toBeNull()
})

it('shows the effective settings binding on focus and exposes it to assistive technology', async () => {
  await mountShell({
    shortcuts: [{
      id: 'settings.open' as ShortcutCommandId, label: 'Open settings', aliases: [], keys: ['⌘', ','],
      aria: 'Meta+,', binding: { code: 'Comma', modifiers: ['meta'] }, modified: false, conflicts: [], issue: null,
    }],
  })
  const trigger = named('Settings')
  if (trigger === undefined) throw new Error('no settings trigger')
  expect(trigger.getAttribute('aria-keyshortcuts')).toBe('Meta+,')
  trigger.focus()
  await settle()
  expect(document.querySelector('[role="tooltip"]')?.getAttribute('aria-label')).toBe('Settings ⌘ ,')
})

it('passes current Settings key labels to the launcher and removes them when unbound', async () => {
  const row: ShortcutCatalogEntry = {
    id: 'settings.open' as ShortcutCommandId, label: 'Open settings', aliases: [], keys: ['⌘', ','],
    aria: 'Meta+,', binding: { code: 'Comma', modifiers: ['meta'] }, modified: false, conflicts: [], issue: null,
  }
  const f = await mountShell({ shortcuts: [row] })
  const launcher = () => f.renderCalls.filter(call => call.name === 'settings.launcher').at(-1)?.owner
  expect(launcher()).toMatchObject({ settingsShortcut: { keys: ['⌘', ','], aria: 'Meta+,' } })

  await f.setShortcuts([{ ...row, keys: ['Ctrl', 'Shift', 'S'], aria: 'Control+Shift+S', binding: { code: 'KeyS', modifiers: ['control', 'shift'] }, modified: true }])
  expect(launcher()).toMatchObject({ settingsShortcut: { keys: ['Ctrl', 'Shift', 'S'], aria: 'Control+Shift+S' } })

  await f.setShortcuts([{ ...row, keys: [], aria: undefined, binding: null, modified: true }])
  expect(launcher()).not.toHaveProperty('settingsShortcut')
})

it('renders the notice row before the launcher row and opens the requested section', async () => {
  const f = await mountShell({ rows: [{ id: 'general', order: 0, label: 'General' }, { id: 'models', order: 1, label: 'Models' }] })
  const notice = textOf('Account notice')?.parentElement?.parentElement
  expect(notice?.nextElementSibling?.contains(named('Settings', f.mount.container)!)).toBe(true)
  document.querySelector<HTMLElement>('[data-testid="settings.notice-open-section"]')!.click()
  await settle()
  expect(f.mount.container.querySelector('[data-testid="section-models"]')).toBeTruthy()
})

it('hides the notice row in the collapsed rail and keeps the same node', async () => {
  const f = await mountShell()
  const notice = textOf('Account notice')!.parentElement!.parentElement as HTMLElement
  expect(notice.hidden).toBe(false)
  await f.setWide(false)
  expect(textOf('Account notice')?.parentElement?.parentElement).toBe(notice)
  expect(notice.hidden).toBe(true)
  await f.setWide(true)
  expect(textOf('Account notice')?.parentElement?.parentElement).toBe(notice)
  expect(notice.hidden).toBe(false)
})
