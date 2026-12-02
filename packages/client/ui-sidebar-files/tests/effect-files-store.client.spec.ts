/** The file tree's view store running under the Effect engine (M2 store port). */
import { describe, expect, it } from 'vitest'
import type { PaneId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { DEFAULT_NAVIGATOR_WIDTH, createFilesStore } from '../src/client/store.ts'
import type { DirLevel } from '../src/client/store.ts'

const ROOT = '/work/app'
const PANE = 'pane-1' as PaneId

const LEVEL: DirLevel = {
  entries: [{ name: 'src', type: 'directory' }, { name: 'README.md', type: 'file', size: 12 }],
  truncated: false,
}

describe('createFilesStore on the Effect engine', () => {
  it('exposes the headless component face and notifies subscribers through actions', () => {
    const store = createFilesStore().create('session-files')
    const seen: number[] = []
    store.subscribe(() => { seen.push(Object.keys(store.getSnapshot().byPane).length) })
    expect(store.effect).toBeDefined()
    store.actions.start(PANE, ROOT)
    store.actions.loaded(PANE, `${ROOT}/src`, LEVEL)
    expect(store.getSnapshot().byPane[PANE]!.tree!.levels[`${ROOT}/src`]).toEqual({ kind: 'ready', level: LEVEL })
    expect(seen).toEqual([1, 1])
  })

  it('publishes nothing when an action changes nothing', () => {
    const store = createFilesStore().create()
    let count = 0
    store.subscribe(() => { count += 1 })
    store.actions.shown(PANE, true)
    const before = count
    store.actions.shown(PANE, true)
    expect(count).toBe(before)
  })

  it('defaults a fresh pane record to the shared navigator geometry', () => {
    const store = createFilesStore().create()
    store.actions.shown(PANE, true)
    expect(store.getSnapshot().byPane[PANE]!.width).toBe(DEFAULT_NAVIGATOR_WIDTH)
  })
})
