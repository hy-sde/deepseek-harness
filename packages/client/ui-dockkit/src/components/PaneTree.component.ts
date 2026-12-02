/**
 * Effect UI port of the docked split tree shells: the nested split/divider/cell
 * containers the React {@link ./PaneTree.tsx | PaneTree} renders for split nodes.
 *
 * A pane leaf's body is embedder content (the React twin renders TabPanel, whose
 * strip/menu/tooltip machinery stays on the React engine for now) — so this
 * component renders split subtrees only, and a pane leaf stops the recursion at
 * a `data-dockkit-pane` shell the surface wiring fills. Divider presses arrive
 * as `DividerPressed` messages carrying the split id and boundary index; the
 * surface owns the drag gesture from its own wiring.
 *
 * Ids travel as plain strings through the props schema (the layout engine hands
 * the branded contract ids to the surface wiring); the Effect view re-labels
 * them into the DOM attributes the stylesheet and hit-testing read.
 *
 * The React twin mounts at the layout's root element; the Effect root wraps the
 * split tree in a `display: contents` node, so the surrounding stylesheet and
 * the `data-dockkit-split` selectors still resolve.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './dockkit.module.css'

/** One split subtree the view renders; pane leaves stop the recursion here. */
export type PaneTreeEffectNode =
  | {
    readonly kind: 'split'
    readonly id: string
    readonly axis: 'row' | 'column'
    readonly children: readonly PaneTreeEffectNode[]
    /** Same length as `children`, each above zero, summing to 1. */
    readonly sizes: readonly number[]
  }
  | { readonly kind: 'pane'; readonly id: string }

/** Props: the split subtree, the live divider-drag preview, and the pane shells. */
export interface PaneTreeEffectProps {
  readonly root: PaneTreeEffectNode | undefined
  /** The split whose sizes the drag previews, or `undefined` while idle. */
  readonly previewSplitId?: string
  readonly previewSizes?: readonly number[]
}

/** Message emitted when a divider is pressed; the surface starts the drag. */
export type PaneTreeEffectMessage = {
  readonly _tag: 'DividerPressed'
  readonly splitId: string
  readonly index: number
}

/** The pane-leaf schema the props carry. */
const PaneNodeEffect = Schema.Struct({
  kind: Schema.Literal('pane'),
  id: Schema.String,
})

/** The split-node schema the props carry. */
const SplitNodeEffect = Schema.Struct({
  kind: Schema.Literal('split'),
  id: Schema.String,
  axis: Schema.Literals(['row', 'column']),
  children: Schema.Array(Schema.suspend((): Schema.Codec<PaneTreeEffectNode> => PaneTreeEffectNodeSchema)),
  sizes: Schema.Array(Schema.Number),
})

/** The recursive node schema; split and pane leaves carry the same id shapes as contract/types.ts. */
const PaneTreeEffectNodeSchema: Schema.Codec<PaneTreeEffectNode> = Schema.Union([SplitNodeEffect, PaneNodeEffect])

/** The props schema; exported so surface wiring can build typed prop records. */
export const PaneTreeEffectNodeProps = Schema.Struct({
  root: Schema.optional(PaneTreeEffectNodeSchema),
  previewSplitId: Schema.optional(Schema.String),
  previewSizes: Schema.optional(Schema.Array(Schema.Number)),
})

export const PaneTreeEffect = Html.component({
  name: 'PaneTree',
  model: Schema.Struct({}),
  message: Schema.Struct({
    _tag: Schema.Literal('DividerPressed'),
    splitId: Schema.String,
    index: Schema.Number,
  }),
  props: PaneTreeEffectNodeProps,
}).make({
  init: () => ({}),
  update: {
    DividerPressed: $ => $.model,
  },
  view: (h) => {
    const renderSplit = (node: Extract<PaneTreeEffectNode, { kind: 'split' }>): ReturnType<typeof h.div> => {
      const sizes = h.props.previewSplitId === node.id && h.props.previewSizes !== undefined
        ? h.props.previewSizes
        : node.sizes
      const cells = node.children.map((child, index): ReturnType<typeof h.div>[] => {
        const cell = h.div
          .class(css.splitCell)
          .attr('data-dockkit-cell', `${node.id}:${index}`)
          .style({ flexGrow: String(sizes[index] ?? 0) })
        const before = index > 0
          ? [h.div
            .class(css.divider)
            .attr('data-dockkit-divider', `${node.id}:${index - 1}`)
            .on('pointerdown', { _tag: 'DividerPressed', splitId: node.id, index: index - 1 })]
          : []
        if (child.kind === 'split') {
          return [...before, cell.children(renderSplit(child))]
        }
        return [...before, cell.children(h.div.attr('data-dockkit-pane', child.id))]
      }).flat()
      return h.div
        .class(css.split, node.axis === 'row' ? css.splitRow : css.splitColumn)
        .attr('data-dockkit-split', node.id)
        .children(...cells)
    }
    const root = h.props.root
    return root?.kind !== 'split'
      ? h.div.style({ display: 'contents' })
      : h.div.style({ display: 'contents' }).children(renderSplit(root))
  },
})
