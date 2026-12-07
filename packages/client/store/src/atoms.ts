/** Native Effect UI reads over controller-owned observable snapshots. */
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import type { ObservableSnapshot } from './contract.ts'

/**
 * Whether a source contribution already exposes an atom.
 *
 * A snapshot source may also carry a `read` method of its own (the Chat node
 * sources do), so duck typing on `read` misclassifies it; the Atom type
 * identity is the only reliable discriminator.
 * @param source - A snapshot source or an atom.
 * @returns True when the value is an atom.
 */
function isAtomSource<Value>(source: ObservableSnapshot<Value> | Atom.Atom<Value>): source is Atom.Atom<Value> {
  return Atom.isAtom(source)
}

/** Source-to-atom identities owned by one renderer instance. Subscriptions belong to its AtomRegistry. */
export class SnapshotAtoms {
  private readonly atoms = new WeakMap<ObservableSnapshot<unknown>, Atom.Atom<unknown>>()

  /**
   * Adapt a source without retaining it before the first mounted reader.
   *
   * A contribution may already expose an atom, as the resource face does; that
   * atom is returned unchanged so its own registry subscription stays intact.
   * @param source - Stable controller or store snapshot source, or an atom.
   * @returns Its shared read-only atom; the last reader releases the source subscription.
   */
  of<Value>(source: ObservableSnapshot<Value> | Atom.Atom<Value>): Atom.Atom<Value> {
    if (isAtomSource(source)) return source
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
    Atom.family((source: Atom.Atom<Value>) => Atom.withEquality(Atom.map(source, select), equal)),
    { name },
  )
}

/**
 * Build an Atom family keyed by object identity.
 *
 * `Atom.family` hashes its argument structurally; component props contain
 * atoms, callbacks and other cyclic object graphs, so structural hashing either
 * recurses without bound or walks far more than the render needs. A props
 * object is one component instance's input for one render, and identity is the
 * intended cache key.
 * @param factory - Atom factory for one props object.
 * @returns A family that reuses the atom for the same props object.
 */
export function propsFamily<Props extends object, AtomValue>(
  factory: (props: Props) => AtomValue,
): (props: Props) => AtomValue {
  const atoms = new WeakMap<Props, AtomValue>()
  return (props) => {
    let atom = atoms.get(props)
    if (atom === undefined) {
      atom = factory(props)
      atoms.set(props, atom)
    }
    return atom
  }
}
