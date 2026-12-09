// @vitest-environment jsdom
/** The shell page as the Settings panel renders it: its one-liner, its two fields, and what a save does. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsFieldState, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import { ShellCard, type ShellCardProps } from '../src/client/ShellCard.ts'
import type { ShellCardState } from '../src/client/shell-card-controller.ts'
import { en } from '../src/client/locales.ts'
import { mountNative, settle } from './native-mount.ts'

const t = (key: keyof typeof en) => en[key]
const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }
const mounts: { dispose(): Promise<void> }[] = []

function field(text: string, rest: Partial<SettingsFieldState> = {}): SettingsFieldState {
  return { text, overridden: false, invalid: false, ...rest }
}

async function renderCard(state: Partial<ShellCardState> = {}, view: 'summary' | 'page' = 'page') {
  const store = createSnapshotStore<ShellCardState>({
    ...settled, timeoutMs: field('60000'), maxOutputBytes: field('64000'), ...state,
  })
  const actions = { edit: vi.fn(), resetField: vi.fn(), save: vi.fn(), discard: vi.fn() }
  const props = { ...actions, view, t, sources: { shellCard: store } } as never as ShellCardProps
  const mount = await mountNative(ShellCard, props)
  mounts.push(mount)
  await settle()
  return { ...actions, container: mount.container }
}

function input(container: HTMLElement, label: string): HTMLInputElement | undefined {
  return [...container.querySelectorAll('input')].find(element =>
    [...document.querySelectorAll(`label[for="${element.id}"]`)].some(node => node.textContent?.includes(label)))
}

function button(container: HTMLElement, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(element => element.textContent?.includes(name))
}

afterEach(async () => { for (const mount of mounts.splice(0)) await mount.dispose() })

describe('ShellCard', () => {
  it('renders its one-liner alone in the summary view', async () => {
    const { container } = await renderCard({}, 'summary')
    expect(container.textContent).toBe(en.description)
    expect(input(container, en.timeoutMs)).toBeUndefined()
  })

  it('says the plugin is not loaded in place of its fields while its namespace is unavailable', async () => {
    const { container } = await renderCard({ available: false })
    expect(container.querySelector('[role="status"]')?.textContent).toBe(en.unavailable)
    expect(input(container, en.timeoutMs)).toBeUndefined()
  })

  it('shows its fields at once on its page, without a title of its own', async () => {
    const { container } = await renderCard()
    expect(input(container, en.timeoutMs)).toBeTruthy()
    expect(input(container, en.maxOutputBytes)).toBeTruthy()
    expect(container.textContent).not.toContain(en.title)
  })

  it('stages an edit instead of writing it', async () => {
    const actions = await renderCard()
    const fieldInput = input(actions.container, en.timeoutMs)!
    fieldInput.value = '9000'
    fieldInput.dispatchEvent(new Event('input', { bubbles: true }))
    expect(actions.edit).toHaveBeenCalledWith('timeoutMs', '9000')
    expect(actions.save).not.toHaveBeenCalled()
  })

  it('offers the reset for an overridden field only, and addresses each field separately', async () => {
    const actions = await renderCard({ maxOutputBytes: field('64000', { overridden: true }) })
    expect([...actions.container.querySelectorAll('span')].filter(node => node.textContent === en.overridden)).toHaveLength(1)
    const output = input(actions.container, en.maxOutputBytes)!
    output.value = '1024'
    output.dispatchEvent(new Event('input', { bubbles: true }))
    button(actions.container, en.reset)!.click()
    expect(actions.edit).toHaveBeenCalledWith('maxOutputBytes', '1024')
    expect(actions.resetField).toHaveBeenCalledWith('maxOutputBytes')
    const timeout = await renderCard({ timeoutMs: field('9000', { overridden: true }) })
    button(timeout.container, en.reset)!.click()
    expect(timeout.resetField).toHaveBeenCalledWith('timeoutMs')
  })

  it('keeps the save inert until something is staged, offers no discard, and writes staged edits when saved', async () => {
    const idle = await renderCard()
    expect(button(idle.container, en.save)?.disabled).toBe(true)
    expect(idle.container.querySelectorAll('button')).toHaveLength(1)
    const actions = await renderCard({ dirty: true, timeoutMs: field('9000', { overridden: true }) })
    button(actions.container, en.save)!.click()
    expect(actions.save).toHaveBeenCalledOnce()
    expect(actions.discard).not.toHaveBeenCalled()
  })

  it('drops the staged edits when it leaves the page', async () => {
    const actions = await renderCard({ dirty: true })
    expect(actions.discard).not.toHaveBeenCalled()
    mounts.pop()!.dispose()
    expect(actions.discard).toHaveBeenCalledOnce()
  })

  it('blocks the save while a draft is invalid and says why, reports a save in flight, and a save the deployment refused', async () => {
    const invalid = await renderCard({ dirty: true, invalid: true, timeoutMs: field('soon', { invalid: true }) })
    expect(button(invalid.container, en.save)?.disabled).toBe(true)
    expect(invalid.container.textContent).toContain(en.invalidNumber)
    const saving = await renderCard({ dirty: true, saving: true })
    expect(button(saving.container, en.saving)?.disabled).toBe(true)
    const failed = await renderCard({ dirty: true, failed: true })
    expect(failed.container.textContent).toContain(en.saveFailed)
    expect(input(failed.container, en.timeoutMs)).toBeTruthy()
  })

  it('says the document is read-only and disables its controls', async () => {
    const { container } = await renderCard({ writable: false })
    expect(container.querySelector('[role="status"]')?.textContent).toBe(en.readOnly)
    expect(input(container, en.timeoutMs)?.disabled).toBe(true)
  })
})
