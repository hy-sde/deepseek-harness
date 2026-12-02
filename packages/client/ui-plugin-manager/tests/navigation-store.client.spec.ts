// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createNavigationStore } from '../src/client/navigation-store.ts'

describe('navigation Effect store', () => {
  it('starts on the installed list and mutates through actions', () => {
    const instance = createNavigationStore().create()
    expect(instance.getSnapshot()).toEqual({ view: { kind: 'list' }, tab: 'installed' })
    instance.actions.setView({ kind: 'package', name: 'dsh-nav-test' })
    instance.actions.setTab('plugins.tab.custom')
    expect(instance.getSnapshot()).toEqual({ view: { kind: 'package', name: 'dsh-nav-test' }, tab: 'plugins.tab.custom' })
    expect(instance.effect.definition.name).toBe('EffectStore')
  })

  it('publishes a new snapshot only when state changes', () => {
    const instance = createNavigationStore().create()
    const before = instance.getSnapshot()
    instance.actions.setTab('installed')
    expect(instance.getSnapshot()).toBe(before)
    instance.actions.setTab('plugins.tab.custom')
    expect(instance.getSnapshot()).not.toBe(before)
    expect(instance.getSnapshot().tab).toBe('plugins.tab.custom')
  })

  it('creates independent instances without shared state', () => {
    const first = createNavigationStore().create()
    first.actions.setTab('plugins.tab.custom')
    const second = createNavigationStore().create()
    expect(second.getSnapshot()).toEqual({ view: { kind: 'list' }, tab: 'installed' })
    expect(first.getSnapshot().tab).toBe('plugins.tab.custom')
  })
})
