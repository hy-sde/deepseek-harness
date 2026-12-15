/** Slot-owned tab information derived from framework-bound store and navigation sources. */
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { SlotSourceFactory } from '@deepseek-ai/dsh-client-ui-slots'
import { findTabPane } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { SidebarRightTabActions, SidebarRightTabInfo, SidebarRightTabNavigation } from './contract/slots.ts'
import type { SurfaceState } from './stores.ts'

/**
 * Stable per-occurrence inputs for one tab's slot dispatch. The renderer
 * resolves `sources.tabInfo` from these without hooks: the seat supplies the
 * current surface and navigation sources, and the source projects a defined
 * value whenever the tab is committed.
 */
export interface TabContext {
  readonly tabId: TabId
  /** The title seat renders the chip title rather than the body. */
  readonly title: boolean
  readonly fullscreen: boolean
  readonly active: boolean
  readonly signal: AbortSignal
  readonly actions: SidebarRightTabActions
  readonly shortcuts: readonly ShortcutCatalogEntry[]
  /** The owning session's whole surface, undefined until committed. */
  readonly surface: ObservableSnapshot<SurfaceState | undefined>
  /** The occurrence's latest navigation, undefined until opened by address. */
  readonly navigation: ObservableSnapshot<SidebarRightTabNavigation | undefined>
}

/** The `tabInfo` source the tab, title, and guide seats declare. */
export type TabInfoSource = (
  standard: { readonly sessionId: string }, context: TabContext,
) => ObservableSnapshot<SidebarRightTabInfo | undefined>

/** Published injected face of a tab body/title registration. */
export interface SidebarRightTabInjected {
  sources: { tabInfo: SlotSourceFactory<'sidebar.right.pane.tab', SidebarRightTabInfo | undefined> }
}

const cache = new WeakMap<TabContext, ObservableSnapshot<SidebarRightTabInfo | undefined>>()

/**
 * Project committed tab information; never throws while the tab is not yet committed.
 * @param context - stable per-occurrence inputs for one tab.
 * @returns the committed tab information, or undefined while uncommitted.
 */
export function projectTabInfo(context: TabContext): SidebarRightTabInfo | undefined {
  const surface = context.surface.getSnapshot()
  const navigation = context.navigation.getSnapshot()
  if (surface === undefined || navigation === undefined) return undefined
  const layout = surface.layout
  const tab = layout.tabs[context.tabId]
  if (tab === undefined) return undefined
  const pane = findTabPane(layout, context.tabId)
  return {
    sidebar: { expanded: layout.expanded, fullscreen: context.fullscreen },
    panel: { id: pane.id, isFloating: pane.host === 'float' },
    tab: {
      ...tab,
      visible: context.active
        && (pane.host === 'float' || (layout.expanded && (context.title || pane.activeTabId === context.tabId))),
      navigation,
      signal: context.signal,
      actions: context.actions,
      refreshShortcut: context.shortcuts.find(row => row.id === 'page.refresh'),
    },
  }
}

/**
 * Build the stable tab-information source for one occurrence.
 * @param _standard - framework session identity (unused: the context is already bound).
 * @param context - stable per-occurrence inputs.
 * @returns an identity-stable source yielding the committed tab, or `undefined`.
 */
export const tabInfoSource: TabInfoSource = (_standard, context) => {
  const existing = cache.get(context)
  if (existing !== undefined) return existing
  const source: ObservableSnapshot<SidebarRightTabInfo | undefined> = {
    getSnapshot: () => projectTabInfo(context),
    subscribe: (listener) => {
      const detachSurface = context.surface.subscribe(listener)
      const detachNavigation = context.navigation.subscribe(listener)
      return () => { detachSurface(); detachNavigation() }
    },
  }
  cache.set(context, source)
  return source
}

/**
 * Guide children consume the enclosing tab's already-resolved information.
 * @param _standard - framework session identity, unused by the fixed source.
 * @param info - already-resolved tab information, or undefined when uncommitted.
 * @returns a source yielding the supplied information.
 */
export const guideTabInfoSource = (
  _standard: unknown, info: SidebarRightTabInfo | undefined,
): ObservableSnapshot<SidebarRightTabInfo | undefined> => ({
  getSnapshot: () => info,
  subscribe: () => () => {},
})
