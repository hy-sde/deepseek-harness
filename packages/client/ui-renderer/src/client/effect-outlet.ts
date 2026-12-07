/**
 * Native slot face handed to feature assemblies. It exposes the renderer-owned
 * {@link NativeSlots} runtime and the current root standard-source binding;
 * entry rendering itself runs through the native outlet components.
 * @module @deepseek-ai/dsh-client-ui-renderer/src/client/effect-outlet
 */
import type { StandardSourceBinding } from '@deepseek-ai/dsh-client-ui-slots'
import type { NativeSlots } from './scoped-slots.ts'

/** Native composition face over one registry instance. */
export interface SlotOutletFace {
  /** Renderer-owned slot runtime (atoms, selections, entry authorization). */
  readonly runtime: NativeSlots
  /** Current root standard-source binding. */
  rootBinding(): StandardSourceBinding
}
