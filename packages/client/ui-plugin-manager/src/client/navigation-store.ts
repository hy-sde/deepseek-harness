/** Plugin page selection shared by the page and cross-plugin navigation. */
import { defineEffectStore, type EffectStoreHandle } from '@deepseek-ai/dsh-client-store'

/**
 * The main or additional plugin list, or one bundle, official item, or bundle row of the Installed tab. A bundle or row
 * opened from a contributed tab names it in `returnTab`, and the bundle page's back returns to that tab's list.
 */
export type PluginNavigationView =
  | { readonly kind: 'list' }
  | { readonly kind: 'more' }
  | { readonly kind: 'package'; readonly name: string; readonly from?: 'more'; readonly returnTab?: string }
  | { readonly kind: 'item'; readonly id: string }
  | { readonly kind: 'row'; readonly name: string; readonly rowId: string; readonly from?: 'more'; readonly returnTab?: string }

/** `installed` is the page's own tab; any other value is the id of a `plugins.tab` entry. */
export type PluginNavigationState = { view: PluginNavigationView; tab: string }

/** The page selection's write set. */
export type PluginNavigationActions = {
  setView: (draft: PluginNavigationState, view: PluginNavigationView) => void
  setTab: (draft: PluginNavigationState, tab: string) => void
}

/** Registration-owned page selection handle. */
export type PluginNavigationStore = EffectStoreHandle<PluginNavigationState, PluginNavigationActions>

/**
 * Create plugin page selection before the first page render, on the Effect store engine.
 * @returns the registration-owned navigation store handle.
 */
export function createNavigationStore(): PluginNavigationStore {
  return defineEffectStore({
    init: (): PluginNavigationState => ({ view: { kind: 'list' }, tab: 'installed' }),
    actions: {
      setView: (draft, view: PluginNavigationView) => { draft.view = view },
      setTab: (draft, tab: string) => { draft.tab = tab },
    },
  })
}
