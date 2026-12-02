// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createEditorStore } from '../src/client/editor-store.ts'

describe('editor store on the Effect engine', () => {
  it('create() seeds empty drafts and the adapter exposes the declared write set', () => {
    const inst = createEditorStore().create()
    expect(inst.getSnapshot()).toEqual({ drafts: {} })
    expect(inst.effect.definition.name).toBe('EffectStore')
  })

  it('setDraft stores one editor draft per entry key', () => {
    const inst = createEditorStore().create()
    const draft = {
      draft: { title: 'Daily report', prompt: 'Summarize' } as never,
      base: undefined,
    }
    inst.actions.setDraft('entry-1', draft)
    expect(inst.getSnapshot().drafts['entry-1']).toBe(draft)
    inst.actions.setDraft('entry-2', draft)
    expect(Object.keys(inst.getSnapshot().drafts)).toEqual(['entry-1', 'entry-2'])
  })

  it('clearDraft removes only the named entry and keeps the rest', () => {
    const inst = createEditorStore().create()
    const draft = { draft: {} as never, base: undefined }
    inst.actions.setDraft('entry-1', draft)
    inst.actions.setDraft('entry-2', draft)
    inst.actions.clearDraft('entry-1')
    expect(Object.keys(inst.getSnapshot().drafts)).toEqual(['entry-2'])
  })

  it('publishes only when the state changes', () => {
    const inst = createEditorStore().create()
    const listener = vi.fn()
    inst.subscribe(listener)
    const draft = { draft: {} as never, base: undefined }
    inst.actions.setDraft('entry-1', draft)
    inst.actions.setDraft('entry-1', draft)
    expect(listener).toHaveBeenCalledTimes(1)
    inst.actions.setDraft('entry-1', { ...draft })
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('creates independent instances per create() call (the handle is a spec, not a singleton)', () => {
    const handle = createEditorStore()
    const a = handle.create()
    const b = handle.create()
    a.actions.setDraft('entry-1', { draft: {} as never, base: undefined })
    expect(b.getSnapshot().drafts).toEqual({})
  })
})
