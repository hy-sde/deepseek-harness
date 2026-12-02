// @vitest-environment jsdom
/**
 * The shell Effect page: its one-liner, its two fields, and what a save does,
 * driven through the same props face as the React peer.
 */

import { describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { SettingsFieldState, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import { ShellCardEffect, type ShellCardEffectProps, type ShellCardRead } from '../src/client/ShellCard.component.ts'
import type { ShellCardState } from '../src/client/shell-card-controller.ts'
import { en } from '../src/client/locales.ts'

const settle = () => new Promise(resolve => setTimeout(resolve, 50))

const t = ((key: keyof typeof en) => en[key]) as ShellCardRead

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

function field(text: string, rest: Partial<SettingsFieldState> = {}): SettingsFieldState {
  return { text, overridden: false, invalid: false, ...rest }
}

function cardActions() {
  return { edit: vi.fn(), resetField: vi.fn(), save: vi.fn(), discard: vi.fn() }
}

let containers: Array<HTMLElement> = []

async function mountShell(state: Partial<ShellCardState> = {}, view: 'summary' | 'page' = 'page') {
  const full: ShellCardState = { ...settled, timeoutMs: field('60000'), maxOutputBytes: field('64000'), ...state }
  const actions = cardActions()
  const props: ShellCardEffectProps = { view, state: full, actions, t }
  const container = document.body.appendChild(document.createElement('div'))
  containers.push(container)
  const host: EffectHostFace = {
    entries: () => [{ component: ShellCardEffect, options: {} }],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props: props as unknown as Record<string, unknown> }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
  const mount = new EffectRenderer(host).mount('shellCard.effect', container)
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

describe('ShellCard effect', () => {
  function teardown() {
    for (const container of containers) container.remove()
    containers = []
  }

  it('renders its one-liner alone in the summary view', async () => {
    const { container, mount } = await mountShell({}, 'summary')

    expect(container.textContent).toBe(en.description)
    expect(container.querySelector('input')).toBeNull()

    mount.dispose()
    teardown()
  })

  it('shows its fields at once on its page, without a title of its own', async () => {
    const { container } = await mountShell()

    expect(input(container, en.timeoutMs)).toBeTruthy()
    expect(input(container, en.maxOutputBytes)).toBeTruthy()
    expect(text(container, en.title)).toBeUndefined()
    teardown()
  })

  it('stages edits instead of writing them', async () => {
    const { actions, mount } = await mountShell()

    mount.send({ _tag: 'Edited', field: 'timeoutMs', text: '9000' })
    mount.send({ _tag: 'Edited', field: 'maxOutputBytes', text: '1024' })
    await settle()

    expect(actions.edit.mock.calls).toEqual([['timeoutMs', '9000'], ['maxOutputBytes', '1024']])
    expect(actions.save).not.toHaveBeenCalled()
    teardown()
  })

  it('offers the reset for an overridden field only, and addresses each field separately', async () => {
    const { container, actions, mount } = await mountShell({ maxOutputBytes: field('64000', { overridden: true }) })

    // One badge and one reset: the timeout is still inherited.
    expect([...container.querySelectorAll('span')].filter(el => el.textContent === en.overridden)).toHaveLength(1)
    mount.send({ _tag: 'Edited', field: 'maxOutputBytes', text: '1024' })
    mount.send({ _tag: 'Reset', field: 'maxOutputBytes' })
    await settle()

    expect(actions.edit).toHaveBeenCalledWith('maxOutputBytes', '1024')
    expect(actions.resetField).toHaveBeenCalledWith('maxOutputBytes')
    teardown()

    const timeout = await mountShell({ timeoutMs: field('9000', { overridden: true }) })
    timeout.mount.send({ _tag: 'Reset', field: 'timeoutMs' })
    await settle()
    expect(timeout.actions.resetField).toHaveBeenCalledWith('timeoutMs')
    teardown()
  })

  it('keeps the save inert until something is staged, and writes the staged edits when saved', async () => {
    const { container } = await mountShell()
    expect(button(container, en.save)).toHaveProperty('disabled', true)
    teardown()

    const dirty = await mountShell({ dirty: true, timeoutMs: field('9000', { overridden: true }) })
    dirty.mount.send({ _tag: 'Saved' })
    await settle()

    expect(dirty.actions.save).toHaveBeenCalledOnce()
    expect(dirty.actions.discard).not.toHaveBeenCalled()
    teardown()
  })

  it('blocks the save while a draft is invalid and says why, reports a save in flight, and a save the deployment refused', async () => {
    const invalid = await mountShell({ dirty: true, invalid: true, timeoutMs: field('soon', { invalid: true }) })
    expect(button(invalid.container, en.save)).toHaveProperty('disabled', true)
    expect(text(invalid.container, en.invalidNumber)).toBeTruthy()
    teardown()

    const saving = await mountShell({ dirty: true, saving: true })
    expect(button(saving.container, en.saving)).toHaveProperty('disabled', true)
    teardown()

    const failed = await mountShell({ dirty: true, failed: true })
    expect(text(failed.container, en.saveFailed)).toBeTruthy()
    expect(input(failed.container, en.timeoutMs)).toBeTruthy()
    teardown()
  })

  it('says the document is read-only and disables its controls', async () => {
    const { container } = await mountShell({ writable: false })

    expect(text(container, en.readOnly)).toBeTruthy()
    expect(input(container, en.timeoutMs)).toHaveProperty('disabled', true)
    expect(input(container, en.maxOutputBytes)).toHaveProperty('disabled', true)
    expect(button(container, en.save)).toHaveProperty('disabled', true)
    teardown()
  })

  it('says the plugin is not loaded in place of its fields while its namespace is unavailable', async () => {
    const { container } = await mountShell({ available: false })

    expect(text(container, en.unavailable)).toBeTruthy()
    expect(input(container, en.timeoutMs)).toBeUndefined()
    expect(input(container, en.maxOutputBytes)).toBeUndefined()
    teardown()
  })
})
