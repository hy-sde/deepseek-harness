/** Panel metadata rides the Effect engine; the shell syncs it from slot entries. */
import { defineEffectStore, type EffectStoreHandle } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { SidebarPanelMetadata } from './contract/slots.ts'

type PanelsState = { panels: readonly SidebarPanelMetadata[] }
type PanelsActions = {
  /**
   * Replace the panel list when slot registrations change.
   * @param draft - Panel list draft.
   * @param panels - Sorted panel metadata.
   */
  setPanels(draft: PanelsState, panels: readonly SidebarPanelMetadata[]): void
}

/** Store declaration behind the shell's panel list; sync is the only write path. */
const panelsStore: EffectStoreHandle<PanelsState, PanelsActions> = defineEffectStore({
  init: (): PanelsState => ({ panels: [] }),
  actions: {
    setPanels: (draft, panels) => { draft.panels = panels },
  },
})

/**
 * A fresh panel-metadata source over the Effect engine.
 * @returns the live panel list snapshot and its setter.
 */
export function createPanels(): {
  panels: ObservableSnapshot<readonly SidebarPanelMetadata[]>
  setPanels(panels: readonly SidebarPanelMetadata[]): void
} {
  const instance = panelsStore.create()
  return {
    panels: {
      getSnapshot: () => instance.getSnapshot().panels,
      subscribe: (listener: () => void) => instance.subscribe(listener),
    },
    setPanels: (panels) => { instance.actions.setPanels(panels) },
  }
}
