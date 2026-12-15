/** In-memory pin choices for the guide's tool cards. */
import { defineEffectStore } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { SidebarRightGuideBox } from '../../tab-registry.ts'

/** Tab kind whose card always shows and never enters the customization list. */
export const FIXED_GUIDE_KIND = 'files'

const NO_CARDS: readonly string[] = []

/**
 * Pin identity of one guide card; the kind survives an extension taking over that kind.
 * @param entry - Guide card from the tab registry.
 * @returns `kind:id`.
 */
export function guideEntryId(entry: Pick<SidebarRightGuideBox, 'kind' | 'id'>): string {
  return `${entry.kind}:${entry.id}`
}

/** The pin store's state: the unpinned card list. */
type GuidePinsState = { unpinned: readonly string[] }
/** The pin store's actions: pinning one card is the only mutation. */
type GuidePinsActions = { setPinned(draft: GuidePinsState, id: string, pinned: boolean): void }

/** The guide pin store: unpinned card ids are the only state; the guard skips fixed kinds and no-ops. */
const guidePinsStore = defineEffectStore<GuidePinsState, GuidePinsActions>({
  init: (): GuidePinsState => ({ unpinned: NO_CARDS }),
  actions: {
    setPinned: (draft, id, pinned) => {
      if (id.startsWith(`${FIXED_GUIDE_KIND}:`) || pinned !== draft.unpinned.includes(id)) return
      draft.unpinned = pinned ? draft.unpinned.filter(entry => entry !== id) : [...draft.unpinned, id]
    },
  },
})

/** Unpinned guide card ids and the pin mutation exposed to the guide UI. */
export interface GuidePins {
  /** Unpinned `kind:id` card ids; ids of cards that are not registered stay listed. */
  readonly unpinned: ObservableSnapshot<readonly string[]>
  /**
   * Pin or unpin one guide card; cards of the fixed kind are ignored.
   * @param id - `kind:id` card id.
   * @param pinned - Whether the card is manually pinned.
   */
  readonly setPinned: (id: string, pinned: boolean) => void
}

/**
 * Create the in-memory guide pin list; the snapshot keeps its reference until the list changes.
 * @returns Unpinned card ids and the pin mutation.
 */
export function createGuidePins(): GuidePins {
  const instance = guidePinsStore.create()
  return {
    unpinned: { getSnapshot: () => instance.getSnapshot().unpinned, subscribe: listener => instance.subscribe(listener) },
    setPinned: (id, pinned) => { instance.actions.setPinned(id, pinned) },
  }
}
