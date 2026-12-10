// @vitest-environment jsdom
/**
 * The settings section listing the agent presets: the default choice per
 * card, the read-only composition viewer, and the two help sections. Every
 * claim here reads the mounted DOM.
 */
import { afterEach, expect, it, vi } from 'vitest'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { AgentPresetSection } from '../src/client/AgentPresetSection.ts'
import type { AgentPresetSectionProps } from '../src/client/AgentPresetSection.ts'
import type { AgentPresetSectionState } from '../src/client/section-store.ts'
import { en } from '../src/client/locales.ts'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const translations: ReadonlyMap<string, string> = new Map(Object.entries(en))

/** Let the renderer flush a store write, a press, or a settled promise. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 4; turn++) await settle()
}

function all<T extends Element>(selector: string, root: ParentNode = document): T[] {
  return [...root.querySelectorAll<T>(selector)]
}

/** Controls are named by their `aria-label`, or by their own copy when it is all they show. */
function named(name: string, root: ParentNode = document): HTMLElement[] {
  return [...all<HTMLElement>('button', root)]
    .filter(button => button.getAttribute('aria-label') === name || button.textContent?.trim() === name)
}

function buttonNamed(name: string, root: ParentNode = document): HTMLElement & { disabled: boolean } {
  const [found] = named(name, root)
  if (found === undefined) throw new Error(`no control named ${name}`)
  return found as HTMLElement & { disabled: boolean }
}

function rowFor(id: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(`[data-agent-preset-id="${id}"]`)
  if (row === null) throw new Error(`no card for ${id}`)
  return row
}

function heading(name: string): HTMLElement | null {
  return all<HTMLElement>('h2, h3').find(node => node.textContent === name) ?? null
}

function dialog(name: string): HTMLElement | null {
  return all<HTMLElement>('[role="dialog"]').find(node => node.getAttribute('aria-label') === name) ?? null
}

function tab(name: string, root: ParentNode = document): HTMLElement {
  const found = all<HTMLElement>('[role="tab"]', root).find(node => node.textContent?.trim() === name)
  if (found === undefined) throw new Error(`no tab named ${name}`)
  return found
}

/** The panel a tab owns, through the `aria-controls` the tabs primitive publishes. */
function tabPanel(owner: HTMLElement): HTMLElement {
  const id = owner.getAttribute('aria-controls')
  const found = id === null ? null : document.getElementById(id)
  if (found === null) throw new Error('the tab owns no panel')
  return found
}

function keyDown(target: EventTarget, init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return !event.defaultPrevented
}

async function view(
  partial: Partial<AgentPresetSectionState> = {},
  startCreatorDraft?: () => void,
  enabled = true,
) {
  const developerTools = createSnapshotStore(enabled)
  const store = createSnapshotStore<AgentPresetSectionState>({ status: 'ready', error: null,
    saving: false, rows: [{ id: 'standard', isDefault: true }, { id: 'mine', name: 'Mine', isDefault: false }],
    view: null, ...partial })
  const actions = {
    load: vi.fn(async () => {}), view: vi.fn(async () => {}), closeView: vi.fn(), makeDefault: vi.fn(async () => {}),
    close: vi.fn(),
  }
  const mount = await mountComponent(AgentPresetSection as never, {
    ...actions,
    ...(startCreatorDraft === undefined ? {} : { startCreatorDraft }),
    sources: { agentPresetSection: store, developerTools },
    t: (key: string) => translations.get(key) ?? key,
  } as unknown as AgentPresetSectionProps as never)
  mounts.push(mount)
  await flush()
  return { ...actions, developerTools, mount, store }
}

it.each([false, true])('offers Standard, Creator and custom defaults with Coding Tools %s', async (enabled) => {
  const actions = await view({ rows: [
    { id: 'standard', isDefault: false }, { id: 'ptc', isDefault: false },
    { id: 'minimal', isDefault: true }, { id: 'cordis', isDefault: false },
    { id: 'mine', name: 'Mine', isDefault: false },
  ] }, vi.fn(), enabled)
  expect(named(`${en.setDefault}: ${en.presetPtcName}`).length > 0).toBe(enabled)
  expect(named(`${en.inUse}: ${en.presetMinimalName}`).length > 0).toBe(enabled)
  for (const [id, name] of [['standard', en.presetStandardName], ['cordis', en.presetCordisName], ['mine', 'Mine']]) {
    const button = buttonNamed(`${en.setDefault}: ${name}`)
    expect(button.disabled).toBe(false)
    button.click()
    await flush()
    expect(actions.makeDefault).toHaveBeenLastCalledWith(id)
  }
  expect(buttonNamed(en.creatorDraft).disabled).toBe(false)
})

it('updates visible settings choices without writing defaults from the renderer', async () => {
  const actions = await view({ rows: [
    { id: 'standard', isDefault: false }, { id: 'ptc', isDefault: false },
    { id: 'minimal', isDefault: true }, { id: 'cordis', isDefault: false },
  ] })
  const rows = actions.store.getSnapshot().rows
  actions.developerTools.set(false)
  await flush()
  expect(document.querySelector('[data-agent-preset-id="ptc"]')).toBeNull()
  expect(document.querySelector('[data-agent-preset-id="minimal"]')).toBeNull()
  expect(rowFor('standard')).toBeTruthy()
  expect(rowFor('cordis')).toBeTruthy()
  expect(actions.makeDefault).not.toHaveBeenCalled()
  expect(actions.store.getSnapshot().rows).toBe(rows)
  actions.developerTools.set(true)
  await flush()
  expect(named(`${en.inUse}: ${en.presetMinimalName}`)).toHaveLength(1)
  expect(rowFor('ptc')).toBeTruthy()
})

it.each(['ptc', 'minimal'])('keeps a named custom %s override selectable with Coding Tools off', async (id) => {
  const actions = await view({ rows: [{ id, name: 'My mode', isDefault: false }] }, undefined, false)
  buttonNamed(`${en.setDefault}: My mode`).click()
  await flush()
  expect(actions.makeDefault).toHaveBeenCalledWith(id)
})

it('reads the roster once and sets a default from the card body', async () => {
  const actions = await view()
  expect(document.querySelector('[role="switch"]')).toBeNull()
  buttonNamed(`${en.setDefault}: Mine`).click()
  await flush()
  expect(actions.makeDefault).toHaveBeenCalledWith('mine')
  await flush()
  expect(actions.load).toHaveBeenCalledOnce()
  expect(named(/^Edit plugins/.toString())).toHaveLength(0)
  expect(all('button').filter(node => node.getAttribute('aria-label')?.startsWith('Edit plugins') === true)).toHaveLength(0)
})

it('replaces the default preset group tag with its new-task default status', async () => {
  await view()
  const standard = rowFor('standard')
  expect(standard.textContent).not.toContain(en.builtInGroup)
  expect(standard.textContent).toContain(en.inUse)
  expect(standard.textContent).not.toContain(en.setDefault)
  expect(rowFor('mine').textContent).toContain(en.customGroup)
})

it('omits an empty group instead of leaving a heading behind', async () => {
  await view({ rows: [{ id: 'standard', isDefault: true }] })
  expect(heading(en.builtInGroup)).not.toBeNull()
  expect(heading(en.customGroup)).toBeNull()
})

it('keeps the custom group and its Creator entry while the roster has none', async () => {
  await view({ rows: [{ id: 'cordis', isDefault: true }] }, vi.fn())
  const group = heading(en.customGroup)?.closest('section')
  expect(group).not.toBeNull()
  expect(group!.querySelector('ul')).toBeNull()
  expect(named(en.creatorDraft, group!).length).toBeGreaterThan(0)
})

it('launches a Creator-mode task from the entry and closes the settings dialog', async () => {
  const launch = vi.fn()
  const actions = await view({ rows: [{ id: 'cordis', isDefault: true }] }, launch)
  buttonNamed(en.creatorDraft).click()
  await flush()
  expect(launch).toHaveBeenCalledOnce()
  expect(actions.close).toHaveBeenCalledOnce()
})

it('offers no Creator entry without the conversation flow or the cordis preset', async () => {
  await view({ rows: [{ id: 'cordis', isDefault: true }] })
  expect(named(en.creatorDraft)).toHaveLength(0)
  await view({}, vi.fn())
  expect(named(en.creatorDraft)).toHaveLength(0)
})

it('disables the Creator entry while a default is being saved', async () => {
  const launch = vi.fn()
  await view({ saving: true, rows: [{ id: 'cordis', isDefault: true }] }, launch)
  const button = buttonNamed(en.creatorDraft)
  expect(button.disabled).toBe(true)
  button.click()
  await flush()
  expect(launch).not.toHaveBeenCalled()
})

it('reads a declared composition read-only from every card, broken ones included', async () => {
  const actions = await view({ rows: [{ id: 'standard', isDefault: true }, { id: 'broken', isDefault: false, broken: 'Missing plugin' }] })
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  buttonNamed(`${en.view}: ${en.presetStandardName}`, rowFor('standard')).click()
  await flush()
  expect(actions.view).toHaveBeenCalledWith('standard')
  buttonNamed(`${en.view}: broken`, rowFor('broken')).click()
  await flush()
  expect(actions.view).toHaveBeenLastCalledWith('broken')
  expect(actions.makeDefault).not.toHaveBeenCalled()
})

it('shows the open composition under the preset display name, without copy, and closes it from the footer', async () => {
  const actions = await view({ view: { id: 'standard', title: 'standard', content: '- id: tool-fs\n  name: fs\n' } })
  const viewer = dialog(`${en.view} · ${en.presetStandardName}`)
  expect(viewer).not.toBeNull()
  expect(viewer!.querySelector('pre')?.textContent).toBe('- id: tool-fs\n  name: fs\n')
  expect(viewer!.querySelector('[role="textbox"]')).toBeNull()
  expect(viewer!.querySelectorAll('p')).toHaveLength(0)
  named(en.close, viewer!).at(-1)!.click()
  await flush()
  expect(actions.closeView).toHaveBeenCalledOnce()

  await view({ view: { id: 'gone', title: 'Gone', content: '[]\n' } })
  expect(dialog(`${en.view} · Gone`)).not.toBeNull()
})

it('keeps Escape inside the composition viewer', async () => {
  const actions = await view()
  buttonNamed(`${en.view}: ${en.presetStandardName}`, rowFor('standard')).click()
  await flush()
  actions.store.set({ ...actions.store.getSnapshot(), view: { id: 'standard', title: 'standard', content: '[]\n' } })
  await flush()
  const viewer = dialog(`${en.view} · ${en.presetStandardName}`)!
  const [header, footer] = named(en.close, viewer)
  expect(document.activeElement).toBe(footer)
  keyDown(footer!, { key: 'Tab' })
  expect(document.activeElement).toBe(header)
  keyDown(header!, { key: 'Tab', shiftKey: true })
  expect(document.activeElement).toBe(footer)
  keyDown(footer!, { key: 'Escape' })
  await flush()
  expect(actions.closeView).toHaveBeenCalledOnce()
  expect(actions.close).not.toHaveBeenCalled()
})

it('clears an open viewer when the settings section unmounts', async () => {
  const actions = await view({ view: { id: 'standard', title: 'standard', content: '[]\n' } })
  const mount = mounts.at(-1)!
  mounts.splice(mounts.indexOf(mount), 1)
  await mount.dispose()
  await flush()
  expect(actions.closeView).toHaveBeenCalledOnce()
})

it('shows roster errors without hiding the roster', async () => {
  const actions = await view({ error: 'Roster stale', rows: [
    { id: 'broken', isDefault: false, broken: 'Missing plugin' },
    { id: 'mine', name: 'Mine', isDefault: false },
  ] })
  expect(all('[role="alert"]').map(node => node.textContent)).toEqual(['Roster stale', 'Missing plugin'])
  buttonNamed(`${en.setDefault}: Mine`).click()
  await flush()
  expect(actions.makeDefault).toHaveBeenCalledWith('mine')
})

it('keeps a broken card focusable for diagnostics and refuses to select it', async () => {
  const actions = await view({ rows: [{ id: 'broken', isDefault: false, broken: 'Missing plugin' }] })
  const card = buttonNamed('Failed to load: broken')
  expect(card.disabled).toBe(false)
  expect(card.getAttribute('aria-disabled')).toBe('true')
  card.click()
  await flush()
  expect(actions.makeDefault).not.toHaveBeenCalled()
})

it.each([
  ['standard', en.presetStandardName, 'How it works', 'Fix a bug'],
  ['ptc', en.presetPtcName, 'How tools are called', 'Check a set of configuration files'],
  ['minimal', en.presetMinimalName, 'What is included', 'Compare performance on a small bug fix'],
  ['cordis', en.presetCordisName, 'What you can create', 'Add a UI'],
])('opens both help sections for %s without changing the default', async (id, name, headingName, exampleTitle) => {
  const actions = await view({ rows: [{ id, isDefault: false }] })
  const trigger = buttonNamed(`${en.modeExplanation}: ${name}`, rowFor(id))
  trigger.focus()
  trigger.click()
  await flush()
  const reader = dialog(name)!
  expect(heading(headingName)).not.toBeNull()
  const usage = tab(en.howToUse, reader)
  usage.click()
  await flush()
  expect(usage.getAttribute('aria-selected')).toBe('true')
  expect(heading(exampleTitle)).not.toBeNull()
  expect(reader.textContent).toContain(en.guideExampleTask)
  tab(en.modeExplanation, reader).click()
  await flush()
  expect(heading(headingName)).not.toBeNull()
  named(en.close, reader)[0]!.click()
  await vi.waitFor(() => { expect(document.activeElement).toBe(trigger) })
  buttonNamed(`${en.howToUse}: ${name}`, rowFor(id)).click()
  await flush()
  expect(tab(en.howToUse).getAttribute('aria-selected')).toBe('true')
  expect(actions.makeDefault).not.toHaveBeenCalled()
})

it('keeps keyboard focus inside the help reader', async () => {
  const actions = await view()
  const trigger = buttonNamed(`${en.modeExplanation}: ${en.presetStandardName}`, rowFor('standard'))
  trigger.focus()
  trigger.click()
  await flush()
  const reader = dialog(en.presetStandardName)!
  const details = tab(en.modeExplanation, reader)
  const panel = tabPanel(details)
  const close = named(en.close, reader)[0]!
  // The reader opens on its own close control, inside the trap.
  expect(document.activeElement).toBe(close)
  panel.focus()
  keyDown(panel, { key: 'Tab' })
  expect(document.activeElement).toBe(close)
  expect(actions.close).not.toHaveBeenCalled()
})

it('connects keyboard selection to the visible guide panel', async () => {
  await view()
  buttonNamed(`${en.modeExplanation}: ${en.presetStandardName}`, rowFor('standard')).click()
  await flush()
  const reader = all<HTMLElement>('[role="dialog"]')[0]!
  const details = tab(en.modeExplanation, reader)
  const usage = tab(en.howToUse, reader)
  expect(details.tabIndex).toBe(0)
  expect(usage.tabIndex).toBe(-1)
  keyDown(details, { key: 'ArrowRight' })
  await flush()
  expect(tabPanel(usage).id).toBe(usage.getAttribute('aria-controls'))
  expect(document.activeElement).toBe(usage)
  expect(usage.getAttribute('aria-selected')).toBe('true')
  expect(details.tabIndex).toBe(-1)
  expect(usage.tabIndex).toBe(0)
  expect(all('[role="tabpanel"]', reader).filter(node => node.hasAttribute('hidden')))
    .toEqual([tabPanel(details)])
})

it('does not attach built-in claims to named or unknown presets', async () => {
  await view({ rows: [{ id: 'ptc', name: 'My PTC', isDefault: false }, { id: 'third-party', isDefault: false }] })
  expect(all('button').filter(node => node.getAttribute('aria-label')?.includes(en.modeExplanation) === true)).toHaveLength(0)
  expect(all('button').filter(node => node.getAttribute('aria-label')?.includes(en.howToUse) === true)).toHaveLength(0)
})

it('leaves help usable while a default is being saved', async () => {
  const actions = await view({ saving: true })
  buttonNamed(`${en.howToUse}: ${en.presetStandardName}`, rowFor('standard')).click()
  await flush()
  expect(dialog(en.presetStandardName)).not.toBeNull()
  expect(actions.makeDefault).not.toHaveBeenCalled()
})

it('renders descriptions and allows selection without resize observation', async () => {
  vi.stubGlobal('ResizeObserver', undefined)
  const actions = await view({ rows: [{ id: 'mine', name: 'Mine', isDefault: false, description: 'Preset description' }] })
  expect(all('*').some(node => node.textContent === 'Preset description')).toBe(true)
  buttonNamed(`${en.setDefault}: Mine`).click()
  await flush()
  expect(actions.makeDefault).toHaveBeenCalledWith('mine')
})
