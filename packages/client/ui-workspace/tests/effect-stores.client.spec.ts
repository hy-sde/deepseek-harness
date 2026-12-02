// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineEffectStore } from '@deepseek-ai/dsh-client-store'
import { createWorkspaceViewStore } from '../src/client/stores.ts'
import type { WorkspaceViewActions, WorkspaceViewState } from '../src/client/stores.ts'

/** Install a minimal localStorage stub; node has none. */
function stubStorage(): void {
  const backing = new Map<string, string>()
  globalThis.localStorage = {
    get length() { return backing.size },
    key: (index: number) => [...backing.keys()][index] ?? null,
    getItem: (name: string) => backing.get(name) ?? null,
    setItem: (name: string, value: string) => void backing.set(name, value),
    removeItem: (name: string) => void backing.delete(name),
    clear: () => void backing.clear(),
  } as Storage
}

/** Remove the stub and any rehydration leftovers. */
function unstubStorage(): void {
  // @ts-expect-error test-only teardown of the stub
  delete globalThis.localStorage
}

describe('workspace view store on the Effect engine', () => {
  beforeEach(() => stubStorage())
  afterEach(() => unstubStorage())

  it('keeps the declared view-state shape and actions face', () => {
    const instance = createWorkspaceViewStore().create()
    const snapshot = instance.getSnapshot()
    expect<WorkspaceViewState>(snapshot).toEqual({
      groupBy: 'workspace',
      orderBy: 'updated',
      groupExpansion: {},
      sessionOrderByAccount: {},
      archivedFilter: 'default',
    })
    const actions: WorkspaceViewActions = instance.actions
    expect(typeof actions.setGroupBy).toBe('function')
    expect(typeof actions.pinSessionOrder).toBe('function')
    expect(typeof actions.setArchivedFilter).toBe('function')
  })

  it('applies viewing mutations through the bound actions', () => {
    const instance = createWorkspaceViewStore().create()
    const before = instance.getSnapshot()
    instance.actions.setGroupBy('flat')
    expect(instance.getSnapshot().groupBy).toBe('flat')
    expect(instance.getSnapshot().orderBy).toBe(before.orderBy)
    instance.actions.setOrderBy('manual', { ws: ['s2', 's1'] })
    expect(instance.getSnapshot().orderBy).toBe('manual')
    expect(instance.getSnapshot().sessionOrderByAccount).toEqual({ ws: ['s2', 's1'] })
    instance.actions.setGroupExpanded('ws', true)
    expect(instance.getSnapshot().groupExpansion).toEqual({ ws: true })
    instance.actions.setArchivedFilter('only')
    expect(instance.getSnapshot().archivedFilter).toBe('only')
    instance.actions.retainAccountKeys(['ws'])
    expect(Object.hasOwn(instance.getSnapshot().sessionOrderByAccount, 'ws')).toBe(true)
  })

  it('leads the pinned session in every selected manual order account', () => {
    const instance = createWorkspaceViewStore().create()
    instance.actions.setOrderBy('manual', { ws: ['a', 'b', 'c'] })
    instance.actions.pinSessionOrder('b', ['ws'], {
      members: { ws: ['a', 'b', 'c'] },
      summaries: {},
      rowState: { pinnedSessionIds: ['b'], archivedSessionIds: [] },
    })
    expect(instance.getSnapshot().sessionOrderByAccount.ws).toEqual(['b', 'a', 'c'])
  })

  it('publishes a new snapshot only when state changes', () => {
    const instance = createWorkspaceViewStore().create()
    const before = instance.getSnapshot()
    instance.actions.setGroupBy('workspace')
    expect(instance.getSnapshot()).toBe(before)
    instance.actions.setGroupBy('workspace-tree')
    expect(instance.getSnapshot()).not.toBe(before)
    expect(instance.getSnapshot().groupBy).toBe('workspace-tree')
  })

  it('exposes the headless owner component definition', () => {
    const instance = createWorkspaceViewStore().create()
    expect(instance.effect.definition.name).toBe('EffectStore')
    expect(typeof instance.effect.definition.init).toBe('function')
    expect(typeof instance.effect.definition.update).toBe('function')
  })

  it('rehydrates the persisted viewing state and clears it', () => {
    const key = 'dsh.workspace.view.v5'
    globalThis.localStorage.setItem(key, JSON.stringify({
      groupBy: 'workspace-tree',
      orderBy: 'manual',
      groupExpansion: { ws: true },
      sessionOrderByAccount: { ws: ['s2', 's1'] },
      archivedFilter: 'show',
    }))
    const instance = createWorkspaceViewStore().create()
    expect(instance.getSnapshot()).toEqual({
      groupBy: 'workspace-tree',
      orderBy: 'manual',
      groupExpansion: { ws: true },
      sessionOrderByAccount: { ws: ['s2', 's1'] },
      archivedFilter: 'show',
    })
    instance.actions.setArchivedFilter('only')
    expect(globalThis.localStorage.getItem(key)).toContain('only')
    instance.clearPersisted()
    expect(globalThis.localStorage.getItem(key)).toBeNull()
  })
})

describe('plain effect store declaration', () => {
  it('keeps identity-gated publish and scoped persistence keys', () => {
    stubStorage()
    try {
      const handle = defineEffectStore<{ count: number }, { bump: (draft: { count: number }) => void }>({
        init: () => ({ count: 0 }),
        persist: 'dsh.effect.test',
        actions: { bump: (draft) => { draft.count += 1 } },
      })
      const first = handle.create()
      first.actions.bump()
      expect(first.getSnapshot().count).toBe(1)
      const second = handle.create('account')
      expect(second.getSnapshot().count).toBe(0)
      second.actions.bump()
      expect(globalThis.localStorage.getItem('dsh.effect.test.account')).toContain('"count":1')
      expect(globalThis.localStorage.getItem('dsh.effect.test')).toContain('"count":1')
    } finally {
      unstubStorage()
    }
  })
})
