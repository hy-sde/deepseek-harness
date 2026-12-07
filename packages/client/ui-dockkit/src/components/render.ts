/**
 * Prop shares the kit's own components pass among themselves. These are
 * internal to the package — the outward contracts are in `adapter.ts`.
 */
import type { View } from '@effect/ui'
import type { DockLabels, TabMenuExtras, TabRenderer, TabTriggerPartFactory } from '../contract/adapter.ts'
import type { PaneId, TabId } from '../contract/types.ts'
import type { DropTarget } from '../engine/geometry.ts'

/** Why a pane's split control is disabled: the pane budget, or too little width for two halves. */
export type SplitBlock = 'budget' | 'width'

/** What a pane subtree needs: settled callbacks and live preview. */
export interface PaneCallbacks {
  readonly onFocusTab: (tabId: TabId) => void
  readonly onFocusPane: (paneId: PaneId) => void
  readonly onSplitPane: (paneId: PaneId) => void
  readonly onAddTab: (paneId: PaneId) => void
  readonly onCloseTab: (tabId: TabId) => void
  /** Why a pane cannot split right now, or `undefined` while it can. */
  readonly splitBlock: (paneId: PaneId) => SplitBlock | undefined
  /** Hide blocked split controls instead of rendering them disabled. */
  readonly hideSplitWhenBlocked: boolean | undefined
  /** Whether a pane's strip draws the add control. */
  readonly canAddTab: (paneId: PaneId) => boolean
  /** Whether a tab may close via its close control, menu item, or middle click. */
  readonly canCloseTab: (tabId: TabId) => boolean
  /** Live drop preview, or `undefined` while nothing is being dragged. */
  readonly dropTarget: DropTarget | undefined
  /** Show both horizontal landing regions while a body split is being targeted. */
  readonly horizontalDrops: boolean | undefined
  /** Tab currently being dragged, so its chip can render as lifted. */
  readonly draggingTabId: TabId | undefined
  readonly labels: DockLabels
  readonly renderTab: TabRenderer
  /** A chip's or panel header's title content; absent means the record's `title` text. */
  readonly renderTabTitle: TabRenderer | undefined
  /** Native tab-menu rows; absent means the embedder owns the menu gesture. */
  readonly renderTabMenuItems: TabMenuExtras | undefined
  /** Whether the embedder's own tab menu is preparing or visible; suppresses chip tooltips. */
  readonly tabMenuOpen: boolean | undefined
  /** Embedder part binding a chip's explicit menu target; takes priority over the kit menu. */
  readonly tabTrigger: TabTriggerPartFactory | undefined
  /** The pane whose strip hosts the embedder's surface-wide controls. */
  readonly chromePaneId: PaneId
  /** Those controls; absent means the strip ends at the kit's own split control. */
  readonly chrome: View.Content<never> | undefined
}
