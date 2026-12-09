// @vitest-environment jsdom
/** The agent-loop page as the Settings panel renders it: its one-liner and its one field. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsFieldState, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import { AgentLoopCard } from '../src/client/AgentLoopCard.ts'
import type { AgentLoopCardState } from '../src/client/agent-loop-card-controller.ts'
import { en } from '../src/client/locales.ts'
import { mountNative, settle } from './native-mount.ts'

const t = (key: keyof typeof en) => en[key]
const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }
const mounts: { dispose(): Promise<void> }[] = []
const field = (text: string, rest: Partial<SettingsFieldState> = {}): SettingsFieldState => ({ text, overridden: false, invalid: false,
  ...rest })

async function renderCard(state: Partial<AgentLoopCardState> = {}, view: 'summary' | 'page' = 'page') {
  const store = createSnapshotStore<AgentLoopCardState>({ ...settled, maxParallelToolCalls: field('10'), ...state })
  const actions = { edit: vi.fn(), resetField: vi.fn(), save: vi.fn(), discard: vi.fn() }
  const mount = await mountNative(AgentLoopCard, { ...actions, view, t, sources: { agentLoopCard: store } })
  mounts.push(mount)
  await settle()
  return { ...actions, container: mount.container }
}
const input = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll('input')].find(element =>
    [...document.querySelectorAll(`label[for="${element.id}"]`)].some(node => node.textContent?.includes(label)))
const button = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll('button')].find(element => element.textContent?.includes(name))
afterEach(async () => { for (const mount of mounts.splice(0)) await mount.dispose() })

describe('AgentLoopCard', () => {
  it('renders its one-liner alone in the summary view', async () => {
    const { container } = await renderCard({}, 'summary')
    expect(container.textContent).toBe(en.description)
    expect(input(container, en.maxParallel)).toBeUndefined()
  })
  it('stages and saves the only field it owns', async () => {
    const actions = await renderCard({ dirty: true })
    const fieldInput = input(actions.container, en.maxParallel)!
    fieldInput.value = '2'
    fieldInput.dispatchEvent(new Event('input', { bubbles: true }))
    button(actions.container, en.save)!.click()
    expect(actions.edit).toHaveBeenCalledWith('maxParallelToolCalls', '2')
    expect(actions.save).toHaveBeenCalledOnce()
  })
  it('stages a reset for the field it owns', async () => {
    const actions = await renderCard({ maxParallelToolCalls: field('2', { overridden: true }) })
    button(actions.container, en.reset)!.click()
    expect(actions.resetField).toHaveBeenCalledWith('maxParallelToolCalls')
  })
  it('says the plugin is not loaded while its namespace is unavailable, and disables the field while the document is read-only', async () => {
    const unavailable = await renderCard({ available: false })
    expect(unavailable.container.querySelector('[role="status"]')?.textContent).toBe(en.unavailable)
    expect(input(unavailable.container, en.maxParallel)).toBeUndefined()
    const readOnly = await renderCard({ writable: false })
    expect(readOnly.container.querySelector('[role="status"]')?.textContent).toBe(en.readOnly)
    expect(input(readOnly.container, en.maxParallel)?.disabled).toBe(true)
  })
})
