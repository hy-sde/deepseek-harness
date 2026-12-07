/**
 * Slot fallbacks and hoc children are rendered inside the owning component's
 * own view: their handlers dispatch to that owner's messages, never to the
 * slot machinery. The slot contracts type them as `View.Content<never>` for
 * that reason; this bridge states the intended owner in the type system.
 */
import type { View } from '@effect/ui'

/**
 * Present owner-rendered content where a slot contract asks for message-free content.
 * @param content - content built with the owner's own view helper.
 * @returns the same content for a fallback or hoc-children position.
 */
export function ownerContent<Msg, R = never>(content: View.Content<Msg, R>): View.Content<never> {
  return content as never
}
