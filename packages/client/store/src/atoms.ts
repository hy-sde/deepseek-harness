/** Native Effect UI reads over controller-owned observable snapshots. */
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import type { ObservableSnapshot } from './contract.ts'

/** Source-to-atom identities owned by one renderer instance. Subscriptions belong to its AtomRegistry. */
export class SnapshotAtoms {
  private readonly atoms = new WeakMap<ObservableSnapshot<unknown>, Atom.Atom<unknown>>()

  /**
   * Adapt a source without retaining it before the first mounted reader.
   * @param source - Stable controller or store snapshot source.
   * @returns Its shared read-only atom; the last reader releases the source subscription.
   */
  of<Value>(source: ObservableSnapshot<Value>): Atom.Atom<Value> {
    let atom = this.atoms.get(source)
    if (atom === undefined) {
      atom = Atom.readable((get) => {
        get.addFinalizer(source.subscribe(() => { get.setSelf(source.getSnapshot()) }))
        return source.getSnapshot()
      })
      this.atoms.set(source, atom)
    }
    return atom as Atom.Atom<Value>
  }
}

/**
 * Declare a native read that follows an atom supplied through component props.
 * @param name - Read identity used by Effect UI diagnostics and tests.
 * @param select - Pure projection; unchanged selected values do not invalidate the reader.
 * @param equal - Equality for the projected value; defaults to Object.is.
 * @returns A native family key for a component's declarative reads.
 */
export function atomRead<const Name extends string, Value, Selected>(
  name: Name,
  select: (value: Value) => Selected,
  equal: (left: Selected, right: Selected) => boolean = Object.is,
): UiAtom.Family<Name, Atom.Atom<Value>, Selected> {
  return UiAtom.family(
    Atom.family((source: Atom.Atom<Value>) => Atom.map(source, select).pipe(Atom.withEquality(equal))),
    { name },
  )
}
