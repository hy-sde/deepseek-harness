/** Effect-reader seat for the session domain (see index.ts for the React face). */
import type { StandardSourceBinding, SlotScopeAdapter } from '@deepseek-ai/dsh-client-ui-slots'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'

/**
 * Session seat for Effect readers: the scope area's current-binding source —
 * the same face the React scope area renders from. The mounted Effect owner
 * reads the binding (hooks/keyedHooks/props resolved per its declarations)
 * from this one source.
 * @param uiSession - the session adapter (`ctx.uiSession.adapter` carries it).
 * @returns the current standard-binding source.
 */
export function sessionBindingSource(
  uiSession: { readonly adapter: SlotScopeAdapter },
): ObservableSnapshot<StandardSourceBinding> {
  return uiSession.adapter.current
}
