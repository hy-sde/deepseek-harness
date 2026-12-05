import type { Html } from '@effect/ui/html'

interface FoldToggleProps {
  className: string | undefined
  expanded: boolean
  hidden: number
  labels: {
    collapseAria: string
    expandAria: (hidden: number) => string
    collapse: string
    expand: (hidden: number) => string
  }
}

/**
 * Build a head-tail fold control with caller-owned localized copy.
 * @param h - The owning component's native HTML helper.
 * @param props - Fold state and localized labels.
 * @returns A native button builder accepting the owner's toggle message.
 */
export function FoldToggle<Msg>(h: Html.H<Msg>, {
  className, expanded, hidden, labels,
}: FoldToggleProps) {
  return h.button.attr('type', 'button').class(className ?? false)
    .attr('aria-expanded', expanded ? 'true' : 'false')
    .attr('aria-label', expanded ? labels.collapseAria : labels.expandAria(hidden))
    .children(expanded ? labels.collapse : labels.expand(hidden))
}
