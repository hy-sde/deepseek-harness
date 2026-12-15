/** "Message" or "Step N" row with optional description. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import css from './TrajectoryGroupHeader.module.css'

/** Props of a group header. */
export interface TrajectoryGroupHeaderProps {
  readonly title: string
  readonly description?: string
}

/**
 * Render a Message/Step group header inside a turn body.
 * @param h - the owning view's HTML helper.
 * @param props - title and optional description.
 * @returns the group header.
 */
export function TrajectoryGroupHeader<Msg>(h: Html.H<Msg>, props: TrajectoryGroupHeaderProps) : View.Content<Msg> {
  return h.div.class(css.root).children(
    h.span.class(css.title).children(props.title),
    props.description !== undefined && props.description !== ''
      ? h.span.class(css.description).children(props.description)
      : undefined,
  )
}
