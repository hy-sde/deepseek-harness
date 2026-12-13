/**
 * The docked split tree: nested flex runs sized by each split's fractions, with
 * a draggable divider between neighbours. A live divider drag renders from the
 * preview fractions instead of the recorded ones — the gesture only settles one
 * intent when it ends.
 */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { LayoutState, NodeId, SplitId } from '../contract/types.ts'
import { getNode } from '../engine/tree.ts'
import type { PaneCallbacks } from './render.ts'
import { TabPanel } from './TabPanel.ts'
import css from './dockkit.module.css'

/** Fractions a live divider drag is previewing for one split. */
export interface SizePreview {
  readonly splitId: SplitId
  readonly sizes: readonly number[]
}

/**
 * Render a split or pane node and everything under it.
 * @param h - the owning component's native HTML helper.
 * @param state - committed layout.
 * @param nodeId - subtree root.
 * @param callbacks - settled callbacks and live preview.
 * @param preview - fractions a live divider drag is showing.
 * @returns the subtree.
 */
export function PaneTree<Msg>(
  h: Html.H<Msg>, state: LayoutState, nodeId: NodeId, callbacks: PaneCallbacks, preview: SizePreview | undefined,
): View.Content<Msg> {
  const node = getNode(state, nodeId)
  if (node.kind === 'pane') return TabPanel(h, state, node, callbacks)
  const sizes = preview !== undefined && preview.splitId === node.id ? preview.sizes : node.sizes
  return h.div
    .class(css.split, node.axis === 'row' ? css.splitRow : css.splitColumn)
    .attr('data-dockkit-split', node.id)
    .children(...node.children.flatMap((childId, index) => [
      index > 0 ? h.div.class(css.divider).attr('data-dockkit-divider', `${node.id}:${index - 1}`) : null,
      h.div
        .class(css.splitCell)
        .attr('data-dockkit-cell', `${node.id}:${index}`)
        .style({ flexGrow: `${sizes[index]}` })
        .children(PaneTree(h, state, childId, callbacks, preview)),
    ]))
}
