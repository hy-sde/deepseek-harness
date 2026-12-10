/**
 * Reference equality for values the renderer compares.
 *
 * Effect's equality walks a value's own fields when it carries no `Equal`
 * protocol, and the renderer compares every source snapshot it reads. A
 * snapshot that holds a Session reference, a Context or a callback is then
 * walked into that graph, whose cycles make the walk arbitrarily expensive and
 * repeat. A value marked here answers for itself instead.
 *
 * Both protocols are required: `Equal` stops structural comparison, and `Hash`
 * keeps Effect from hashing the value before it consults that equality. Neither
 * marker is enumerable, so neither becomes a compared field.
 */
import { Equal, Hash } from 'effect'

const identityHashes = new WeakMap<object, number>()
let identityHashSeq = 0

/**
 * Mark one value as equal only to itself.
 * @param value - value a consumer owns and may hold in another structure.
 * @returns the same value.
 */
export function identityEqual<T extends object>(value: T): T {
  if (Equal.symbol in value) return value
  let hash = identityHashes.get(value)
  if (hash === undefined) {
    hash = ++identityHashSeq
    identityHashes.set(value, hash)
  }
  Object.defineProperty(value, Equal.symbol, { value: (other: unknown) => value === other, enumerable: false })
  Object.defineProperty(value, Hash.symbol, { value: () => hash, enumerable: false })
  return value
}

/**
 * Give an owner-supplied value reference equality without adding a visible key.
 * Renderer prop equality descends into plain records; a mark on the value stops
 * that descent where a callback, runtime or view content graph would cycle.
 * @param value - owner data embedded in renderer props.
 * @returns the same value, or a primitive unchanged.
 */
export function identityValue<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value
  return identityEqual(value)
}
