// @vitest-environment jsdom
/** Sidebar panel stores run on the Effect engine with the same snapshot faces. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPanelPins } from '../src/client/panel-pins.ts'
import { createPanels } from '../src/client/panels-store.ts'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { SidebarPanelMetadata } from '../src/client/contract/slots.ts'

const PANELS: readonly SidebarPanelMetadata[] = [
  { id: 'notes' as MainPanelId, order: 1, label: 'Notes' },
  { id: 'tasks' as MainPanelId, order: 0, label: 'Tasks' },
]

afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

describe('sidebar Effect stores', () => {
  it('keeps panel metadata on the Effect engine behind the snapshot face', () => {
    const store = createPanels()
    const listener = vi.fn()
    store.panels.subscribe(listener)
    expect(store.panels.getSnapshot()).toEqual([])
    store.setPanels(PANELS)
    expect(store.panels.getSnapshot()).toEqual(PANELS)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('keeps the panel snapshot on identical metadata and republishes changes', () => {
    const store = createPanels()
    store.setPanels(PANELS)
    const listener = vi.fn()
    store.panels.subscribe(listener)
    const snapshot = store.panels.getSnapshot()
    store.setPanels(PANELS)
    expect(store.panels.getSnapshot()).toBe(snapshot)
    expect(listener).not.toHaveBeenCalled()
    store.setPanels([{ id: 'notes' as MainPanelId, order: 1, label: 'Notes' }, { id: 'tasks' as MainPanelId, order: 0, label: 'Tasks v2' }])
    expect(store.panels.getSnapshot()).not.toBe(snapshot)
    expect(store.panels.getSnapshot()[1]!.label).toBe('Tasks v2')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('runs the pins machine through the Effect store actions', () => {
    const pins = createPanelPins()
    const listener = vi.fn()
    pins.unpinned.subscribe(listener)
    pins.setPinned('notes', false)
    pins.setPinned('plugins', false)
    pins.setPinned('notes', false)
    expect(pins.unpinned.getSnapshot()).toEqual(['notes'])
    expect(listener).toHaveBeenCalledTimes(1)
    pins.setPinned('notes', true)
    expect(pins.unpinned.getSnapshot()).toEqual([])
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
