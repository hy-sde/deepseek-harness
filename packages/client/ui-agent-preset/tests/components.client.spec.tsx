// @vitest-environment jsdom
/**
 * The two conversation-adjacent surfaces: the new-session chip naming the
 * next session's preset, and the session header's read-only label. The split
 * is the host's rule — a session's history is produced under its preset's
 * tools, so the choice is only ever offered before one starts.
 *
 * Both mount through `mountComponent` and assert on the rendered DOM.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { AgentPresetLabel } from '../src/client/AgentPresetLabel.ts'
import type { AgentPresetLabelProps } from '../src/client/AgentPresetLabel.ts'
import { AgentPresetSeat } from '../src/client/AgentPresetSeat.ts'
import type { AgentPresetSeatProps } from '../src/client/AgentPresetSeat.ts'
import type { AgentPresetSettingsState } from '../src/client/settings-store.ts'
import type { AgentPresetSeatState } from '../src/client/seat-store.ts'
import { en } from '../src/client/locales.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const ROSTER_READY: AgentPresetSettingsState = {
  status: 'ready',
  error: null,
  options: [{ id: 'standard' }, { id: 'mine' }],
}

const SEAT_READY: AgentPresetSeatState = {
  current: 'standard',
  options: [
    { id: 'standard' },
    { id: 'mine' },
  ],
  busy: false,
  error: null,
  introduce: false,
}

/** The runtime's own `{name}` substitution, so a test reads the shown text. */
function translate(key: keyof typeof en, params?: Record<string, unknown>): string {
  const template = en[key]
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (match, name: string) => name in params ? String(params[name]) : match)
}

/** Let the renderer flush a store write, a press, or a settled promise. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 4; turn++) await settle()
}

/** The mounted root's single button, or null when the surface rendered none. */
function rootButton(mount: ComponentMount): HTMLButtonElement | null {
  return mount.container.querySelector<HTMLButtonElement>('button')
}

function menuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

/** Press the menu row whose text starts with the given copy. */
async function choose(prefix: string): Promise<void> {
  const item = menuItems().find(candidate => (candidate.textContent ?? '').startsWith(prefix))
  if (item === undefined) throw new Error(`no menu item reading ${prefix}`)
  item.click()
  await flush()
}

async function renderSeat(
  state: Partial<AgentPresetSeatState> = {},
  select: () => Promise<string | undefined> = () => Promise.resolve(undefined),
  session?: { id: string; retainedByMain: boolean },
  enabled = true,
) {
  const store = createSnapshotStore<AgentPresetSeatState>({ ...SEAT_READY, ...state })
  const developerTools = createSnapshotStore(enabled)
  let sessionById: Record<string, { retainedBy: { mainView: number } }> = {}
  if (session !== undefined) {
    const mainView = session.retainedByMain ? 1 : 0
    sessionById = { [session.id]: { retainedBy: { mainView } } }
  }
  const sessions = createSnapshotStore({ byId: sessionById })
  const actions = {
    load: vi.fn(() => Promise.resolve()), select: vi.fn(select), introduced: vi.fn(),
    dismissRefusal: vi.fn((error: AgentPresetSeatState['error']) => {
      if (store.getSnapshot().error === error && error !== null && typeof error === 'object') {
        store.set({ ...store.getSnapshot(), error: error.reason })
      }
    }),
  }
  const props = {
    ...actions,
    sessionId: session === undefined ? undefined : brandString<SessionId>(session.id),
    sources: { agentPresetSeat: store, developerTools, sessions },
    t: translate,
  } as AgentPresetSeatProps
  const mount = await mountComponent(AgentPresetSeat as never, props as never)
  mounts.push(mount)
  await flush()
  return { ...actions, developerTools, mount, store }
}

async function renderLabel(
  summary: { blank: boolean; projectionValues?: { agentPreset?: string | null } } | undefined,
  roster: Partial<AgentPresetSettingsState> = {},
) {
  // The chip and the label read the same roster, metadata included.
  const store = createSnapshotStore<AgentPresetSettingsState>({
    ...ROSTER_READY, options: SEAT_READY.options, ...roster,
  })
  const sessions = createSnapshotStore({ byId: summary === undefined ? {} : { s1: summary } })
  const load = vi.fn(() => Promise.resolve())
  const mount = await mountComponent(AgentPresetLabel as never, {
    load,
    sessionId: 's1',
    sources: { sessions, agentPresets: store },
    t: (key: keyof typeof en) => en[key],
  } as AgentPresetLabelProps as never)
  mounts.push(mount)
  await flush()
  return { load, mount }
}

describe('the new-session chip', () => {
  it.each([false, true])('offers Standard, Creator and custom presets with Developer tools %s', async (enabled) => {
    const actions = await renderSeat({ options: [
      { id: 'standard' }, { id: 'ptc' }, { id: 'minimal' }, { id: 'cordis' }, { id: 'mine' },
    ] }, undefined, undefined, enabled)

    rootButton(actions.mount)!.click()
    await flush()
    expect(menuItems()).toHaveLength(enabled ? 5 : 3)
    expect(menuItems().some(item => (item.textContent ?? '').startsWith('Standard mode'))).toBe(true)
    expect(menuItems().some(item => (item.textContent ?? '').startsWith('mine'))).toBe(true)
    expect(menuItems().some(item => (item.textContent ?? '').startsWith('PTC mode'))).toBe(enabled)
    expect(menuItems().some(item => (item.textContent ?? '').startsWith('Minimal mode'))).toBe(enabled)
    await choose('Creator mode')
    expect(actions.select).toHaveBeenCalledWith('cordis')
  })

  it('keeps a named custom preset that overrides a development preset id', async () => {
    const actions = await renderSeat({ options: [{ id: 'ptc', name: 'My workflow' }] }, undefined, undefined, false)
    rootButton(actions.mount)!.click()
    await flush()
    expect(menuItems().some(item => (item.textContent ?? '').startsWith('My workflow'))).toBe(true)
  })

  it('keeps the current mode visible without opening a picker when all options are hidden', async () => {
    const actions = await renderSeat({ current: 'minimal', options: [{ id: 'ptc' }, { id: 'minimal' }] }, undefined, undefined, false)
    const trigger = rootButton(actions.mount)!
    expect(trigger.textContent).toBe(en.presetMinimalName)
    expect(trigger.disabled).toBe(true)
    trigger.click()
    await flush()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(menuItems()).toHaveLength(0)
    expect(actions.select).not.toHaveBeenCalled()
  })

  it('closes the picker and disables the chip when its last visible option disappears', async () => {
    const options = [{ id: 'minimal' }, { id: 'mine' }]
    const actions = await renderSeat({ current: 'minimal', options }, undefined, undefined, false)
    const trigger = rootButton(actions.mount)!
    expect(trigger.textContent).toBe(en.presetMinimalName)
    trigger.click()
    await flush()
    expect(menuItems().some(item => (item.textContent ?? '').startsWith('mine'))).toBe(true)
    actions.store.set({ ...actions.store.getSnapshot(), options: [{ id: 'ptc' }, { id: 'minimal' }] })
    await flush()
    expect(trigger.disabled).toBe(true)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(menuItems()).toHaveLength(0)
    expect(actions.select).not.toHaveBeenCalled()

    // A roster that offers a choice again finds the menu shut: an emptied
    // roster closes it.
    actions.store.set({ ...actions.store.getSnapshot(), options })
    await flush()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(menuItems()).toHaveLength(0)
  })

  it('renders only for a Session retained by the main view', async () => {
    const retained = await renderSeat({}, undefined, { id: 's1', retainedByMain: true })
    expect(rootButton(retained.mount)).not.toBeNull()

    const released = await renderSeat({}, undefined, { id: 's1', retainedByMain: false })
    expect(rootButton(released.mount)).toBeNull()
  })

  it('reads the roster once and shows the staged preset by name', async () => {
    const actions = await renderSeat()

    expect(actions.load).toHaveBeenCalledTimes(1)
    const trigger = rootButton(actions.mount)!
    expect(trigger.textContent).toContain(en.presetStandardName)
    expect(trigger.getAttribute('title')).toBe(en.seatHint)
  })

  it('offers each preset with what it is for', async () => {
    const actions = await renderSeat()

    rootButton(actions.mount)!.click()
    await flush()

    // The id alone never said what a preset does; the description is the
    // whole reason a preset can publish metadata at all.
    const text = menuItems().map(item => item.textContent ?? '').join('\n')
    expect(text).toContain(en.presetStandardDescription)
    // A preset that published none still reads as a row, with its id standing
    // in for the name.
    expect(text).toContain(en.noDescription)
    expect(text).toContain('mine')
  })

  it('stops offering the coding-tool presets when developer tools turn off, without changing the staged preset', async () => {
    const actions = await renderSeat({ current: 'standard', options: [{ id: 'standard' }, { id: 'ptc' }] })
    rootButton(actions.mount)!.click()
    await flush()
    expect(rootButton(actions.mount)!.getAttribute('aria-expanded')).toBe('true')
    expect(menuItems().some(item => (item.textContent ?? '').startsWith('PTC mode'))).toBe(true)
    actions.developerTools.set(false)
    await flush()
    expect(menuItems().some(item => (item.textContent ?? '').startsWith('PTC mode'))).toBe(false)
    expect(rootButton(actions.mount)!.textContent).toContain(en.presetStandardName)
    expect(actions.select).not.toHaveBeenCalled()
    // The toggle closes the menu it changed under, so re-enabling the
    // developer tools leaves it shut.
    expect(rootButton(actions.mount)!.getAttribute('aria-expanded')).toBe('false')
    actions.developerTools.set(true)
    await flush()
    expect(rootButton(actions.mount)!.textContent).toContain(en.presetStandardName)
    expect(rootButton(actions.mount)!.getAttribute('aria-expanded')).toBe('false')
    expect(menuItems()).toHaveLength(0)
  })

  it('falls back to the id when the staged preset published no name', async () => {
    const actions = await renderSeat({ current: 'mine' })

    expect(rootButton(actions.mount)!.textContent).toContain('mine')
  })

  it('shows the staged id until a stale roster contains it', async () => {
    const actions = await renderSeat({ current: 'arriving' })

    expect(rootButton(actions.mount)!.textContent).toContain('arriving')
  })

  it('stages the picked preset and closes the menu', async () => {
    const actions = await renderSeat()
    rootButton(actions.mount)!.click()
    await flush()

    await choose('mine')

    expect(actions.select).toHaveBeenCalledWith('mine')
    expect(rootButton(actions.mount)!.getAttribute('aria-expanded')).toBe('false')
  })

  it('disables the trigger while a switch is in flight', async () => {
    const actions = await renderSeat({ busy: true })

    expect(rootButton(actions.mount)!.disabled).toBe(true)
  })

  it('shows a refused switch on the trigger', async () => {
    const actions = await renderSeat({ error: 'session has already started' })

    expect(rootButton(actions.mount)!.getAttribute('title')).toBe('session has already started')
  })

  it('renders nothing before the roster arrives or when there is none', async () => {
    const empty = await renderSeat({ options: [] })
    expect(rootButton(empty.mount)).toBeNull()

    const unset = await renderSeat({ current: '' })
    expect(rootButton(unset.mount)).toBeNull()
  })

  it('closes on an outside dismissal', async () => {
    const actions = await renderSeat()
    rootButton(actions.mount)!.click()
    await flush()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flush()

    expect(rootButton(actions.mount)!.getAttribute('aria-expanded')).toBe('false')
  })
})

describe('a refused switch', () => {
  function alerts(): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>('[role="alert"]')]
  }

  it('announces a refusal with its preset and cause while there is no chip, and follows the store when it clears', async () => {
    const reason = 'failed to import loader entry live-on-mac (@deepseek-ai/dsh-also-gone)'
    const actions = await renderSeat({ current: '' }, undefined, undefined, false)
    const refusal = { preset: { id: 'cordis' }, reason }
    actions.store.set({ ...actions.store.getSnapshot(), error: refusal })
    await flush()

    // The host refuses a mount discovery reported healthy, so this banner is
    // the only place the cause appears — the chip has already reverted and
    // the settings row shows the preset as fine.
    expect(alerts()[0]?.textContent).toContain(reason)
    expect(alerts()[0]?.textContent).toContain(en.presetCordisName)
    expect(rootButton(actions.mount)).toBeNull()

    // A repeated refusal of the same preset keeps the cause on screen.
    actions.store.set({ ...actions.store.getSnapshot(), error: { ...refusal } })
    await flush()
    expect(alerts()[0]?.textContent).toContain(reason)

    actions.store.set({ ...actions.store.getSnapshot(), error: null })
    await flush()
    expect(alerts()).toHaveLength(0)
  })

  it('retires the banner once its hold expires and acknowledges the refusal', async () => {
    // The banner is transient: it holds long enough to read a cause that
    // names packages, then tells the store the refusal was seen so the error
    // behind it stops re-rendering it.
    vi.useFakeTimers()
    const actions = await renderSeat({ current: '' }, undefined, undefined, false)
    const refusal = { preset: { id: 'cordis' }, reason: 'the host refused to compose this preset' }
    actions.store.set({ ...actions.store.getSnapshot(), error: refusal })
    await flush()
    expect(alerts()[0]?.textContent).toContain(refusal.reason)
    expect(actions.dismissRefusal).not.toHaveBeenCalled()

    vi.advanceTimersByTime(9000)
    await flush()
    expect(alerts()).toHaveLength(0)
    expect(actions.dismissRefusal).toHaveBeenCalledExactlyOnceWith(refusal)
  })

  it('says nothing when the switch lands', async () => {
    const actions = await renderSeat()

    rootButton(actions.mount)!.click()
    await flush()
    await choose('mine')

    await vi.waitFor(() => { expect(actions.select).toHaveBeenCalledWith('mine') })
    expect(alerts()).toHaveLength(0)
  })
})

describe('the chip introduce cue', () => {
  /** Mount the chip, then arm the cue the way the creator entry stages it. */
  async function introduce(state: Partial<AgentPresetSeatState>) {
    const actions = await renderSeat({ ...state, introduce: false })
    actions.store.set({ ...actions.store.getSnapshot(), introduce: true })
    await flush()
    return actions
  }

  /** Character spans carry inline animation delays; nothing else does. */
  function delayedChars(mount: ComponentMount): HTMLElement[] {
    const button = rootButton(mount)
    if (button === null) throw new Error('the chip rendered no trigger')
    return Array.from(button.querySelectorAll<HTMLElement>('[style]'))
  }

  it('reveals a long Latin name inside the shared window, then acknowledges', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
    vi.useFakeTimers()
    const actions = await introduce({
      current: 'creator',
      options: [{ id: 'creator', name: 'CreatorMode' }],
    })

    // Eleven characters split the 200ms window into 20ms steps, where the
    // fixed 40ms tick would have doubled the run for a Latin name.
    const chars = delayedChars(actions.mount)
    expect(chars.map(span => span.textContent).join('')).toBe('CreatorMode')
    expect(chars[0]!.style.animationDelay).toBe('150ms')
    expect(chars[1]!.style.animationDelay).toBe('170ms')
    expect(chars[10]!.style.animationDelay).toBe('350ms')

    // 150 delay + 200 window + 400 fade: acknowledged only once the last
    // character has settled, and the label is plain text again after.
    vi.advanceTimersByTime(749)
    await flush()
    expect(actions.introduced).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await flush()
    expect(actions.introduced).toHaveBeenCalledTimes(1)
    expect(delayedChars(actions.mount)).toHaveLength(0)
  })

  it('keeps the per-tick cap for a short CJK name', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
    vi.useFakeTimers()
    const actions = await introduce({
      current: 'creator',
      options: [{ id: 'creator', name: '创造模式' }],
    })

    // Four characters fit under the window, so the 40ms tick applies as-is.
    const chars = delayedChars(actions.mount)
    expect(chars).toHaveLength(4)
    expect(chars[1]!.style.animationDelay).toBe('190ms')
    expect(chars[3]!.style.animationDelay).toBe('270ms')
  })

  it('starts a one-character name with no stagger at all', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
    vi.useFakeTimers()
    const actions = await introduce({
      current: 'creator',
      options: [{ id: 'creator', name: 'C' }],
    })

    expect(delayedChars(actions.mount)[0]!.style.animationDelay).toBe('150ms')
    vi.advanceTimersByTime(550)
    await flush()
    expect(actions.introduced).toHaveBeenCalledTimes(1)
  })

  it('skips the run under reduced motion and acknowledges at once', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
    const actions = await introduce({})

    expect(actions.introduced).toHaveBeenCalledTimes(1)
    expect(delayedChars(actions.mount)).toHaveLength(0)
  })

  it('acknowledges an empty staged name without arming a run', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
    const actions = await introduce({
      current: 'creator',
      options: [{ id: 'creator', name: '' }],
    })

    expect(actions.introduced).toHaveBeenCalledTimes(1)
    expect(delayedChars(actions.mount)).toHaveLength(0)
  })
})

describe('the session-header label', () => {
  function labelled(mount: ComponentMount): HTMLElement | null {
    return mount.container.querySelector<HTMLElement>('[title]')
  }

  it('names the preset the session runs, and never offers a switch', async () => {
    const { load, mount } = await renderLabel({
      blank: false,
      projectionValues: { agentPreset: 'standard' },
    })

    expect(load).toHaveBeenCalledTimes(1)
    // A control here would promise a switch the host refuses outright.
    expect(mount.container.querySelector('button')).toBeNull()
    expect(labelled(mount)?.getAttribute('title')).toBe(en.presetStandardDescription)
    expect(labelled(mount)?.textContent).toBe(en.presetStandardName)
  })

  it('falls back to the id, and to the generic hint, when metadata is absent', async () => {
    const { mount } = await renderLabel({ blank: true, projectionValues: { agentPreset: 'mine' } })

    expect(labelled(mount)?.getAttribute('title')).toBe(en.headerHint)
    expect(labelled(mount)?.textContent).toBe('mine')
  })

  it('shows the id until the roster resolves it', async () => {
    const { mount } = await renderLabel({
      blank: false,
      projectionValues: { agentPreset: 'standard' },
    }, { options: [] })

    // The session's own summary is the authority on which preset it runs; the
    // roster only supplies the display name, and its arrival is a later frame.
    expect(labelled(mount)?.textContent).toBe('standard')
  })

  it('renders nothing, and reads no roster, when the session records no preset', async () => {
    const absent = await renderLabel({ blank: true })
    expect(labelled(absent.mount)).toBeNull()

    // A session the list has not caught up to is the same answer: a deployment
    // that composes no presets must not pay for a roster read per header.
    const unknown = await renderLabel(undefined)
    expect(labelled(unknown.mount)).toBeNull()
    await flush()
    expect(absent.load).not.toHaveBeenCalled()
    expect(unknown.load).not.toHaveBeenCalled()
  })
})
