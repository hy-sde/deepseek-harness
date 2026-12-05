/** Native-reader access to the session area's current generation. */
import type { StandardSourceBinding, SlotScopeAdapter } from '@deepseek-ai/dsh-client-ui-slots'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'

/**
 * Session scope's identity-stable current-binding source. The renderer turns
 * its sources/keyedSources into Atom props for the mounted native owner.
 * @param uiSession - the session adapter (`ctx.uiSession.adapter` carries it).
 * @returns the current standard-binding source.
 */
export function sessionBindingSource(
  uiSession: { readonly adapter: SlotScopeAdapter },
): ObservableSnapshot<StandardSourceBinding> {
  return uiSession.adapter.current
}
