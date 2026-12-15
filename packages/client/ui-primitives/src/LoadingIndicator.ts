/** Shared indeterminate loading feedback for panels, documents and lazy bodies. */
import type { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { StateDot } from './StateDot.tsx'
import css from './LoadingIndicator.module.css'

/**
 * Render a centered loading status or an accessible inline spinner.
 * @param h - owning component's native HTML helper.
 * @param props - localized status label and compact inline placement for additional pages.
 * @returns the status element.
 */
export function LoadingIndicator<Msg>(
  h: Html.H<Msg>,
  props: { label: string; inline?: boolean },
): View.Content<Msg> {
  const { label, inline = false } = props
  return h.span
    .class(css.loading, inline && css.inline)
    .attr('role', 'status')
    .attr('aria-label', label)
    .attr('data-document-loading', '')
    .children(
      StateDot(h, { props: { state: 'ongoing', size: inline ? 14 : 28 } }),
      inline ? null : h.span.children(label),
    )
}
