/**
 * Whole-value JSON persistence to localStorage, the one persistence lane both
 * store engines share. Hand-rolled instead of the zustand persist middleware:
 * its write path spreads state into an object (`partialize({ ...get() })`),
 * exploding primitive state (a persisted string draft becomes {0:'h',1:'e',...})
 * — not fixable via merge/deserialize options because the corruption happens
 * before serialization. Storage failures (quota, private mode) only disable
 * persistence, never break the store.
 * @module
 */
import { freeze } from 'immer'
import type { ObservableSnapshot } from './contract.ts'

/** The read/write faces persistence needs, over any engine's state holder. */
export interface PersistenceSource<T> extends ObservableSnapshot<T> {
  /**
   * Replace the state wholesale (rehydration path).
   * @param next - next state.
   */
  set(next: T): void
}

/**
 * Deep-freeze draftable wholesale state outside production: set() paths bypass immer's freeze.
 * @param value - state value to freeze in non-production runs.
 * @returns the frozen value, or the unchanged input in production.
 */
export function devFreeze<T>(value: T): T {
  if (process.env.NODE_ENV === 'production') return value
  return freeze(value, true)
}

/**
 * Attach whole-value JSON persistence to a state source: rehydrate once from
 * the storage key, then write every subsequent state. Storage failures are
 * reported, non-fatal.
 * @param source - the state holder (React engine api or the Effect adapter).
 * @param name - localStorage key.
 */
export function attachPersistence<T>(source: PersistenceSource<T>, name: string): void {
  // Non-browser runs (node e2e booting the client tree) have no localStorage:
  // persistence silently disables — same contract as a storage failure, minus
  // the per-store console noise a ReferenceError would produce.
  if (typeof localStorage === 'undefined') return
  try {
    const raw = localStorage.getItem(name)
    if (raw !== null) {
      source.set(devFreeze(JSON.parse(raw) as T))
    }
  } catch (error) {
    console.error(`snapshot store '${name}' rehydration failed:`, error)
  }
  source.subscribe(() => {
    try {
      localStorage.setItem(name, JSON.stringify(source.getSnapshot()))
    } catch (error) {
      console.error(`snapshot store '${name}' persistence failed:`, error)
    }
  })
}
