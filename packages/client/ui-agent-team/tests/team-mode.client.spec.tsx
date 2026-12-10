// @vitest-environment jsdom
/** The model menu's Agent Teams summary and its settings pane. */
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { TeamModePane, TeamModeToggle, type TeamModePaneProps, type TeamModeToggleProps } from '../src/client/TeamModeToggle.ts'
import { de, en, es, fr, ja, pt, ru, zh } from '../src/client/locales.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

afterEach(() => { document.body.replaceChildren() })

type TestProps = TeamModePaneProps & TeamModeToggleProps

function props(enabled: boolean | undefined, selectTeamMode = vi.fn(async () => null as string | null), child?: 'addressed' | 'listed', requestedModel: boolean | 'loading' = false): TestProps {
  const mode = createSnapshotStore(enabled === undefined ? undefined : { enabled, tasks: [] })
  const modelSelection = createSnapshotStore(requestedModel === 'loading' ? undefined : {
    lastUsed: requestedModel ? { provider: 'mock', model: 'mock' } : null,
    next: { provider: 'mock', model: 'mock' },
  })
  return {
    sessionId: brandString<SessionId>('root'),
    sources: {
      session: createSnapshotStore({ subagent: child === 'addressed' ? {} : null }),
      sessions: createSnapshotStore({ byId: child === 'listed' ? { root: { origin: 'subagent' } } : {} }),
    },
    keyedSources: { projection: (key: string) => key === 'modelSelection' ? modelSelection : mode },
    locked: false, openPane: vi.fn(), dismiss: vi.fn(), reportFailure: vi.fn(),
    selectTeamMode, requestDisableConfirmation: vi.fn(),
    t: makeTranslate(zh),
  } as unknown as TestProps
}

function mountToggle(input: TestProps, overrides: Partial<TestProps> = {}) {
  return mountComponent(TeamModeToggle as never, { ...input, ...overrides } as never)
}

function mountPane(input: TestProps, overrides: Partial<TestProps> = {}) {
  return mountComponent(TeamModePane as never, { ...input, ...overrides } as never)
}

function summary(container: ParentNode): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>('[role="menuitem"]')
}

function switchButton(container: ParentNode): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>('button[role="switch"]')
}

it.each(Object.entries({ zh, en, ja, es, fr, de, ru, pt }).flatMap(([locale, dictionary]) =>
  [false, true].map(enabled => ({ locale, dictionary, enabled })),
))('opens Team settings from the $locale summary without changing mode (enabled: $enabled)', async ({ locale, dictionary, enabled }) => {
  const input = props(enabled)
  const mount = await mountToggle(input, { t: makeTranslate(dictionary) })
  const entry = summary(mount.container)!
  expect(entry.textContent).toBe(dictionary['command.title'] + dictionary[enabled ? 'mode.on' : 'mode.off'])
  if (locale === 'zh') expect(entry.textContent).toBe(`智能体团队协作${enabled ? '开启' : '关闭'}`)
  expect(entry.getAttribute('data-model-menu-pane')).toBe('agent-team')
  expect(mount.container.querySelector('button[role="switch"]')).toBeNull()
  expect(mount.container.textContent).not.toContain(dictionary['mode.description'])
  entry.click()
  await settle()
  expect(input.openPane).toHaveBeenCalledExactlyOnceWith({ key: 'agent-team', title: dictionary['command.title'] })
  expect(input.selectTeamMode).not.toHaveBeenCalled()
  expect(input.requestDisableConfirmation).not.toHaveBeenCalled()
  expect(input.dismiss).not.toHaveBeenCalled()
  await mount.dispose()
})

it('keeps summary state projection-owned and blocks navigation while locked', async () => {
  const input = props(false)
  const mount = await mountToggle(input)
  expect(mount.container.textContent).toContain('关闭')
  const lockedInput = props(true)
  mount.setProps({ ...lockedInput, locked: true } as never)
  await settle()
  expect(mount.container.textContent).toContain('开启')
  const entry = summary(mount.container)!
  expect(entry.hasAttribute('disabled')).toBe(true)
  entry.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await settle()
  expect(lockedInput.openPane).not.toHaveBeenCalled()
  await mount.dispose()
})

it('allows reading settings from the summary while model history loads', async () => {
  const input = props(false, undefined, undefined, 'loading')
  const mount = await mountToggle(input)
  summary(mount.container)!.click()
  await settle()
  expect(input.openPane).toHaveBeenCalledOnce()
  expect(input.selectTeamMode).not.toHaveBeenCalled()
  await mount.dispose()
})

it.each([false, true])('blocks repeated writes while waiting for persisted mode (enabled: %s)', async (enabled) => {
  const pending = Promise.withResolvers<string | null>()
  onTestFinished(async () => { pending.resolve(null) })
  const select = vi.fn(() => pending.promise)
  const view = await mountPane(props(enabled, select))
  const toggle = switchButton(view.container)!
  toggle.focus()
  toggle.click()
  await settle()
  expect(select).toHaveBeenCalledExactlyOnceWith(!enabled)
  expect(switchButton(view.container)!.getAttribute('aria-checked')).toBe(String(enabled))
  expect(switchButton(view.container)!.hasAttribute('disabled')).toBe(true)
  switchButton(view.container)!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  switchButton(view.container)!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await settle()
  expect(select).toHaveBeenCalledTimes(1)
  pending.resolve(null)
  await vi.waitFor(() => { expect(switchButton(view.container)!.hasAttribute('disabled')).toBe(false) })
  expect(switchButton(view.container)!.getAttribute('aria-checked')).toBe(String(enabled))
  view.setProps(props(!enabled, select) as never)
  await settle()
  expect(switchButton(view.container)!.getAttribute('aria-checked')).toBe(String(!enabled))
  await view.dispose()
})

it.each(['returned', 'error', 'string'])('reports rejected mode writes through the menu host (%s)', async (failure) => {
  const input = props(false, vi.fn(async () => {
    if (failure === 'error') throw new Error('offline')
    if (failure === 'string') throw 'offline'
    return 'offline'
  }))
  const mount = await mountPane(input)
  const toggle = switchButton(mount.container)!
  toggle.focus()
  toggle.click()
  await vi.waitFor(() => { expect(input.reportFailure).toHaveBeenCalledWith(expect.stringContaining('offline')) })
  expect(switchButton(mount.container)!.getAttribute('aria-checked')).toBe('false')
  expect(switchButton(mount.container)!.hasAttribute('disabled')).toBe(false)
  await mount.dispose()
})

it.each(Object.entries({ zh, en, ja, es, fr, de, ru, pt }).flatMap(([locale, dictionary]) =>
  [false, true].map(locked => ({ locale, dictionary, locked })),
))('shows the full $locale explanation in the settings pane (locked: $locked)', async ({ dictionary, locked }) => {
  const input = props(false)
  const mount = await mountPane(input, { locked, t: makeTranslate(dictionary) })
  const description = [...mount.container.querySelectorAll('p')].find(node => node.textContent === dictionary['mode.description'])!
  expect(description.tagName).toBe('P')
  expect(mount.container.querySelector('[role="tooltip"]')).toBeNull()
  expect(mount.container.querySelector('button:not([role="switch"])')).toBeNull()
  const toggle = switchButton(mount.container)!
  expect(toggle.getAttribute('aria-label')).toBe(dictionary['mode.label'])
  expect(toggle.getAttribute('aria-describedby')).toBe(description.id)
  expect(document.activeElement === toggle).toBe(!locked)
  expect(toggle.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(toggle.hasAttribute('disabled')).toBe(locked)
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect(input.selectTeamMode).not.toHaveBeenCalled()
  await mount.dispose()
})

it('dismisses the menu before requesting disable confirmation after a recorded model request', async () => {
  const input = props(true, undefined, undefined, true)
  const dismiss = vi.fn(), requestDisableConfirmation = vi.fn()
  const mount = await mountPane({ ...input, dismiss, requestDisableConfirmation })
  switchButton(mount.container)!.click()
  await settle()
  expect(dismiss).toHaveBeenCalledOnce()
  expect(dismiss.mock.invocationCallOrder[0]!).toBeLessThan(requestDisableConfirmation.mock.invocationCallOrder[0]!)
  expect(requestDisableConfirmation).toHaveBeenCalledOnce()
  expect(input.selectTeamMode).not.toHaveBeenCalled()
  expect(switchButton(mount.container)!.getAttribute('aria-checked')).toBe('true')
  await mount.dispose()
})

it.each([false, true])('enables directly regardless of model history (requested: %s)', async (requested) => {
  const input = props(false, undefined, undefined, requested)
  const mount = await mountPane(input)
  switchButton(mount.container)!.click()
  await vi.waitFor(() => { expect(input.selectTeamMode).toHaveBeenCalledWith(true) })
  expect(input.requestDisableConfirmation).not.toHaveBeenCalled()
  expect(input.dismiss).not.toHaveBeenCalled()
  await mount.dispose()
})

it('disables directly when a model is selected but no request has been recorded', async () => {
  const input = props(true)
  const mount = await mountPane(input)
  switchButton(mount.container)!.click()
  await vi.waitFor(() => { expect(input.selectTeamMode).toHaveBeenCalledWith(false) })
  expect(input.requestDisableConfirmation).not.toHaveBeenCalled()
  expect(input.dismiss).not.toHaveBeenCalled()
  await mount.dispose()
})

it('waits for model history before allowing the settings switch to change', async () => {
  const input = props(true, undefined, undefined, 'loading')
  const mount = await mountPane(input)
  expect(switchButton(mount.container)!.hasAttribute('disabled')).toBe(true)
  switchButton(mount.container)!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await settle()
  expect(input.selectTeamMode).not.toHaveBeenCalled()
  expect(input.requestDisableConfirmation).not.toHaveBeenCalled()
  await mount.dispose()
})

it.each([
  { name: 'summary', mountView: mountToggle },
  { name: 'settings pane', mountView: mountPane },
])('hides the $name until the Team projection is available', async ({ mountView }) => {
  const mount = await mountView(props(undefined))
  expect(mount.container.textContent).toBe('')
  expect(summary(mount.container)).toBeNull()
  expect(switchButton(mount.container)).toBeNull()
  await mount.dispose()
})

it.each([
  { name: 'summary', mountView: mountToggle },
  { name: 'settings pane', mountView: mountPane },
].flatMap(entry => (['addressed', 'listed'] as const).map(child => ({ ...entry, child }))))(
  'hides the $name on a $child child Session', async ({ mountView, child }) => {
    const input = props(false, undefined, child)
    const projection = vi.fn((): never => { throw new Error('Child must not read Team mode') })
    const sources = { ...input.sources }
    const mount = await mountView(
      { ...input, keyedSources: { projection } } as unknown as TestProps,
      { keyedSources: { projection } } as never,
    )
    expect(mount.container.textContent).toBe('')
    expect(projection).not.toHaveBeenCalled()
    expect(input.selectTeamMode).not.toHaveBeenCalled()
    expect(input.openPane).not.toHaveBeenCalled()
    await mount.dispose()
    void sources
  },
)
