import { AtomRegistry } from 'effect/reactivity'
import { describe, expect, it, onTestFinished } from 'vitest'
import { SnapshotAtoms, atomRead } from '../src/atoms.ts'

function source<Value>(initial: Value) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    listeners,
    getSnapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: (next: Value) => {
      value = next
      for (const listener of listeners) listener()
    },
  }
}

function registry() {
  const value = AtomRegistry.make()
  onTestFinished(() => { value.dispose() })
  return value
}

describe('native snapshot reads', () => {
  it('shares a source subscription across readers and releases it when the registry closes', () => {
    const input = source({ text: 'first' })
    const bridge = new SnapshotAtoms()
    const atom = bridge.of(input)
    const runtime = registry()
    expect(input.listeners.size).toBe(0)
    const releaseFirst = runtime.mount(atom)
    const releaseSecond = runtime.mount(bridge.of(input))
    expect(input.listeners.size).toBe(1)
    input.set({ text: 'second' })
    expect(runtime.get(atom).text).toBe('second')
    releaseFirst()
    expect(input.listeners.size).toBe(1)
    releaseSecond()
    runtime.dispose()
    expect(input.listeners.size).toBe(0)
  })

  it('does not invalidate a selected read for unrelated snapshot changes', async () => {
    const input = source({ text: 'first', tokens: 1 })
    const atom = new SnapshotAtoms().of(input)
    const Text = atomRead('test/text', (value: { text: string; tokens: number }) => value.text)
    const selected = Text.family(atom)
    const values: string[] = []
    const runtime = registry()
    const release = runtime.subscribe(selected, (value) => { values.push(value) })
    onTestFinished(release)
    expect(runtime.get(selected)).toBe('first')
    input.set({ text: 'first', tokens: 2 })
    expect(runtime.get(selected)).toBe('first')
    expect(values).toEqual([])
    input.set({ text: 'second', tokens: 2 })
    await expect.poll(() => runtime.get(selected)).toBe('second')
    await expect.poll(() => values).toEqual(['second'])
  })

  it('reads the post-subscription snapshot when attachment publishes synchronously', () => {
    let value = 'before'
    const input = {
      getSnapshot: () => value,
      subscribe: (listener: () => void) => {
        value = 'attached'
        listener()
        return () => {}
      },
    }
    const runtime = registry()
    expect(runtime.get(new SnapshotAtoms().of(input))).toBe('attached')
  })
})
