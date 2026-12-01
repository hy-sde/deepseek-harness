import { describe, expect, it, vi } from 'vitest'
import { defineEffectStore } from '../src/index.ts'

interface State {
  selection: string | null
  draft: string
}

describe('defineEffectStore', () => {
  const declare = () => defineEffectStore({
    init: (): State => ({ selection: null, draft: '' }),
    actions: {
      select: (d, target: string) => { d.selection = target },
      setDraft: (d, text: string) => { d.draft = text },
      clearDraft: (d) => { d.draft = '' },
    },
  })

  it('create() yields a live instance: fresh init state, adapter-visible action writes', () => {
    const inst = declare().create()
    expect(inst.getSnapshot()).toEqual({ selection: null, draft: '' })
    const listener = vi.fn()
    const unsubscribe = inst.subscribe(listener)
    inst.actions.setDraft('hello')
    inst.actions.select('m1')
    expect(inst.getSnapshot()).toEqual({ selection: 'm1', draft: 'hello' })
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    inst.actions.clearDraft()
    expect(inst.getSnapshot().draft).toBe('')
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('bakes draft-stripped actions that mutate the draft (immer path, untouched branch preserved)', () => {
    const inst = declare().create()
    const before = inst.getSnapshot()
    inst.actions.setDraft('x')
    const after = inst.getSnapshot()
    expect(after).not.toBe(before)
    expect(after.selection).toBe(before.selection)
  })

  it('creates independent instances per create() call (the handle is a spec, not a singleton)', () => {
    const handle = declare()
    const a = handle.create()
    const b = handle.create()
    a.actions.setDraft('only-a')
    expect(b.getSnapshot().draft).toBe('')
  })

  it('publishes on a Model identity change only (kernel-equivalence gate)', () => {
    const handle = defineEffectStore({
      init: () => ({ n: 0 }),
      actions: { bump: (d) => { d.n += 1 }, noopWrite: () => {} },
    })
    const inst = handle.create()
    const listener = vi.fn()
    inst.subscribe(listener)
    inst.actions.noopWrite()
    expect(listener).not.toHaveBeenCalled()
    inst.actions.bump()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('runs the component definition face: init and update records drive the state machine', () => {
    const inst = declare().create()
    // The owning Component definition carries the machine; the adapter seeds
    // through its init face.
    expect(inst.effect.definition.name).toBe('EffectStore')
    expect(inst.effect.init).toBeTypeOf('function')
    expect(inst.effect.update).toBeTypeOf('function')
  })

  it('suffixes the persist key with the scope key and clears the suffixed entry', () => {
    const backing = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => { backing.set(k, v) },
      removeItem: (k: string) => { backing.delete(k) },
    })
    const handle = defineEffectStore({
      init: () => ({ n: 0 }),
      persist: 'spec.effect',
      actions: { set: (d, n: number) => { d.n = n } },
    })
    handle.create('s1').actions.set(1)
    handle.create('s2').actions.set(2)
    handle.create().actions.set(3)
    expect(JSON.parse(backing.get('spec.effect.s1')!)).toEqual({ n: 1 })
    expect(JSON.parse(backing.get('spec.effect.s2')!)).toEqual({ n: 2 })
    expect(JSON.parse(backing.get('spec.effect')!)).toEqual({ n: 3 })
    // Scope-death cleanup removes exactly the suffixed key.
    handle.create('s1').clearPersisted()
    expect(backing.has('spec.effect.s1')).toBe(false)
    expect(backing.has('spec.effect.s2')).toBe(true)
    expect(backing.has('spec.effect')).toBe(true)
  })

  it('clearPersisted is a no-op without a persist declaration or without storage', () => {
    const inst = declare().create('s1') // no persist key declared
    expect(() => { inst.clearPersisted() }).not.toThrow()
    const persisting = defineEffectStore({
      init: () => ({ n: 0 }),
      persist: 'spec.effect.nostorage',
      actions: { inc: (d) => { d.n += 1 } },
    }).create()
    vi.stubGlobal('localStorage', undefined)
    expect(() => { persisting.clearPersisted() }).not.toThrow()
  })

  it('swallows storage failures in clearPersisted (same non-fatal contract as persistence)', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => { throw new Error('quota / private mode') },
    })
    const inst = defineEffectStore({
      init: () => ({ n: 0 }),
      persist: 'spec.effect.throwing',
      actions: { inc: (d) => { d.n += 1 } },
    }).create()
    expect(() => { inst.clearPersisted() }).not.toThrow()
  })
})

describe('defineEffectStore rehydration freeze', () => {
  it('deep-freezes rehydrated state outside production (dev invariant over the shared persist lane)', () => {
    const backing = new Map<string, string>()
    backing.set('spec.rehydrate.freeze', JSON.stringify({ a: { n: 1 } }))
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => { backing.set(k, v) },
      removeItem: (k: string) => { backing.delete(k) },
    })
    const store = defineEffectStore<{ a: { n: number } }, { noop: (d: { a: { n: number } }) => void }>({
      init: () => ({ a: { n: 0 } }),
      persist: 'spec.rehydrate.freeze',
      actions: { noop: () => {} },
    }).create()
    expect(store.getSnapshot().a.n).toBe(1)
    expect(() => { store.getSnapshot().a.n = 9 }).toThrow()
  })
})
