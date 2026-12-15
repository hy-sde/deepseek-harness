/** Compact trajectory cell retained for direct consumers and specs. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { formatElapsedSeconds, type TrajectoryCellKind, type TrajectoryCellProps } from './trajectory-record.ts'
import type { TrajectoryKey, TrajectoryTranslate } from './locales.ts'
import css from './TrajectoryCell.module.css'

export { formatElapsedSeconds }
export type { AssistantMetricDetail, TrajectoryCellKind, TrajectoryCellProps } from './trajectory-record.ts'

/** Display label per kind. */
const KIND_LABEL_KEY: Record<TrajectoryCellKind, TrajectoryKey> = {
  system: 'kind.system', user: 'kind.user', context: 'kind.context', compacted: 'kind.compacted',
  message: 'kind.message', tool: 'kind.tool', subtool: 'kind.sub',
}

const TAG_CLASS: Record<TrajectoryCellKind, string | undefined> = {
  system: css.tagSystem, user: css.tagUser, context: css.tagContext, compacted: css.tagSystem,
  message: css.tagMessage, tool: css.tagTool, subtool: css.tagSubtool,
}

/** Props of the legacy standalone cell. */
export type TrajectoryCellViewProps = TrajectoryCellProps & { readonly t: TrajectoryTranslate }

/**
 * Render one trajectory step cell.
 * @param h - the owning view's HTML helper.
 * @param props - index, kind, text, time, and optional Message metrics.
 * @returns the cell element.
 */
export function TrajectoryCell<Msg>(h: Html.H<Msg>, props: TrajectoryCellViewProps) : View.Content<Msg> {
  const { t, index, kind, text, timeSeconds, input, output, think, selected = false } = props
  const showMetrics = kind === 'message'
  const metrics = (() => {
    if (!showMetrics) return undefined
    return [
      h.span.class(css.metric).children(input === undefined ? '' : String(input)),
      h.span.class(css.metric).children(output === undefined ? '' : String(output)),
      h.span.class(css.metric).children(think === undefined ? '' : String(think)),
    ]
  })()
  return h.div
    .class(css.root, selected && css.selected)
    .attr('data-kind', kind)
    .attr('data-selected', selected ? '' : undefined)
    .children(
      h.span.class(css.index).children(`#${String(index)}`),
      h.span.class(css.tagSlot).children(
        h.span.class(css.tag, TAG_CLASS[kind] ?? false).children(t(KIND_LABEL_KEY[kind])),
      ),
      h.span.class(css.text).children(text),
      h.span.class(css.trailing).children(
        metrics,
        h.span.class(css.time).children(formatElapsedSeconds(timeSeconds, t)),
      ),
    )
}
