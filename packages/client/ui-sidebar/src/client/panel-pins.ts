/** In-memory pin choices for the global panel launchers. */
import { defineEffectStore, type EffectStoreHandle } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'

/** Panel whose launcher always shows and never enters the customization list. */
export const FIXED_PANEL_ID = 'plugins'

const NO_PANELS: readonly string[] = []

/** Unpinned panel ids and their only mutation. */
export interface PanelPins {
  /** Unpinned panel ids; ids of panels that are not registered stay listed. */
  readonly unpinned: ObservableSnapshot<readonly string[]>
  /**
   * Pin or unpin one panel launcher; the fixed panel is ignored.
   * @param id - Panel id.
   * @param pinned - Whether the launcher is manually pinned.
   */
  readonly setPinned: (id: string, pinned: boolean) => void
}

type PanelPinsState = { unpinned: readonly string[] }
type PanelPinsActions = {
  /**
   * Pin or unpin one panel launcher; the fixed panel and no-change calls are ignored.
   * @param draft - Pin list draft.
   * @param id - Panel id.
   * @param pinned - Whether the launcher is manually pinned.
   */
  setPinned(draft: PanelPinsState, id: string, pinned: boolean): void
}

/** Store declaration behind the pin list; the action guards are the only write path. */
const pinsStore: EffectStoreHandle<PanelPinsState, PanelPinsActions> = defineEffectStore({
  init: (): PanelPinsState => ({ unpinned: NO_PANELS }),
  actions: {
    setPinned: (draft, id, pinned) => {
      if (id === FIXED_PANEL_ID || pinned !== draft.unpinned.includes(id)) return
      draft.unpinned = pinned ? draft.unpinned.filter(entry => entry !== id) : [...draft.unpinned, id]
    },
  },
})

/**
 * Create the in-memory panel pin list; the snapshot keeps its reference until the list changes.
 * @returns Unpinned panel ids and the pin mutation.
 */
export function createPanelPins(): PanelPins {
  const instance = pinsStore.create()
  return {
    unpinned: { getSnapshot: () => instance.getSnapshot().unpinned, subscribe: listener => instance.subscribe(listener) },
    setPinned: (id, pinned) => { instance.actions.setPinned(id, pinned) },
  }
}
