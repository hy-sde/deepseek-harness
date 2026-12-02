// @vitest-environment jsdom
/**
 * The agent-loop Effect page: its one-liner and its one field, driven through
 * the same props face as the React peer.
 */

import { describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { SettingsFieldState, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import { AgentLoopCardEffect, type AgentLoopCardEffectProps, type AgentLoopCardRead } from '../src/client/AgentLoopCard.component.ts'
import type { AgentLoopCardState } from '../src/client/agent-loop-card-controller.ts'
import { en, zh } from '../src/client/locales.ts'

const settle = () => new Promise(resolve => setTimeout(resolve, 50))

const t = ((key: keyof typeof en) => en[key]) as AgentLoopCardRead

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

function field(text: string, rest: Partial<SettingsFieldState> = {}): SettingsFieldState {
  return { text, overridden: false, invalid: false, ...rest }
}

function cardActions() {
  return { edit: vi.fn(), resetField: vi.fn(), save: vi.fn(), discard: vi.fn() }
}

let containers: Array<HTMLElement> = []

async function mountAgentLoop(state: Partial<AgentLoopCardState> = {}, view: 'summary' | 'page' = 'page') {
  const full: AgentLoopCardState = { ...settled, maxParallelToolCalls: field('10'), ...state }
  const actions = cardActions()
  const props: AgentLoopCardEffectProps = { view, state: full, actions, t }
  const container = document.body.appendChild(document.createElement('div'))
  containers.push(container)
  const host: EffectHostFace = {
    entries: () => [{ component: AgentLoopCardEffect, options: {} }],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props: props as unknown as Record<string, unknown> }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
  const mount = new EffectRenderer(host).mount('agentLoopCard.effect', container)
  await settle()
  return { mount, container, actions }
}

const input = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll('input')].find(el =>
    [...document.querySelectorAll(`label[for="${el.id}"]`)].some(l => l.textContent?.includes(label)),
  )

const button = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll('button')].find(el => el.textContent?.includes(name))

const text = (container: HTMLElement, copy: string) =>
  [...container.querySelectorAll('p, span')].find(el => el.textContent === copy)

describe('AgentLoopCard effect', () => {
  function teardown() {
    for (const container of containers) container.remove()
    containers = []
  }

  it('renders its one-liner alone in the summary view', async () => {
    const { container, mount } = await mountAgentLoop({}, 'summary')

    expect(container.textContent).toBe(en.description)
    expect(container.querySelector('input')).toBeNull()
    expect(zh.description).toBe('控制 Agent 派发工具调用的方式。')

    mount.dispose()
    teardown()
  })

  it('stages and saves the only field it owns', async () => {
    const { container, actions, mount } = await mountAgentLoop({ dirty: true })

    mount.send({ _tag: 'Edited', field: 'maxParallelToolCalls', text: '2' })
    mount.send({ _tag: 'Saved' })
    await settle()

    expect(actions.edit).toHaveBeenCalledWith('maxParallelToolCalls', '2')
    expect(actions.save).toHaveBeenCalledOnce()
    expect(button(container, en.save)).toBeTruthy()
    expect(input(container, en.maxParallel)).toHaveProperty('value', '10')
    teardown()
  })

  it('stages a reset for the field it owns', async () => {
    const { actions, mount } = await mountAgentLoop({ maxParallelToolCalls: field('2', { overridden: true }) })

    mount.send({ _tag: 'Reset', field: 'maxParallelToolCalls' })
    await settle()

    expect(actions.resetField).toHaveBeenCalledWith('maxParallelToolCalls')
    teardown()
  })

  it('says the plugin is not loaded while its namespace is unavailable, and disables the field while the document is read-only', async () => {
    const { container } = await mountAgentLoop({ available: false })
    expect(text(container, en.unavailable)).toBeTruthy()
    expect(input(container, en.maxParallel)).toBeUndefined()
    teardown()

    const readOnly = await mountAgentLoop({ writable: false })
    expect(text(readOnly.container, en.readOnly)).toBeTruthy()
    expect(input(readOnly.container, en.maxParallel)).toHaveProperty('disabled', true)
    teardown()
  })
})
