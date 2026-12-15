/** Schema for typed, same-process native component capabilities. */
import { Schema } from 'effect'

/**
 * Preserve a statically derived props type containing atoms, callbacks or other
 * opaque capabilities. This schema accepts objects without validating their
 * members; it is not an input parser or a wire encoder.
 * @returns An opaque props schema for callers and components compiled against the same interface.
 */
export function componentProps<Props extends object>(): Schema.declare<Props> {
  return Schema.declare<Props>((value): value is Props => typeof value === 'object' && value !== null)
}
