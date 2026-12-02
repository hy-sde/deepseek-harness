// @vitest-environment jsdom
/** The Subagent settings page as an Effect component: sections, toggles, and staged drafts driven through messages. */

import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import { SubagentCardEffect } from '../src/client/SubagentCard.component.ts'
import type { SubagentLimitsCardState } from '../src/client/subagent-limits-card-controller.ts'
import type { SettingsFieldState, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SubagentModelSelectionCardState } from '../src/client/subagent-model-selection-card-controller.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]

const settled: SettingsFormShell = {
  available: true,
  writable: true,
  dirty: false,
  invalid: false,
  saving: false,
  failed: false,
}

function field(text: string, rest: Partial<SettingsFieldState> = {}): SettingsFieldState {
  return { text, overridden: false, invalid: false, ...rest }
}

function mountSubagent(
  limitState: Partial<SubagentLimitsCardState> = {},
  modelState: Partial<SubagentModelSelectionCardState> = {},
  view: 'summary' | 'page' = 'page',
) {
  const limits: SubagentLimitsCardState = {
    ...settled,
    maxDepth: field('3'),
    maxActiveSubagents: field('8'),
    ...limitState,
  }
  const models: SubagentModelSelectionCardState = {
    ...settled,
    enabled: false,
    candidates: [],
    catalogStatus: 'idle',
    catalogPartial: false,
    conflicted: false,
    ...modelState,
  }
  const actions = {
    editLimit: vi.fn(),
    resetLimit: vi.fn(),
    toggleEnabled: vi.fn(),
    toggleModel: vi.fn(),
    retryCatalog: vi.fn(),
    save: vi.fn(),
    discard: vi.fn(),
  }
  const container = document.createElement('div')
  document.body.append(container)
  const host: EffectHostFace = {
    entries: () => [{ component: SubagentCardEffect, options: {} }],
    rootBinding: () => ({
      key: undefined,
      hooks: {},
      keyedHooks: {},
      props: { view, limits, models, actions, t },
    }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
  const renderer = new EffectRenderer(host)
  const mount = renderer.mount('subagentCard.effect', container)
  return { mount, container, limits, models, actions }
}

function text(container: HTMLElement, copy: string): string | null {
  const hit = [...container.querySelectorAll('p, span, td, th, legend, div')]
    .find(el => el.textContent?.includes(copy) && (el.tagName !== 'DIV' || el.children.length === 0))
  return hit?.textContent ?? null
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 20))
  document.body.replaceChildren()
})

describe('Subagent settings page (Effect)', () => {
  it('renders the summary one-liner without the form', async () => {
    const { container } = mountSubagent(undefined, undefined, 'summary')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(container, en.subagentDescription)).toBe(en.subagentDescription)
    expect(container.querySelector('button[role=switch]')).toBeNull()
  })

  it('renders both sections with their fixed heading ids', async () => {
    const { container } = mountSubagent()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('h3#subagent-card-limits')).not.toBeNull()
    expect(container.querySelector('h3#subagent-card-models')).not.toBeNull()
    const depth = [...container.querySelectorAll('input')].find(el => el.id === 'plugin-config-subagent-depth')
    const capacity = [...container.querySelectorAll('input')].find(el => el.id === 'plugin-config-subagent-capacity')
    expect((depth as HTMLInputElement | null)?.value).toBe('3')
    expect((capacity as HTMLInputElement | null)?.value).toBe('8')
  })

  it('keeps help closed until the field button toggles it open', async () => {
    const { container } = mountSubagent()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('#plugin-config-subagent-depth-help')).toBeNull()
    expect(container.querySelector('#plugin-config-subagent-capacity-help')).toBeNull()
    const depthButton = [...container.querySelectorAll('button')].find(el => el.getAttribute('aria-controls') === 'plugin-config-subagent-depth-help')
    expect(depthButton?.getAttribute('aria-expanded')).toBe('false')
    depthButton?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('#plugin-config-subagent-depth-help')).not.toBeNull()
    expect(container.querySelector('table')).not.toBeNull()
    expect(text(container, en.subagentDepthZero)).not.toBeNull()
    expect(text(container, en.subagentDepthOne)).not.toBeNull()
    const depthButtonOpen = [...container.querySelectorAll('button')].find(el => el.getAttribute('aria-controls') === 'plugin-config-subagent-depth-help')
    expect(depthButtonOpen?.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('#plugin-config-subagent-capacity-help')).toBeNull()
  })

  it('closes the depth help again after a second toggle', async () => {
    const { container, mount } = mountSubagent()
    await new Promise(resolve => setTimeout(resolve, 50))
    mount.send({ _tag: 'ToggleHelp', field: 'depth' })
    mount.send({ _tag: 'ToggleHelp', field: 'capacity' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('#plugin-config-subagent-depth-help')).not.toBeNull()
    expect(container.querySelector('#plugin-config-subagent-capacity-help')).not.toBeNull()
    mount.send({ _tag: 'ToggleHelp', field: 'capacity' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('#plugin-config-subagent-capacity-help')).toBeNull()
    expect(container.querySelector('#plugin-config-subagent-depth-help')).not.toBeNull()
  })

  it('reports staged limit edits and resets to the owner actions', async () => {
    const { mount, actions } = mountSubagent({ maxDepth: field('3', { overridden: true }) })
    await new Promise(resolve => setTimeout(resolve, 50))
    mount.send({ _tag: 'EditLimit', field: 'maxDepth', text: '5' })
    expect(actions.editLimit).toHaveBeenCalledWith('maxDepth', '5')
    mount.send({ _tag: 'ResetLimit', field: 'maxDepth' })
    expect(actions.resetLimit).toHaveBeenCalledWith('maxDepth')
    expect(actions.editLimit).toHaveBeenCalledTimes(1)
    expect(actions.resetLimit).toHaveBeenCalledTimes(1)
  })

  it('saves through one page-level action and discards both drafts', async () => {
    const { mount, actions } = mountSubagent({ dirty: true }, { dirty: true })
    await new Promise(resolve => setTimeout(resolve, 50))
    mount.send({ _tag: 'Saved' })
    expect(actions.save).toHaveBeenCalledOnce()
    mount.send({ _tag: 'Discarded' })
    expect(actions.discard).toHaveBeenCalledOnce()
  })

  it('renders the model toggle off and reports the enable intent', async () => {
    const { container, mount, actions } = mountSubagent(undefined, { enabled: false })
    await new Promise(resolve => setTimeout(resolve, 50))
    const control = container.querySelector('button[role=switch]')
    expect(control?.getAttribute('aria-checked')).toBe('false')
    expect(control?.getAttribute('aria-label')).toBe(en.subagentModelSelectionToggle)
    mount.send({ _tag: 'ToggleEnabled' })
    expect(actions.toggleEnabled).toHaveBeenCalledOnce()
  })

  it('lists catalog candidates grouped by provider', async () => {
    const { container } = mountSubagent(undefined, {
      enabled: true,
      catalogStatus: 'ready',
      candidates: [
        { key: 'alpha\0fast', provider: 'alpha', model: 'fast', providerName: 'Alpha API', modelName: 'Fast', available: true, selected: true },
        { key: 'alpha\0deep', provider: 'alpha', model: 'deep', providerName: 'Alpha API', modelName: 'Deep', available: true, selected: false },
      ],
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(container, 'Alpha API')).not.toBeNull()
    const fast = [...container.querySelectorAll('input[type=checkbox]')].find(el =>
      el.closest('label')?.textContent?.includes('Fast'))
    expect(fast).not.toBeNull()
    expect(fast?.getAttribute('aria-checked') ?? (fast as HTMLInputElement | undefined)?.checked).toBeTruthy()
    expect([...container.querySelectorAll('input[type=checkbox]')]).toHaveLength(2)
  })

  it('reports model toggles with the candidate key', async () => {
    const { mount, actions } = mountSubagent(undefined, {
      enabled: true,
      catalogStatus: 'ready',
      candidates: [
        { key: 'alpha\0fast', provider: 'alpha', model: 'fast', providerName: 'Alpha API', modelName: 'Fast', available: true, selected: true },
      ],
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    mount.send({ _tag: 'ToggleModel', key: 'alpha\0fast' })
    expect(actions.toggleModel).toHaveBeenCalledWith('alpha\0fast')
    mount.send({ _tag: 'RetryCatalog' })
    expect(actions.retryCatalog).toHaveBeenCalledOnce()
  })

  it('renders the saved-but-unavailable group separately', async () => {
    const { container } = mountSubagent(undefined, {
      enabled: true,
      catalogStatus: 'ready',
      candidates: [
        { key: 'beta\0gone', provider: 'beta', model: 'gone', providerName: 'Beta', modelName: 'Gone', available: false, selected: true },
      ],
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(container, en.subagentModelSelectionUnavailableGroup)).not.toBeNull()
    expect(text(container, en.subagentModelSelectionUnavailable)).not.toBeNull()
  })

  it('renders catalog notices for loading, failed, and empty catalogs', async () => {
    const { mount, container } = mountSubagent(undefined, { enabled: true, catalogStatus: 'loading' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(container, en.subagentModelSelectionLoading)).not.toBeNull()
    mount.setProps({ models: { ...settled, enabled: true, candidates: [], catalogStatus: 'ready', catalogPartial: false, conflicted: false } })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(container, en.subagentModelSelectionEmpty)).not.toBeNull()
    const retryMount = mountSubagent(undefined, { enabled: true, catalogStatus: 'error' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(retryMount.container, en.subagentModelSelectionLoadFailed)).not.toBeNull()
    retryMount.mount.send({ _tag: 'RetryCatalog' })
    expect(retryMount.actions.retryCatalog).toHaveBeenCalledOnce()
    expect(text(container, en.subagentModelSelectionEmpty)).not.toBeNull()
  })

  it('renders the required-selection and conflict notices', async () => {
    const { container } = mountSubagent(undefined, {
      enabled: true,
      dirty: true,
      invalid: true,
      catalogStatus: 'ready',
      candidates: [],
    })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(container, en.subagentModelSelectionRequired)).not.toBeNull()
    const conflictedMount = mountSubagent(undefined, { enabled: true, dirty: true, conflicted: true })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(conflictedMount.container, en.subagentModelSelectionConflict)).not.toBeNull()
  })

  it('renders the off preference copy when the preference is disabled', async () => {
    const { container } = mountSubagent(undefined, { enabled: false })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(text(container, en.subagentModelSelectionOff)).not.toBeNull()
  })
})
